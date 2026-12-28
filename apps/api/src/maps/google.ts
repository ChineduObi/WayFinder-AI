import { z } from "zod";
import { DEFAULT_POST_OPTIONS, postJson, type PostOptions } from "./post-json.js";
import { MapsError, type MapsProvider, type Waypoint } from "./provider.js";

const PLACES_URL = "https://places.googleapis.com/v1/places:searchText";
const ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes";
const BIAS_RADIUS_METERS = 50_000;

// Only the fields asked for in the field mask. Google leaves out empty ones.
const PlacesReply = z.object({
  places: z
    .array(
      z.object({
        id: z.string().min(1),
        displayName: z.object({ text: z.string().min(1) }).optional(),
        formattedAddress: z.string().min(1).optional(),
      }),
    )
    .default([]),
});

const RoutesReply = z.object({
  routes: z
    .array(
      z.object({
        duration: z.string().regex(/^\d+(\.\d+)?s$/),
        distanceMeters: z.number().int().nonnegative().optional(),
        polyline: z.object({ encodedPolyline: z.string() }).optional(),
      }),
    )
    .default([]),
  /** Present when Google could not honour the request, such as using traffic. */
  fallbackInfo: z.unknown().optional(),
});

const toWaypoint = (point: Waypoint) =>
  "placeId" in point
    ? { placeId: point.placeId }
    : { location: { latLng: { latitude: point.latitude, longitude: point.longitude } } };

export function createGoogleMaps(
  apiKey: string,
  options: PostOptions = DEFAULT_POST_OPTIONS,
): MapsProvider {
  const headers = (fieldMask: string) => ({
    "X-Goog-Api-Key": apiKey,
    "X-Goog-FieldMask": fieldMask,
  });
  return {
    source: "provider",

    findPlaces: async (text, near, limit) => {
      const { places } = await postJson(
        PLACES_URL,
        headers("places.id,places.displayName,places.formattedAddress"),
        {
          textQuery: text,
          pageSize: limit,
          locationBias: {
            circle: {
              center: { latitude: near.latitude, longitude: near.longitude },
              radius: BIAS_RADIUS_METERS,
            },
          },
        },
        PlacesReply,
        options,
      );
      return places.slice(0, limit).map((place) => ({
        placeId: place.id,
        name: place.displayName?.text ?? place.formattedAddress ?? "Unnamed place",
        address: place.formattedAddress ?? null,
      }));
    },

    computeRoute: async (from, to) => {
      const reply = await postJson(
        ROUTES_URL,
        headers(
          "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline,fallbackInfo",
        ),
        {
          origin: toWaypoint(from),
          destination: toWaypoint(to),
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_AWARE",
        },
        RoutesReply,
        options,
      );
      const route = reply.routes[0];
      if (!route) return null;
      const durationSeconds = Number(route.duration.slice(0, -1));
      if (!Number.isFinite(durationSeconds)) throw new MapsError("invalid_response", false);
      return {
        durationSeconds,
        distanceMeters: route.distanceMeters ?? null,
        trafficAware: reply.fallbackInfo === undefined,
        encodedPolyline: route.polyline?.encodedPolyline ?? null,
      };
    },
  };
}
