import { describe, expect, it } from "vitest";
import { ManualPlanRequestSchema } from "./index.js";

const destination = { kind: "text", text: "Avalon Mall" };
const ok = (value: unknown): boolean => ManualPlanRequestSchema.safeParse(value).success;

describe("ManualPlanRequestSchema", () => {
  it("accepts a typed, chosen or device start", () => {
    expect(ok({ origin: { kind: "text", text: "Signal Hill" }, destination })).toBe(true);
    expect(ok({ origin: { kind: "ref", ref: "a".repeat(22) }, destination })).toBe(true);
    expect(
      ok({ origin: { kind: "device", latitude: 47.5, longitude: -52.7 }, destination }),
    ).toBe(true);
  });

  it.each([
    ["blank text", { kind: "text", text: "  " }],
    ["text over the limit", { kind: "text", text: "a".repeat(201) }],
    ["a malformed ref", { kind: "ref", ref: "ChIJ-a-provider-place-id" }],
    ["latitude out of range", { kind: "device", latitude: 91, longitude: 0 }],
    ["an extra key", { kind: "text", text: "a", placeId: "x" }],
  ])("rejects %s", (_name, origin) => {
    expect(ok({ origin, destination })).toBe(false);
  });

  it("rejects coordinates as a destination", () => {
    const device = { kind: "device", latitude: 47.5, longitude: -52.7 };
    expect(ok({ origin: device, destination: device })).toBe(false);
  });
});
