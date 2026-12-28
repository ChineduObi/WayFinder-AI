import { setTimeout as delay } from "node:timers/promises";
import type { z } from "zod";
import { MapsError } from "./provider.js";

export interface PostOptions {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<unknown>;
  attemptTimeoutMs: number;
  retryDelaysMs: number[];
}

/** Two retries, so a call takes at most about 10 seconds in total. */
export const DEFAULT_POST_OPTIONS: PostOptions = {
  fetch: (...args) => fetch(...args),
  sleep: (ms) => delay(ms),
  attemptTimeoutMs: 3000,
  retryDelaysMs: [250, 750],
};

/** POSTs JSON, retries transient failures, and validates the reply. */
export async function postJson<T>(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  schema: z.ZodType<T>,
  options: PostOptions,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await postOnce(url, headers, body, schema, options);
    } catch (error) {
      const wait = options.retryDelaysMs[attempt];
      if (!(error instanceof MapsError) || !error.retryable || wait === undefined) throw error;
      await options.sleep(wait);
    }
  }
}

async function postOnce<T>(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  schema: z.ZodType<T>,
  options: PostOptions,
): Promise<T> {
  let reply: unknown;
  try {
    const response = await options.fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(options.attemptTimeoutMs),
    });
    if (!response.ok) {
      await response.body?.cancel();
      const transient = response.status === 429 || response.status >= 500;
      throw new MapsError("http", transient, response.status);
    }
    reply = await response.json();
  } catch (error) {
    if (error instanceof MapsError) throw error;
    if (error instanceof SyntaxError) throw new MapsError("invalid_response", false);
    // The original error can quote the URL or body, so it is not passed on.
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    throw new MapsError(timedOut ? "timeout" : "network", true);
  }
  const parsed = schema.safeParse(reply);
  if (!parsed.success) throw new MapsError("invalid_response", false);
  return parsed.data;
}
