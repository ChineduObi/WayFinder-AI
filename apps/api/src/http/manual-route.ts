import type { ManualPlanRequest, ManualPlanResponse, PlaceView, TripEnd } from "@wayfinder/shared";
import type { LatLng, MapsProvider, Waypoint } from "../maps/provider.js";
import { ApiError } from "./errors.js";
import type { PlaceRefs } from "./place-refs.js";

const MAX_CHOICES = 3;
/** Search near here when the device's location isn't shared. */
const ST_JOHNS: LatLng = { latitude: 47.5615, longitude: -52.7126 };

type End = ManualPlanRequest["origin"];
type Found =
  | { choices: PlaceView[] }
  | { choices: null; place: PlaceView; waypoint: Waypoint };

/** Plans a route between two typed places. No model is involved. */
export async function planManualRoute(
  request: ManualPlanRequest,
  sessionId: string,
  { maps, refs, now }: { maps: MapsProvider; refs: PlaceRefs; now: () => Date },
): Promise<ManualPlanResponse> {
  const near = request.origin.kind === "device" ? request.origin : ST_JOHNS;

  const find = async (about: TripEnd, end: End): Promise<Found> => {
    if (end.kind === "device") {
      const { latitude, longitude } = end;
      const place = { ref: null, label: null, address: null };
      return { choices: null, place, waypoint: { latitude, longitude } };
    }
    if (end.kind === "ref") {
      const placeId = refs.resolve(sessionId, end.ref);
      if (placeId === null) {
        throw new ApiError(400, "unknown_place_ref", `Search for the ${about} again.`);
      }
      const place = { ref: end.ref, label: null, address: null };
      return { choices: null, place, waypoint: { placeId } };
    }
    const places = await maps.findPlaces(end.text, near, MAX_CHOICES);
    const views = places.map((place) => ({
      ref: refs.issue(sessionId, place.placeId),
      label: place.name,
      address: place.address,
    }));
    const [place, found] = [views[0], places[0]];
    if (!place || !found) {
      throw new ApiError(422, "place_not_found", `No match for the ${about}. Try a fuller address.`);
    }
    if (views.length > 1) return { choices: views };
    return { choices: null, place, waypoint: { placeId: found.placeId } };
  };

  const [origin, destination] = await Promise.all([
    find("origin", request.origin),
    find("destination", request.destination),
  ]);

  if (origin.choices || destination.choices) {
    const ends = [
      { about: "origin" as const, found: origin },
      { about: "destination" as const, found: destination },
    ];
    return {
      status: "clarification",
      source: maps.source,
      questions: ends.flatMap(({ about, found }) =>
        found.choices ? [{ about, choices: found.choices }] : [],
      ),
      resolved: ends.flatMap(({ about, found }) =>
        found.choices ? [] : [{ about, place: found.place }],
      ),
    };
  }

  const route = await maps.computeRoute(origin.waypoint, destination.waypoint);
  if (!route) throw new ApiError(422, "no_route", "There is no driving route between these places.");

  // Whole minutes, rounded up, so the times shown always add up.
  const durationMinutes = Math.ceil(route.durationSeconds / 60);
  const departAt = now();
  return {
    status: "route",
    source: maps.source,
    origin: origin.place,
    destination: destination.place,
    durationMinutes,
    distanceMeters: route.distanceMeters,
    departAt: departAt.toISOString(),
    arriveAt: new Date(departAt.getTime() + durationMinutes * 60_000).toISOString(),
    trafficAware: route.trafficAware,
    encodedPolyline: route.encodedPolyline,
  };
}
