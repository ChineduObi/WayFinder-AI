import { randomBytes } from "node:crypto";

const LIFETIME_MS = 30 * 60 * 1000;
const MAX_PER_SESSION = 50;

export interface PlaceRefs {
  issue: (sessionId: string, placeId: string) => string;
  /** null if unknown, expired or issued to another session. */
  resolve: (sessionId: string, ref: string) => string | null;
}

/**
 * Swaps provider place IDs for opaque refs that work only in one session.
 * Kept in memory, so a restart clears them. Holds nothing but place IDs.
 */
export function createPlaceRefs(now: () => Date): PlaceRefs {
  const sessions = new Map<string, Map<string, { placeId: string; expiresAt: number }>>();

  const dropExpired = (): void => {
    const time = now().getTime();
    for (const [sessionId, refs] of sessions) {
      for (const [ref, entry] of refs) if (entry.expiresAt <= time) refs.delete(ref);
      if (refs.size === 0) sessions.delete(sessionId);
    }
  };

  return {
    issue: (sessionId, placeId) => {
      dropExpired();
      const refs = sessions.get(sessionId) ?? new Map<string, never>();
      sessions.set(sessionId, refs);
      const oldest = refs.keys().next().value;
      if (refs.size >= MAX_PER_SESSION && oldest !== undefined) refs.delete(oldest);
      const ref = randomBytes(16).toString("base64url");
      refs.set(ref, { placeId, expiresAt: now().getTime() + LIFETIME_MS });
      return ref;
    },
    resolve: (sessionId, ref) => {
      const entry = sessions.get(sessionId)?.get(ref);
      return entry && entry.expiresAt > now().getTime() ? entry.placeId : null;
    },
  };
}
