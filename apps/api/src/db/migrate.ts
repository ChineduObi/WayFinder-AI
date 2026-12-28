import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";

/** One connection, not a pool: the lock and transactions must share it. */
export interface MigrationConnection {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
  /** Runs several statements at once, without parameters. */
  exec: (sql: string) => Promise<unknown>;
}

export const MIGRATIONS_DIR = new URL("../../migrations/", import.meta.url);

/** Any fixed number. Stops two migration runs overlapping. */
const LOCK_ID = 7_302_026;

/** Applies new migrations in name order. Returns the names it applied. */
export async function migrate(db: MigrationConnection, dir = MIGRATIONS_DIR): Promise<string[]> {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort();
  await db.query("SELECT pg_advisory_lock($1)", [LOCK_ID]);
  try {
    await db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
      name text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await db.query("SELECT name, checksum FROM schema_migrations");
    const applied = new Map(
      (rows as { name: string; checksum: string }[]).map((row) => [row.name, row.checksum]),
    );

    const added: string[] = [];
    for (const name of names) {
      // Git may check files out with Windows line endings, so ignore those.
      const sql = (await readFile(new URL(name, dir), "utf8")).replaceAll("\r\n", "\n");
      const checksum = createHash("sha256").update(sql).digest("hex");
      const known = applied.get(name);
      if (known === checksum) continue;
      if (known !== undefined) {
        throw new Error(`Migration ${name} was edited after it was applied. Add a new one instead.`);
      }
      await db.exec("BEGIN");
      try {
        await db.exec(sql);
        await db.query("INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)", [
          name,
          checksum,
        ]);
        await db.exec("COMMIT");
      } catch (error) {
        await db.exec("ROLLBACK");
        throw error;
      }
      added.push(name);
    }
    return added;
  } finally {
    await db.query("SELECT pg_advisory_unlock($1)", [LOCK_ID]);
  }
}
