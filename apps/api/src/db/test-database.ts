import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Database } from "./database.js";
import { migrate } from "./migrate.js";

/**
 * Postgres inside the test process: no server and no network. After migrating,
 * it switches to the app role, so tests run with the same rights as the app.
 */
export async function createTestDatabase(): Promise<Database & { raw: PGlite }> {
  const raw = await PGlite.create();
  // Only the role lines of setup.sql matter here; the rest is about the server.
  const setup = await readFile(new URL("../../db/setup.sql", import.meta.url), "utf8");
  await raw.exec((setup.match(/^CREATE ROLE .*;/gm) ?? []).join("\n"));
  await migrate(raw);
  await raw.exec("SET ROLE wayfinder_app");
  return {
    raw,
    query: async <Row>(sql: string, params: unknown[]) => (await raw.query<Row>(sql, params)).rows,
  };
}
