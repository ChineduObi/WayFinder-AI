import { randomUUID } from "node:crypto";
import { ManualPlanRequestSchema } from "@wayfinder/shared";
import express, { type Express, type Request, type RequestHandler, type Response } from "express";
import type { Database } from "../db/database.js";
import { createSession, SESSION_MAX_IDLE_MS, useSession } from "../db/sessions.js";
import type { MapsProvider } from "../maps/provider.js";
import { ApiError, errorHandler, notFound, parse } from "./errors.js";
import type { Log } from "./log.js";
import { planManualRoute } from "./manual-route.js";
import { createPlaceRefs } from "./place-refs.js";

const COOKIE = "wayfinder_session";

export interface AppDependencies {
  db: Database;
  maps: MapsProvider;
  log: Log;
  now: () => Date;
  /** Send the cookie over HTTPS only. */
  secureCookies: boolean;
}

export function createApp({ db, maps, log, now, secureCookies }: AppDependencies): Express {
  const app = express();
  const refs = createPlaceRefs(now);
  app.disable("x-powered-by");

  app.use((req, res, next) => {
    const requestId = randomUUID();
    const started = performance.now();
    res.locals.requestId = requestId;
    res.set("X-Request-Id", requestId);
    res.set("Cache-Control", "no-store");
    res.on("finish", () => {
      // The route pattern, not the URL, which could carry something private.
      const route = (req.route as { path: string } | undefined)?.path ?? "none";
      const ms = Math.round(performance.now() - started);
      log("request", { requestId, method: req.method, route, status: res.statusCode, ms });
    });
    next();
  });
  app.use(express.json({ limit: "10kb" }));

  const setCookie = (res: Response, token: string): void => {
    res.cookie(COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies,
      maxAge: SESSION_MAX_IDLE_MS,
      path: "/api",
    });
  };

  /** Finds the caller's session and renews its cookie. */
  const findSession = async (req: Request, res: Response): Promise<string | null> => {
    const token = readCookie(req.headers.cookie, COOKIE);
    const sessionId = token === null ? null : await useSession(db, token, now());
    if (token !== null && sessionId !== null) setCookie(res, token);
    return sessionId;
  };

  const requireSession: RequestHandler = async (req, res, next) => {
    const sessionId = await findSession(req, res);
    if (sessionId === null) {
      throw new ApiError(401, "session_required", "Your session has ended. Start a new one.");
    }
    res.locals.sessionId = sessionId;
    next();
  };

  app.post("/api/sessions", async (req, res) => {
    // Calling this again keeps the same session, so nothing is lost.
    if ((await findSession(req, res)) === null) setCookie(res, await createSession(db, now()));
    res.status(204).end();
  });

  app.post("/api/trips/plan/manual", requireSession, async (req, res) => {
    const request = parse(ManualPlanRequestSchema, req.body);
    const { sessionId } = res.locals as { sessionId: string };
    res.json(await planManualRoute(request, sessionId, { maps, refs, now }));
  });

  app.use(notFound);
  app.use(errorHandler(log));
  return app;
}

function readCookie(header: string | undefined, name: string): string | null {
  for (const pair of header?.split(";") ?? []) {
    const [key, value] = pair.trim().split("=", 2);
    if (key === name && value) return value;
  }
  return null;
}
