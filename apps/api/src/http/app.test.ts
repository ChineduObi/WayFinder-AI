import { ApiErrorSchema, ManualPlanResponseSchema } from "@wayfinder/shared";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase } from "../db/test-database.js";
import { createFakeMaps } from "../maps/fake.js";
import { MapsError, type MapsProvider } from "../maps/provider.js";
import { createApp } from "./app.js";

const PLAN = "/api/trips/plan/manual";
const DAY = 24 * 60 * 60 * 1000;
const text = (value: string) => ({ kind: "text", text: value });
const ref = (value: string | null | undefined) => ({ kind: "ref", ref: value });
const device = { kind: "device", latitude: 47.123456, longitude: -52.654321 };

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let time: Date;
let logs: string[];
beforeAll(async () => {
  db = await createTestDatabase();
}, 60_000);
afterAll(() => db.raw.close());
beforeEach(() => {
  time = new Date("2026-12-28T17:30:00Z");
  logs = [];
});

const start = (maps: Partial<MapsProvider> = {}, secureCookies = false) =>
  createApp({
    db,
    maps: { ...createFakeMaps(), ...maps },
    log: (event, fields) => logs.push(JSON.stringify({ event, ...fields })),
    now: () => time,
    secureCookies,
  });
type App = ReturnType<typeof start>;

/** A browser that has started a session and keeps its cookie. */
const visitor = async (app: App) => {
  const agent = request.agent(app);
  await agent.post("/api/sessions").expect(204);
  return agent;
};
type Visitor = Awaited<ReturnType<typeof visitor>>;
const plan = async (agent: Visitor, origin: unknown, destination: unknown) =>
  ManualPlanResponseSchema.parse(
    (await agent.post(PLAN).send({ origin, destination }).expect(200)).body,
  );
const refused = async (pending: request.Test, status: number, code: string) => {
  const response = await pending.expect(status);
  const body = ApiErrorSchema.parse(response.body);
  expect(body.code).toBe(code);
  expect(body.requestId).toBe(response.headers["x-request-id"]);
  return body;
};

describe("sessions", () => {
  it("sets a cookie that scripts can't read", async () => {
    const response = await request(start({}, true)).post("/api/sessions").expect(204);
    const cookie = String(response.headers["set-cookie"]);
    for (const part of ["HttpOnly", "SameSite=Lax", "Secure", "Max-Age=2592000"]) {
      expect(cookie).toContain(part);
    }
  });

  it("keeps the same session when called again", async () => {
    const agent = await visitor(start());
    const before = await db.query("SELECT id FROM sessions", []);
    await agent.post("/api/sessions").expect(204);
    expect(await db.query("SELECT id FROM sessions", [])).toHaveLength(before.length);
  });

  it("refuses a missing, made-up or expired session", async () => {
    const app = start();
    const body = { origin: text("signal hill"), destination: text("airport") };
    await refused(request(app).post(PLAN).send(body), 401, "session_required");
    await refused(
      request(app).post(PLAN).set("Cookie", "wayfinder_session=made-up").send(body),
      401,
      "session_required",
    );
    const agent = await visitor(app);
    time = new Date(time.getTime() + 30 * DAY);
    await refused(agent.post(PLAN).send(body), 401, "session_required");
  });
});

describe("manual route", () => {
  it("plans between two typed places and labels simulated data", async () => {
    const result = await plan(await visitor(start()), text("Signal Hill"), text("airport"));
    expect(result).toMatchObject({
      status: "route",
      source: "simulated",
      origin: { label: "Signal Hill (simulated)" },
      durationMinutes: 12,
      distanceMeters: 7400,
      departAt: "2026-12-28T17:30:00.000Z",
      arriveAt: "2026-12-28T17:42:00.000Z",
    });
  });

  it("asks which mall, then routes to the chosen one", async () => {
    const routed: unknown[] = [];
    const agent = await visitor(
      start({
        computeRoute: (from, to) => {
          routed.push(from, to);
          return createFakeMaps().computeRoute(from, to);
        },
      }),
    );
    const asked = await plan(agent, text("signal hill"), text("the mall"));
    if (asked.status !== "clarification") throw new Error("expected a clarification");
    expect(asked.source).toBe("simulated");
    expect(asked.questions).toMatchObject([{ about: "destination", choices: [{}, {}] }]);
    expect(asked.resolved).toMatchObject([{ about: "origin" }]);
    expect(routed).toEqual([]);

    const chosen = asked.questions[0]?.choices[1]?.ref;
    const result = await plan(agent, ref(asked.resolved[0]?.place.ref), ref(chosen));
    expect(result).toMatchObject({ status: "route", destination: { ref: chosen } });
    expect(routed).toEqual([{ placeId: "fake-signal-hill" }, { placeId: "fake-village-mall" }]);
  });

  it("starts from the device's location and searches near it", async () => {
    let searchedNear: unknown;
    const agent = await visitor(
      start({
        findPlaces: (query, near, limit) => {
          searchedNear = near;
          return createFakeMaps().findPlaces(query, near, limit);
        },
      }),
    );
    const result = await plan(agent, device, text("airport"));
    expect(result).toMatchObject({ origin: { ref: null, label: null } });
    expect(searchedNear).toMatchObject({ latitude: device.latitude });
  });

  it("never sends the provider's place IDs to the client", async () => {
    const agent = await visitor(start());
    const asked = await plan(agent, text("signal hill"), text("mall"));
    expect(JSON.stringify(asked)).not.toContain("fake-");
  });

  it("refuses a ref from another session, or an expired one", async () => {
    const app = start();
    const owner = await visitor(app);
    const asked = await plan(owner, text("signal hill"), text("mall"));
    if (asked.status !== "clarification") throw new Error("expected a clarification");
    const body = { origin: device, destination: ref(asked.questions[0]?.choices[0]?.ref) };

    await refused((await visitor(app)).post(PLAN).send(body), 400, "unknown_place_ref");
    await owner.post(PLAN).send(body).expect(200);
    time = new Date(time.getTime() + 30 * 60 * 1000);
    await refused(owner.post(PLAN).send(body), 400, "unknown_place_ref");
  });

  it("does not save anything", async () => {
    await plan(await visitor(start()), text("signal hill"), text("airport"));
    expect(await db.query("SELECT id FROM trips", [])).toEqual([]);
  });
});

describe("errors", () => {
  const body = { origin: text("signal hill"), destination: text("airport") };

  it("names bad fields without repeating what was sent", async () => {
    const agent = await visitor(start());
    const error = await refused(
      agent.post(PLAN).send({ origin: { kind: "text", text: "", secret: 1 }, destination: device }),
      400,
      "invalid_request",
    );
    expect(error.message).toContain("origin.text");
    expect(error.message).not.toContain("47.1");
  });

  it("handles broken JSON, a large body and an unknown address", async () => {
    const agent = await visitor(start());
    const send = (raw: string) => agent.post(PLAN).set("Content-Type", "application/json").send(raw);
    await refused(send("{nope"), 400, "invalid_json");
    await refused(send(JSON.stringify("x".repeat(20_000))), 413, "request_too_large");
    await refused(agent.get("/api/nothing"), 404, "not_found");
  });

  it("says when a place or route isn't found", async () => {
    const lost = { ...body, destination: text("atlantis") };
    await refused((await visitor(start())).post(PLAN).send(lost), 422, "place_not_found");
    const noRoute = start({ computeRoute: () => Promise.resolve(null) });
    await refused((await visitor(noRoute)).post(PLAN).send(body), 422, "no_route");
  });

  it.each([
    [503, true],
    [502, false],
  ])("answers %i when the maps service fails", async (status, retryable) => {
    const app = start({ computeRoute: () => Promise.reject(new MapsError("http", retryable, 500)) });
    const error = await refused(
      (await visitor(app)).post(PLAN).send(body),
      status,
      "maps_unavailable",
    );
    expect(error.retryable).toBe(retryable);
  });

  it("hides unexpected errors", async () => {
    const app = start({ computeRoute: () => Promise.reject(new Error("private detail")) });
    const error = await refused((await visitor(app)).post(PLAN).send(body), 500, "internal_error");
    expect(error.message).not.toContain("private");
    expect(logs.join()).toContain("unexpected_error");
    expect(logs.join()).not.toContain("private");
  });
});

it("never logs addresses, coordinates or cookies", async () => {
  const agent = await visitor(start());
  await plan(agent, device, text("airport"));
  await agent.post(`${PLAN}?q=airport`).send({ origin: device, destination: text("atlantis") });
  expect(logs.filter((line) => line.includes('"request"'))).toHaveLength(3);
  expect(logs.join()).toContain(PLAN);
  for (const secret of ["airport", "atlantis", "47.1234", "-52.6543", "wayfinder_session"]) {
    expect(logs.join().toLowerCase()).not.toContain(secret);
  }
});
