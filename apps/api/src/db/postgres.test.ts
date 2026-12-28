import { afterAll, describe, expect, it } from "vitest";
import { connect } from "./database.js";
import { createSession, deleteExpired, useSession } from "./sessions.js";

/**
 * The same checks against a real Postgres server, through the real driver and
 * the app role. CI sets TEST_DATABASE_URL after running setup.sql and the
 * migrations. Skipped elsewhere.
 */
const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)("real Postgres", () => {
  const db = connect(url ?? "", () => undefined);
  afterAll(() => db.close());

  it("connects as a role without special rights", async () => {
    expect(
      await db.query(
        `SELECT current_user::text AS name, rolsuper, rolcreatedb, rolcreaterole
         FROM pg_roles WHERE rolname = current_user`,
        [],
      ),
    ).toEqual([
      { name: "wayfinder_app", rolsuper: false, rolcreatedb: false, rolcreaterole: false },
    ]);
  });

  it("creates, finds and expires a session", async () => {
    const now = new Date("2026-12-28T12:00:00Z");
    const token = await createSession(db, now);
    expect(await useSession(db, token, now)).not.toBeNull();
    await deleteExpired(db, new Date("2027-02-28T12:00:00Z"));
    expect(await useSession(db, token, now)).toBeNull();
  });

  it.each([
    "CREATE TABLE extra (id int)",
    "CREATE TEMPORARY TABLE extra (id int)",
    "DROP TABLE trips",
    "ALTER TABLE trips ADD COLUMN extra int",
    "SELECT * FROM schema_migrations",
  ])("refuses the app role: %s", async (sql) => {
    await expect(db.query(sql, [])).rejects.toThrow(/permission denied|must be owner/);
  });
});
