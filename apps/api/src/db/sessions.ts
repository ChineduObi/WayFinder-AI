import { createHash, randomBytes } from "node:crypto";
import type { Database } from "./database.js";

const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_MAX_IDLE_MS = 30 * DAY_MS;
const EVALUATION_MAX_AGE_MS = 90 * DAY_MS;

const hash = (token: string): string => createHash("sha256").update(token).digest("hex");
const before = (now: Date, ms: number): Date => new Date(now.getTime() - ms);

/** Returns the cookie token. Only its hash is stored. */
export async function createSession(db: Database, now: Date): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.query(
    "INSERT INTO sessions (token_hash, created_at, last_used_at) VALUES ($1, $2, $2)",
    [hash(token), now],
  );
  return token;
}

/** Finds a live session and marks it as used. null if unknown or expired. */
export async function useSession(db: Database, token: string, now: Date): Promise<string | null> {
  const rows = await db.query<{ id: string }>(
    `UPDATE sessions SET last_used_at = $2
     WHERE token_hash = $1 AND last_used_at > $3
     RETURNING id`,
    [hash(token), now, before(now, SESSION_MAX_IDLE_MS)],
  );
  return rows[0]?.id ?? null;
}

/** Hard-deletes everything past its retention period (SPEC §11.2). */
export async function deleteExpired(db: Database, now: Date): Promise<void> {
  // Trips, stops, preferences and pending actions go with their session.
  await db.query("DELETE FROM sessions WHERE last_used_at <= $1", [
    before(now, SESSION_MAX_IDLE_MS),
  ]);
  await db.query("DELETE FROM pending_actions WHERE expires_at <= $1", [now]);
  await db.query("DELETE FROM idempotency_keys WHERE expires_at <= $1", [now]);
  await db.query("DELETE FROM evaluation_events WHERE created_at <= $1", [
    before(now, EVALUATION_MAX_AGE_MS),
  ]);
}
