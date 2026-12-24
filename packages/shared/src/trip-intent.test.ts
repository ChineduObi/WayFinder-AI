import { describe, expect, expectTypeOf, it } from "vitest";
import {
  MAX_TRIP_TEXT_CHARS,
  TripIntentSchema,
  TripTextSchema,
  type TripIntent,
} from "./index.js";

// The interface exactly as written in SPEC §3. The type test below fails to
// compile if the schema drifts from it in either direction.
type Strength = "must" | "prefer";
interface SpecTripIntent {
  destination: { query: string };
  stops: {
    ref: string;
    query: string;
    category: "fuel" | "ev_charging" | "coffee" | "pharmacy" | "grocery" | "other";
    attributes: {
      key: "accessible_parking" | "open_on_arrival" | "quiet" | "other";
      text: string;
      strength: Strength;
    }[];
    dwellMinutes: number | null;
  }[];
  ordering: { before: string; after: string; strength: Strength }[];
  arriveBy: { localTime: string; date: string | null; strength: Strength } | null;
  maxDetourMinutes: { value: number; strength: Strength } | null;
  avoidTolls: Strength | null;
  clarifications: { about: string; question: string }[];
}

const minimal = (): TripIntent => ({
  destination: { query: "the mall" },
  stops: [],
  ordering: [],
  arriveBy: null,
  maxDetourMinutes: null,
  avoidTolls: null,
  clarifications: [],
});

const stop = (ref: string, overrides: Record<string, unknown> = {}) => ({
  ref,
  query: "gas station",
  category: "fuel",
  attributes: [],
  dwellMinutes: null,
  ...overrides,
});

const full = () => ({
  destination: { query: "Avalon Mall" },
  stops: [
    stop("s1"),
    stop("s2", {
      query: "quiet coffee shop",
      category: "coffee",
      attributes: [
        { key: "quiet", text: "quiet", strength: "prefer" },
        { key: "accessible_parking", text: "accessible parking", strength: "must" },
      ],
      dwellMinutes: 15,
    }),
  ],
  ordering: [{ before: "s1", after: "s2", strength: "must" }],
  arriveBy: { localTime: "16:30", date: "2026-12-24", strength: "must" },
  maxDetourMinutes: { value: 10, strength: "prefer" },
  avoidTolls: "prefer",
  clarifications: [{ about: "destination", question: "Which mall do you mean?" }],
});

const parse = (input: unknown) => TripIntentSchema.safeParse(input);
const issuePaths = (input: unknown) =>
  parse(input).error?.issues.map((i) => i.path.join(".")) ?? [];

describe("TripIntent type", () => {
  it("matches the interface in SPEC §3 exactly", () => {
    expectTypeOf<TripIntent>().toEqualTypeOf<SpecTripIntent>();
  });
});

describe("TripIntentSchema: valid input", () => {
  it("accepts a minimal intent", () => {
    expect(parse(minimal()).success).toBe(true);
  });

  it("accepts a fully populated intent", () => {
    expect(parse(full()).success).toBe(true);
  });

  it("accepts the maximum of 5 stops", () => {
    const input = { ...minimal(), stops: ["s1", "s2", "s3", "s4", "s5"].map((r) => stop(r)) };
    expect(parse(input).success).toBe(true);
  });

  it("accepts a cycle of must orderings (the solver reports it, not the schema)", () => {
    const input = {
      ...minimal(),
      stops: [stop("s1"), stop("s2")],
      ordering: [
        { before: "s1", after: "s2", strength: "must" },
        { before: "s2", after: "s1", strength: "must" },
      ],
    };
    expect(parse(input).success).toBe(true);
  });

  it("accepts the edges of the time range", () => {
    for (const localTime of ["00:00", "23:59"]) {
      const input = { ...minimal(), arriveBy: { localTime, date: null, strength: "must" } };
      expect(parse(input).success, localTime).toBe(true);
    }
  });

  it("trims whitespace around text fields", () => {
    const result = parse({ ...minimal(), destination: { query: "  the mall  " } });
    expect(result.data?.destination.query).toBe("the mall");
  });
});

describe("TripIntentSchema: invented facts are rejected", () => {
  it.each([
    ["top-level coordinates", { ...minimal(), origin: { lat: 47.56, lng: -52.71 } }],
    ["destination lat/lng", { ...minimal(), destination: { query: "mall", lat: 47.5, lng: -52.7 } }],
    ["destination placeId", { ...minimal(), destination: { query: "mall", placeId: "ChIJ123" } }],
    ["stop coordinates", { ...minimal(), stops: [stop("s1", { location: { lat: 1, lng: 2 } })] }],
    ["stop ETA", { ...minimal(), stops: [stop("s1", { eta: "16:05" })] }],
    ["route distance", { ...minimal(), distanceMeters: 12000 }],
    ["route duration", { ...minimal(), durationMinutes: 25 }],
    ["opening hours on an attribute", {
      ...minimal(),
      stops: [stop("s1", { attributes: [{ key: "open_on_arrival", text: "open", strength: "must", hours: "9-5" }] })],
    }],
  ])("rejects %s", (_label, input) => {
    const result = parse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.some((i) => i.code === "unrecognized_keys")).toBe(true);
  });
});

describe("TripIntentSchema: malformed input", () => {
  it.each([
    ["not an object", "take me to the mall"],
    ["null", null],
    ["missing destination", (({ destination: _d, ...rest }) => rest)(minimal())],
    ["missing a nullable field instead of null", (({ arriveBy: _a, ...rest }) => rest)(minimal())],
    ["empty destination query", { ...minimal(), destination: { query: "   " } }],
    ["unknown category", { ...minimal(), stops: [stop("s1", { category: "restaurant" })] }],
    ["unknown attribute key", {
      ...minimal(),
      stops: [stop("s1", { attributes: [{ key: "cheap", text: "cheap", strength: "prefer" }] })],
    }],
    ["unknown strength", { ...minimal(), avoidTolls: "should" }],
    ["stop ref outside s1-s5", { ...minimal(), stops: [stop("s6")] }],
    ["stop ref in another format", { ...minimal(), stops: [stop("stop1")] }],
    ["negative dwell", { ...minimal(), stops: [stop("s1", { dwellMinutes: -5 })] }],
    ["zero dwell", { ...minimal(), stops: [stop("s1", { dwellMinutes: 0 })] }],
    ["fractional dwell", { ...minimal(), stops: [stop("s1", { dwellMinutes: 2.5 })] }],
    ["dwell as a string", { ...minimal(), stops: [stop("s1", { dwellMinutes: "15" })] }],
    ["12-hour time", { ...minimal(), arriveBy: { localTime: "4:30pm", date: null, strength: "must" } }],
    ["hour 24", { ...minimal(), arriveBy: { localTime: "24:00", date: null, strength: "must" } }],
    ["single-digit hour", { ...minimal(), arriveBy: { localTime: "9:00", date: null, strength: "must" } }],
    ["time with seconds", { ...minimal(), arriveBy: { localTime: "16:30:00", date: null, strength: "must" } }],
    ["impossible date", { ...minimal(), arriveBy: { localTime: "16:30", date: "2026-02-30", strength: "must" } }],
    ["non-ISO date", { ...minimal(), arriveBy: { localTime: "16:30", date: "24/12/2026", strength: "must" } }],
    ["zero detour", { ...minimal(), maxDetourMinutes: { value: 0, strength: "must" } }],
  ])("rejects %s", (_label, input) => {
    expect(parse(input).success).toBe(false);
  });

  it("rejects duplicate stop refs", () => {
    const input = { ...minimal(), stops: [stop("s1"), stop("s1")] };
    expect(issuePaths(input)).toContain("stops.1.ref");
  });

  it("rejects ordering that refers to a stop that does not exist", () => {
    const input = {
      ...minimal(),
      stops: [stop("s1")],
      ordering: [{ before: "s1", after: "s2", strength: "must" }],
    };
    expect(issuePaths(input)).toContain("ordering.0.after");
  });

  it("rejects a stop ordered relative to itself", () => {
    const input = {
      ...minimal(),
      stops: [stop("s1")],
      ordering: [{ before: "s1", after: "s1", strength: "prefer" }],
    };
    expect(issuePaths(input)).toContain("ordering.0");
  });
});

describe("TripIntentSchema: over-limit input", () => {
  it("rejects 6 stops", () => {
    const input = {
      ...minimal(),
      stops: ["s1", "s2", "s3", "s4", "s5", "s5"].map((r) => stop(r)),
    };
    expect(issuePaths(input)).toContain("stops");
  });

  it("rejects a 201-character query and accepts 200", () => {
    expect(parse({ ...minimal(), destination: { query: "a".repeat(200) } }).success).toBe(true);
    expect(parse({ ...minimal(), destination: { query: "a".repeat(201) } }).success).toBe(false);
  });

  it("rejects more than 5 attributes on a stop", () => {
    const attr = { key: "other", text: "x", strength: "prefer" };
    const input = { ...minimal(), stops: [stop("s1", { attributes: Array(6).fill(attr) })] };
    expect(parse(input).success).toBe(false);
  });

  it("rejects more than 5 clarifications", () => {
    const c = { about: "destination", question: "Which one?" };
    expect(parse({ ...minimal(), clarifications: Array(6).fill(c) }).success).toBe(false);
  });

  it("rejects dwell over 240 minutes and detour over 120 minutes", () => {
    expect(parse({ ...minimal(), stops: [stop("s1", { dwellMinutes: 241 })] }).success).toBe(false);
    expect(parse({ ...minimal(), maxDetourMinutes: { value: 121, strength: "must" } }).success).toBe(
      false,
    );
  });
});

describe("TripTextSchema", () => {
  it("accepts exactly 1,000 characters", () => {
    expect(TripTextSchema.safeParse("a".repeat(MAX_TRIP_TEXT_CHARS)).success).toBe(true);
  });

  it("rejects 1,001 characters", () => {
    expect(TripTextSchema.safeParse("a".repeat(MAX_TRIP_TEXT_CHARS + 1)).success).toBe(false);
  });

  it("counts an emoji as one character", () => {
    // "⛽" is 1 UTF-16 unit, "🚗" is 2. 1,000 cars must still be accepted.
    expect("🚗".length).toBe(2);
    expect(TripTextSchema.safeParse("🚗".repeat(MAX_TRIP_TEXT_CHARS)).success).toBe(true);
    expect(TripTextSchema.safeParse("🚗".repeat(MAX_TRIP_TEXT_CHARS + 1)).success).toBe(false);
  });

  it("rejects empty and whitespace-only text", () => {
    expect(TripTextSchema.safeParse("").success).toBe(false);
    expect(TripTextSchema.safeParse("   \n ").success).toBe(false);
  });

  it("rejects non-strings", () => {
    expect(TripTextSchema.safeParse(42).success).toBe(false);
    expect(TripTextSchema.safeParse({ text: "hi" }).success).toBe(false);
  });
});
