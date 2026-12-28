import { describe, expect, it } from "vitest";
import { readConfig } from "./config.js";

const DATABASE_URL = "postgres://app:hunter2@localhost/wayfinder";

describe("readConfig", () => {
  it("defaults to the fake maps provider", () => {
    expect(readConfig({ DATABASE_URL, GOOGLE_MAPS_API_KEY: "" })).toEqual({
      NODE_ENV: "development",
      PORT: 3000,
      DATABASE_URL,
      MAPS_PROVIDER: "fake",
    });
  });

  it("needs a key for Google", () => {
    expect(() => readConfig({ DATABASE_URL, MAPS_PROVIDER: "google" })).toThrow(
      /GOOGLE_MAPS_API_KEY/,
    );
  });

  it("names a bad setting without printing its value", () => {
    const bad = () => readConfig({ PORT: "hunter2" });
    expect(bad).toThrow(/PORT, DATABASE_URL/);
    expect(bad).not.toThrow(/hunter2/);
  });
});
