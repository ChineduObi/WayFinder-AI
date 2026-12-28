import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";
import { createSession, deleteExpired, useSession } from "./sessions.js";
import { createTestDatabase } from "./test-database.js";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-28T12:00:00Z");
const later = (ms: number): Date => new Date(NOW.getTime() + ms);

let db: Awaited<ReturnType<typeof createTestDatabase>>;
beforeAll(async () => {
  db = await createTestDatabase();
}, 60_000);
afterAll(() => db.raw.close());

const count = async (table: string): Promise<number> => {
  const rows = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`, []);
  return rows[0]?.n ?? -1;
};
const newSession = async (at = NOW): Promise<string> => {
  const id = await useSession(db, await createSession(db, at), at);
  if (id === null) throw new Error("session not found");
  return id;
};
const newTrip = async (sessionId: string): Promise<string> => {
  const rows = await db.query<{ id: string }>(
    `INSERT INTO trips (session_id, destination_place_id, destination_label, time_zone, created_at)
     VALUES ($1, 'place', 'the mall', 'America/St_Johns', $2) RETURNING id`,
    [sessionId, NOW],
  );
  return rows[0]?.id ?? "";
};
const addStop = (tripId: string, sessionId: string) =>
  db.query(
    `INSERT INTO trip_stops (trip_id, session_id, position, place_id, label, category, dwell_minutes)
     VALUES ($1, $2, 1, 'place', 'gas', 'fuel', 5)`,
    [tripId, sessionId],
  );

describe("sessions", () => {
  it("stores only a hash of the token", async () => {
    const token = await createSession(db, NOW);
    const rows = await db.query<{ token_hash: string }>("SELECT token_hash FROM sessions", []);
    expect(rows.map((r) => r.token_hash)).not.toContain(token);
    expect(await useSession(db, token, NOW)).not.toBeNull();
  });

  it("rejects an unknown token", async () => {
    expect(await useSession(db, "nope", NOW)).toBeNull();
  });

  it("expires after 30 days without use, and use extends it", async () => {
    const token = await createSession(db, NOW);
    expect(await useSession(db, token, later(29 * DAY))).not.toBeNull();
    expect(await useSession(db, token, later(58 * DAY))).not.toBeNull();
    expect(await useSession(db, token, later(88 * DAY))).toBeNull();
  });
});

describe("retention and deletion", () => {
  it("deletes an expired session with everything it owns", async () => {
    await deleteExpired(db, later(1000 * DAY));
    const session = await newSession();
    await addStop(await newTrip(session), session);
    await db.query(
      "INSERT INTO preferences (session_id, key, label, strength, created_at) VALUES ($1, 'quiet', 'quiet', 'prefer', $2)",
      [session, NOW],
    );
    await deleteExpired(db, later(29 * DAY));
    expect(await count("trip_stops")).toBe(1);
    await deleteExpired(db, later(30 * DAY));
    for (const table of ["sessions", "trips", "trip_stops", "preferences"]) {
      expect(await count(table), table).toBe(0);
    }
  });

  it("deletes a trip's stops with the trip", async () => {
    const session = await newSession();
    const trip = await newTrip(session);
    await addStop(trip, session);
    await db.query("DELETE FROM trips WHERE id = $1 AND session_id = $2", [trip, session]);
    expect(await count("trip_stops")).toBe(0);
  });

  it("deletes expired actions, keys and evaluation events on their own schedules", async () => {
    const session = await newSession();
    await db.query(
      "INSERT INTO pending_actions (session_id, kind, payload, created_at, expires_at) VALUES ($1, 'save_trip', '{}', $2, $3)",
      [session, NOW, later(15 * 60_000)],
    );
    await db.query(
      "INSERT INTO idempotency_keys (session_id, key, request_hash, response_status, response_body, expires_at) VALUES ($1, 'k', 'h', 200, '{}', $2)",
      [session, later(DAY)],
    );
    await db.query(
      "INSERT INTO evaluation_events (created_at, prompt_version, outcome, latency_ms) VALUES ($1, 'v1', 'ok', 5)",
      [NOW],
    );
    const counts = () =>
      Promise.all(["pending_actions", "idempotency_keys", "evaluation_events"].map(count));
    await deleteExpired(db, later(15 * 60_000));
    expect(await counts()).toEqual([0, 1, 1]);
    await deleteExpired(db, later(DAY));
    expect(await counts()).toEqual([0, 0, 1]);
    await deleteExpired(db, later(90 * DAY));
    expect(await counts()).toEqual([0, 0, 0]);
  });
});

describe("database rules", () => {
  it("refuses a stop that claims another session's trip", async () => {
    const trip = await newTrip(await newSession());
    await expect(addStop(trip, await newSession())).rejects.toThrow(/foreign key/);
  });

  it.each([
    "CREATE TABLE extra (id int)",
    "DROP TABLE trips",
    "ALTER TABLE trips ADD COLUMN extra int",
    "TRUNCATE trips",
    "DELETE FROM schema_migrations",
  ])("refuses the app role: %s", async (sql) => {
    await expect(db.query(sql, [])).rejects.toThrow(/permission denied|must be owner/);
  });
});

describe("migrate", () => {
  it("applies once, and refuses an edited or failing migration", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wayfinder-migrations-"));
    const url = pathToFileURL(`${dir}/`);
    const fresh = await PGlite.create();
    const tables = async () => {
      const { rows } = await fresh.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1",
      );
      return rows.map((r) => r.tablename);
    };
    try {
      await writeFile(join(dir, "001_a.sql"), "CREATE TABLE a (id int);\nSELECT 1;\n");
      expect(await migrate(fresh, url)).toEqual(["001_a.sql"]);
      expect(await migrate(fresh, url)).toEqual([]);

      await writeFile(join(dir, "001_a.sql"), "CREATE TABLE a (id int);\r\nSELECT 1;\r\n");
      expect(await migrate(fresh, url)).toEqual([]);

      await writeFile(join(dir, "002_b.sql"), "CREATE TABLE b (id int); SELECT broken;");
      await expect(migrate(fresh, url)).rejects.toThrow();
      expect(await tables()).toEqual(["a", "schema_migrations"]);

      await writeFile(join(dir, "001_a.sql"), "CREATE TABLE a (id bigint);");
      await expect(migrate(fresh, url)).rejects.toThrow(/edited after/);
    } finally {
      await fresh.close();
      await rm(dir, { recursive: true });
    }
  }, 60_000);
});
