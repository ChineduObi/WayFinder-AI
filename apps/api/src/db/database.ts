import { Pool } from "pg";

/** The only way the app reaches SQL: always a statement plus its parameters. */
export interface Database {
  query: <Row>(sql: string, params: unknown[]) => Promise<Row[]>;
}

export function connect(
  connectionString: string,
  onIdleError: () => void,
): Database & { close: () => Promise<void> } {
  const pool = new Pool({
    connectionString,
    max: 10,
    connectionTimeoutMillis: 5000,
    statement_timeout: 5000,
  });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on("error", onIdleError);
  return {
    query: async <Row>(sql: string, params: unknown[]) =>
      (await pool.query(sql, params)).rows as Row[],
    close: () => pool.end(),
  };
}
