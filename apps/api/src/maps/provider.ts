import type { Source } from "@wayfinder/shared";

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface FoundPlace {
  placeId: string;
  name: string;
  address: string | null;
}

export type Waypoint = { placeId: string } | LatLng;

export interface Route {
  durationSeconds: number;
  /** null when the provider did not say. */
  distanceMeters: number | null;
  trafficAware: boolean;
  encodedPolyline: string | null;
}

/** Everything the app needs from a maps service. Real ones live in adapters. */
export interface MapsProvider {
  source: Source;
  /** Best matches first. Empty when nothing matches. */
  findPlaces: (text: string, near: LatLng, limit: number) => Promise<FoundPlace[]>;
  /** null when there is no route. */
  computeRoute: (from: Waypoint, to: Waypoint) => Promise<Route | null>;
}

/** Carries only what is safe to log: never the request, the key or the reply. */
export class MapsError extends Error {
  override name = "MapsError";
  constructor(
    readonly reason: "timeout" | "network" | "http" | "invalid_response",
    readonly retryable: boolean,
    readonly httpStatus: number | null = null,
  ) {
    super(`Maps provider failed: ${reason}`);
  }
}
