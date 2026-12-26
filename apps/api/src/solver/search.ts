import {
  OPEN_ON_ARRIVAL,
  type Candidate,
  type Check,
  type Constraint,
  type Known,
  type LegBand,
  type Plan,
  type SolverInput,
  type SolverStop,
  type Visit,
} from "./types.js";

/** Looks up a leg by the moment the user sets off along it. No provider calls. */
export type TravelTime = (from: string, to: string, departAt: number) => LegBand | undefined;

interface Lookup {
  travelTime: TravelTime;
  /** The fastest a leg can ever be, or Infinity if it is missing. */
  fastest: (from: string, to: string) => number;
}

export function buildLookup(input: SolverInput): Lookup {
  const legs = new Map<string, Map<string, LegBand[]>>();
  for (const leg of input.legs) {
    const row = legs.get(leg.from) ?? new Map<string, LegBand[]>();
    row.set(leg.to, leg.bands);
    legs.set(leg.from, row);
  }
  const bandsOf = (from: string, to: string): LegBand[] => legs.get(from)?.get(to) ?? [];
  return {
    travelTime: (from, to, departAt) =>
      bandsOf(from, to).findLast((band) => band.from === null || band.from <= departAt),
    fastest: (from, to) => Math.min(...bandsOf(from, to).map((band) => band.minutes)),
  };
}

function hoursDuring(candidate: Candidate, arriveAt: number, leaveAt: number): Visit["hours"] {
  if (candidate.hours === "unknown") return "unknown";
  const open = candidate.hours.some((h) => h.from <= arriveAt && leaveAt <= h.to);
  return open ? "open" : "closed";
}

const statusOf = (value: Known): Check["status"] =>
  value === "unknown" ? "unknown" : value ? "met" : "unmet";

const attributeOf = (candidate: Candidate, key: string): Known =>
  Object.hasOwn(candidate.attributes, key) ? (candidate.attributes[key] ?? "unknown") : "unknown";

interface Route {
  arriveAt: number;
  travelMinutes: number;
  meters: number;
  tolls: Known;
  visits: Visit[];
  /** Candidate visited for each stop. */
  chosen: Map<string, Candidate>;
}

function checkConstraint(
  constraint: Constraint,
  route: Route,
  directMinutes: number | undefined,
): Check {
  const result = (status: Check["status"], required: number | null, actual: number | null) => ({
    constraintId: constraint.id,
    kind: constraint.kind,
    strength: constraint.strength,
    status,
    required,
    actual,
  });
  switch (constraint.kind) {
    case "attribute": {
      if (constraint.key === OPEN_ON_ARRIVAL) {
        const hours = route.visits.find((v) => v.stopId === constraint.stopId)?.hours;
        return result(hours === "open" ? "met" : hours === "closed" ? "unmet" : "unknown", null, null);
      }
      const candidate = route.chosen.get(constraint.stopId);
      const value = candidate ? attributeOf(candidate, constraint.key) : "unknown";
      return result(statusOf(value), null, null);
    }
    case "order": {
      const position = (id: string): number => route.visits.findIndex((v) => v.stopId === id);
      const met = position(constraint.before) < position(constraint.after);
      return result(met ? "met" : "unmet", null, null);
    }
    case "arrive_by": {
      const met = route.arriveAt <= constraint.at;
      return result(met ? "met" : "unmet", constraint.at, route.arriveAt);
    }
    case "max_detour": {
      if (directMinutes === undefined) return result("unknown", constraint.minutes, null);
      const detour = route.travelMinutes - directMinutes;
      return result(detour <= constraint.minutes ? "met" : "unmet", constraint.minutes, detour);
    }
    case "avoid_tolls":
      return result(
        route.tolls === "unknown" ? "unknown" : route.tolls ? "unmet" : "met",
        null,
        null,
      );
  }
}

/** Any toll makes the route tolled; otherwise any unknown makes it unknown. */
const combineTolls = (a: Known, b: Known): Known =>
  a === true || b === true ? true : a === "unknown" || b === "unknown" ? "unknown" : false;

/**
 * Walks every order and choice of candidates, depth first, and calls `visit`
 * with each complete plan. `visit` returns true to stop early.
 *
 * With `enforceMusts`, branches that already break a must are cut, so every
 * plan reported is feasible. Without it, only missing legs are cut.
 */
export function search(
  input: SolverInput,
  enforceMusts: boolean,
  visit: (plan: Plan) => boolean,
): void {
  const { originId, destinationId, departAt, constraints } = input;
  const { travelTime, fastest } = buildLookup(input);
  const directMinutes = travelTime(originId, destinationId, departAt)?.minutes;

  const musts = enforceMusts ? constraints.filter((c) => c.strength === "must") : [];
  let deadline = Infinity;
  let maxTravel = Infinity;
  let avoidTolls = false;
  for (const must of musts) {
    if (must.kind === "arrive_by") deadline = must.at;
    if (must.kind === "avoid_tolls") avoidTolls = true;
    if (must.kind === "max_detour" && directMinutes !== undefined) {
      maxTravel = directMinutes + must.minutes;
    }
  }

  const totalDwell = input.stops.reduce((sum, stop) => sum + stop.dwellMinutes, 0);
  const slowestLeg = input.legs.reduce(
    (max, leg) => leg.bands.reduce((m, band) => Math.max(m, band.minutes), max),
    0,
  );
  const latestEnd = departAt + totalDwell + slowestLeg * (input.stops.length + 1);

  /** Rules out places that are shut for the whole time the trip could reach them. */
  const couldBeOpen = (candidate: Candidate, dwellMinutes: number): boolean =>
    candidate.hours === "unknown" ||
    candidate.hours.some(
      (h) => Math.max(h.from, departAt) + dwellMinutes <= Math.min(h.to, latestEnd),
    );

  const stops: SolverStop[] = input.stops.map((stop) => ({
    ...stop,
    candidates: stop.candidates.filter(
      (candidate) =>
        (!enforceMusts || couldBeOpen(candidate, stop.dwellMinutes)) &&
        musts.every(
          (must) =>
            must.kind !== "attribute" ||
            must.stopId !== stop.id ||
            must.key === OPEN_ON_ARRIVAL ||
            attributeOf(candidate, must.key) !== false,
        ),
    ),
  }));
  if (stops.some((stop) => stop.candidates.length === 0)) return;

  // Bit i of a mask is stop i. blockers[i] must all be visited before stop i.
  const blockers = stops.map((stop) =>
    musts.reduce(
      (mask, must) =>
        must.kind === "order" && must.after === stop.id
          ? mask | (1 << stops.findIndex((s) => s.id === must.before))
          : mask,
      0,
    ),
  );

  // A lower bound on the travel left, used to cut hopeless branches early.
  const bounds = new Map<string, number>();
  const minTravelLeft = (from: string, remaining: number): number => {
    if (remaining === 0) return fastest(from, destinationId);
    const key = `${String(remaining)}|${from}`;
    const known = bounds.get(key);
    if (known !== undefined) return known;
    let best = Infinity;
    stops.forEach((stop, i) => {
      if ((remaining & (1 << i)) === 0) return;
      for (const candidate of stop.candidates) {
        const leg = fastest(from, candidate.id);
        if (leg >= best) continue;
        best = Math.min(best, leg + minTravelLeft(candidate.id, remaining & ~(1 << i)));
      }
    });
    bounds.set(key, best);
    return best;
  };

  const visits: Visit[] = [];
  const chosen = new Map<string, Candidate>();

  const walk = (
    from: string,
    now: number,
    remaining: number,
    dwellLeft: number,
    soFar: { travelMinutes: number; meters: number; tolls: Known },
  ): boolean => {
    const travelLeft = minTravelLeft(from, remaining);
    if (travelLeft === Infinity) return false;
    if (now + dwellLeft + travelLeft > deadline) return false;
    if (soFar.travelMinutes + travelLeft > maxTravel) return false;

    const travelTo = (to: string) => {
      const leg = travelTime(from, to, now);
      if (leg === undefined || (avoidTolls && leg.hasTolls === true)) return undefined;
      return {
        arriveAt: now + leg.minutes,
        travelMinutes: soFar.travelMinutes + leg.minutes,
        meters: soFar.meters + leg.meters,
        tolls: combineTolls(soFar.tolls, leg.hasTolls),
      };
    };

    if (remaining === 0) {
      const end = travelTo(destinationId);
      if (end === undefined || end.arriveAt > deadline || end.travelMinutes > maxTravel) {
        return false;
      }
      const route: Route = { ...end, visits, chosen };
      const checks = constraints.map((c) => checkConstraint(c, route, directMinutes));
      return visit({
        departAt,
        arriveAt: end.arriveAt,
        travelMinutes: end.travelMinutes,
        meters: end.meters,
        confirmed: checks.every((c) => c.strength === "prefer" || c.status === "met"),
        visits: [...visits],
        checks,
      });
    }

    for (const [i, stop] of stops.entries()) {
      const bit = 1 << i;
      if ((remaining & bit) === 0 || ((blockers[i] ?? 0) & remaining) !== 0) continue;
      for (const candidate of stop.candidates) {
        const next = travelTo(candidate.id);
        if (next === undefined) continue;
        const leaveAt = next.arriveAt + stop.dwellMinutes;
        const hours = hoursDuring(candidate, next.arriveAt, leaveAt);
        if (enforceMusts && hours === "closed") continue;

        visits.push({
          stopId: stop.id,
          candidateId: candidate.id,
          arriveAt: next.arriveAt,
          leaveAt,
          hours,
        });
        chosen.set(stop.id, candidate);
        const stopped = walk(
          candidate.id,
          leaveAt,
          remaining & ~bit,
          dwellLeft - stop.dwellMinutes,
          next,
        );
        chosen.delete(stop.id);
        visits.pop();
        if (stopped) return true;
      }
    }
    return false;
  };

  walk(originId, departAt, (1 << stops.length) - 1, totalDwell, {
    travelMinutes: 0,
    meters: 0,
    tolls: false,
  });
}
