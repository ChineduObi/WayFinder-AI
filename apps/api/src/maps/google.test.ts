import { describe, expect, it, vi } from "vitest";
import { createGoogleMaps } from "./google.js";
import { MapsError } from "./provider.js";

const KEY = "test-key";
const NEAR = { latitude: 47.56, longitude: -52.71 };
const json = (body: unknown, status = 200) => () => Promise.resolve(Response.json(body, { status }));
const ROUTE = { duration: "680.5s", distanceMeters: 7400, polyline: { encodedPolyline: "abc" } };

/** Replies in turn, then repeats the last one. No request leaves the process. */
function google(...replies: (() => Promise<Response>)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const sleep = vi.fn(() => Promise.resolve());
  const maps = createGoogleMaps(KEY, {
    fetch: (url, init) => {
      calls.push({ url: url as string, init: init ?? {} });
      const reply = replies[Math.min(calls.length, replies.length) - 1];
      return reply ? reply() : Promise.reject(new Error("no reply"));
    },
    sleep,
    attemptTimeoutMs: 50,
    retryDelaysMs: [250, 750],
  });
  return { maps, calls, sleep };
}
const failure = async (promise: Promise<unknown>): Promise<MapsError> => {
  const error: unknown = await promise.catch((e: unknown) => e);
  if (!(error instanceof MapsError)) throw new Error("expected a MapsError");
  return error;
};

describe("findPlaces", () => {
  it("asks only for the fields it needs and maps the reply", async () => {
    const { maps, calls } = google(
      json({
        places: [
          { id: "p1", displayName: { text: "Avalon Mall" }, formattedAddress: "48 Kenmount Rd" },
          { id: "p2" },
        ],
      }),
    );
    expect(await maps.findPlaces("the mall", NEAR, 3)).toEqual([
      { placeId: "p1", name: "Avalon Mall", address: "48 Kenmount Rd" },
      { placeId: "p2", name: "Unnamed place", address: null },
    ]);
    expect(calls[0]?.url).toBe("https://places.googleapis.com/v1/places:searchText");
    expect(calls[0]?.init.headers).toMatchObject({
      "X-Goog-Api-Key": KEY,
      "X-Goog-FieldMask": "places.id,places.displayName,places.formattedAddress",
    });
    expect(JSON.parse(calls[0]?.init.body as string)).toEqual({
      textQuery: "the mall",
      pageSize: 3,
      locationBias: { circle: { center: NEAR, radius: 50_000 } },
    });
  });

  it("returns nothing when Google leaves the list out", async () => {
    expect(await google(json({})).maps.findPlaces("x", NEAR, 3)).toEqual([]);
  });
});

describe("computeRoute", () => {
  it("sends a place ID or a location, and maps the reply", async () => {
    const { maps, calls } = google(json({ routes: [ROUTE] }));
    expect(await maps.computeRoute(NEAR, { placeId: "p1" })).toEqual({
      durationSeconds: 680.5,
      distanceMeters: 7400,
      trafficAware: true,
      encodedPolyline: "abc",
    });
    expect(JSON.parse(calls[0]?.init.body as string)).toMatchObject({
      origin: { location: { latLng: NEAR } },
      destination: { placeId: "p1" },
      routingPreference: "TRAFFIC_AWARE",
    });
  });

  it("reports missing distance as unknown, not 0", async () => {
    const { maps } = google(json({ routes: [{ duration: "0s" }] }));
    expect(await maps.computeRoute(NEAR, NEAR)).toMatchObject({ distanceMeters: null });
  });

  it("says when traffic was not used", async () => {
    const { maps } = google(json({ routes: [ROUTE], fallbackInfo: { reason: "SERVER_ERROR" } }));
    expect(await maps.computeRoute(NEAR, NEAR)).toMatchObject({ trafficAware: false });
  });

  it("returns null when there is no route", async () => {
    expect(await google(json({})).maps.computeRoute(NEAR, NEAR)).toBeNull();
  });
});

describe("failures", () => {
  it.each([429, 500, 503])("retries %i and recovers", async (status) => {
    const { maps, calls, sleep } = google(json({}, status), json({ routes: [ROUTE] }));
    expect(await maps.computeRoute(NEAR, NEAR)).not.toBeNull();
    expect(calls).toHaveLength(2);
    expect(sleep.mock.calls).toEqual([[250]]);
  });

  it("stops after two retries", async () => {
    const { maps, calls } = google(json({}, 503));
    expect(await failure(maps.computeRoute(NEAR, NEAR))).toMatchObject({
      reason: "http",
      retryable: true,
      httpStatus: 503,
    });
    expect(calls).toHaveLength(3);
  });

  it.each([400, 403])("does not retry %i", async (status) => {
    const { maps, calls } = google(json({ error: { message: "secret detail" } }, status));
    const error = await failure(maps.computeRoute(NEAR, NEAR));
    expect(error).toMatchObject({ retryable: false, httpStatus: status });
    expect(error.message).not.toContain("secret");
    expect(calls).toHaveLength(1);
  });

  it.each([
    ["an unexpected shape", json({ routes: [{ duration: 680 }] })],
    ["text that isn't JSON", () => Promise.resolve(new Response("<html>"))],
  ])("rejects %s without retrying", async (_name, reply) => {
    const { maps, calls } = google(reply);
    expect(await failure(maps.computeRoute(NEAR, NEAR))).toMatchObject({
      reason: "invalid_response",
    });
    expect(calls).toHaveLength(1);
  });

  it("gives up on a call that hangs", async () => {
    const hang = createGoogleMaps(KEY, {
      fetch: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(init.signal?.reason as Error);
          });
        }),
      sleep: () => Promise.resolve(),
      attemptTimeoutMs: 10,
      retryDelaysMs: [1],
    });
    expect(await failure(hang.computeRoute(NEAR, NEAR))).toMatchObject({
      reason: "timeout",
      retryable: true,
    });
  });

  it("hides the original network error, which can quote the request", async () => {
    const { maps } = google(() => Promise.reject(new TypeError(`failed: ${KEY}`)));
    const error = await failure(maps.computeRoute(NEAR, NEAR));
    expect(error.reason).toBe("network");
    expect(error.cause).toBeUndefined();
    expect(error.message).not.toContain(KEY);
  });
});
