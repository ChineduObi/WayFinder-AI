import { describe, expect, it } from "vitest";
import { resolveLocalTime } from "./local-time.js";

const utc = (iso: string): number => Date.parse(iso) / 60_000;
const ST_JOHNS = "America/St_Johns";
const NOW = utc("2026-12-28T18:30:00Z"); // 15:00 in St. John's

const resolve = (localTime: string, date: string | null, now = NOW, timeZone = ST_JOHNS) =>
  resolveLocalTime({ localTime, date, timeZone, now });

// Numbers refer to rows in docs/solver-cases.md.
describe("resolveLocalTime", () => {
  it("40: uses UTC-3:30 in winter", () => {
    expect(resolve("16:30", "2026-12-28")).toEqual({
      ok: true,
      at: utc("2026-12-28T20:00:00Z"),
      date: "2026-12-28",
    });
  });

  it("41: uses UTC-2:30 in summer", () => {
    expect(resolve("16:30", "2026-07-15")).toMatchObject({ at: utc("2026-07-15T19:00:00Z") });
  });

  it("42: rejects a time skipped when clocks go forward", () => {
    expect(resolve("02:30", "2027-03-14")).toEqual({ ok: false, reason: "nonexistent" });
  });

  it("43: takes the earlier of two when clocks go back", () => {
    expect(resolve("01:30", "2026-11-01")).toMatchObject({ at: utc("2026-11-01T04:00:00Z") });
  });

  it("44: with no date, means today if the time is still ahead", () => {
    expect(resolve("16:30", null)).toEqual({
      ok: true,
      at: utc("2026-12-28T20:00:00Z"),
      date: "2026-12-28",
    });
  });

  it("45: with no date, means tomorrow if the time has passed", () => {
    expect(resolve("16:30", null, utc("2026-12-28T20:30:00Z"))).toEqual({
      ok: true,
      at: utc("2026-12-29T20:00:00Z"),
      date: "2026-12-29",
    });
  });

  it("takes the local date, not the UTC date", () => {
    // 22:00 on the 28th in St. John's is already the 29th in UTC.
    expect(resolve("23:00", null, utc("2026-12-29T01:30:00Z"))).toMatchObject({
      date: "2026-12-28",
    });
  });

  it("with no date, uses the second pass of a repeated time once the first is gone", () => {
    expect(resolve("01:30", null, utc("2026-11-01T04:10:00Z"))).toMatchObject({
      at: utc("2026-11-01T05:00:00Z"),
      date: "2026-11-01",
    });
  });

  it("handles a zone ahead of UTC and midnight", () => {
    expect(resolve("00:00", "2026-12-28", NOW, "Asia/Tokyo")).toMatchObject({
      at: utc("2026-12-27T15:00:00Z"),
    });
  });
});
