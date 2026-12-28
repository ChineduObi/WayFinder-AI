import { Client } from "pg";
import { z } from "zod";
import { migrate } from "./migrate.js";

// Uses the owner role. The server itself never sees this connection string.
const url = z.string().min(1).safeParse(process.env.MIGRATION_DATABASE_URL);
if (!url.success) {
  console.error("Set MIGRATION_DATABASE_URL in .env. See .env.example.");
  process.exit(1);
}

const client = new Client({ connectionString: url.data, connectionTimeoutMillis: 5000 });
await client.connect();
try {
  const added = await migrate({
    query: (sql, params) => client.query(sql, params),
    exec: (sql) => client.query(sql),
  });
  console.log(added.length > 0 ? `Applied: ${added.join(", ")}` : "Already up to date.");
} finally {
  await client.end();
}
