import { search } from "./search.js";
import {
  DEFAULT_MAX_PLANS,
  DEFAULT_WINDOW_MINUTES,
  MAX_CANDIDATES_PER_STOP,
  MAX_EARLIER_MINUTES,
  MAX_SOLVER_STOPS,
  OPEN_ON_ARRIVAL,
  type Change,
  type Constraint,
  type InfeasibilityReport,
  type Plan,
  type Problem,
  type SolverInput,
  type SolverResult,
} from "./types.js";

/**
 * Chooses places and an order for a trip (SPEC §5). Pure: no I/O, no model and
 * no clock. The same input always gives the same result.
 */
export function solve(input: SolverInput): SolverResult {
  assertValid(input);
  const plans = rankedPlans(input);
  return plans.length > 0 ? { status: "feasible", plans } : explain(input);
}

function assertValid(input: SolverInput): void {
  const fail = (message: string): never => {
    throw new RangeError(`Invalid solver input: ${message}`);
  };
  const assertMinutes = (name: string, value: number, min: number): void => {
    if (!Number.isSafeInteger(value) || value < min) {
      fail(`${name} must be a whole number of at least ${String(min)}`);
    }
  };
  const assertUnique = (name: string, ids: string[]): void => {
    if (new Set(ids).size !== ids.length) fail(`duplicate ${name}`);
  };

  if (input.stops.length > MAX_SOLVER_STOPS) fail("too many stops");
  assertMinutes("departAt", input.departAt, 0);
  assertMinutes("earliestDepartAt", input.earliestDepartAt, 0);
  if (input.earliestDepartAt > input.departAt) fail("earliestDepartAt is after departAt");
  assertMinutes("windowMinutes", input.windowMinutes ?? DEFAULT_WINDOW_MINUTES, 0);
  assertMinutes("maxPlans", input.maxPlans ?? DEFAULT_MAX_PLANS, 1);

  const stopIds = input.stops.map((stop) => stop.id);
  assertUnique("stop", stopIds);
  for (const stop of input.stops) {
    if (stop.candidates.length > MAX_CANDIDATES_PER_STOP) fail("too many candidates");
    assertMinutes("dwellMinutes", stop.dwellMinutes, 0);
    assertUnique(
      "candidate",
      stop.candidates.map((candidate) => candidate.id),
    );
  }

  assertUnique(
    "leg",
    input.legs.map((leg) => JSON.stringify([leg.from, leg.to])),
  );
  for (const leg of input.legs) {
    let previous = -Infinity;
    leg.bands.forEach((band, i) => {
      assertMinutes("leg minutes", band.minutes, 0);
      if ((band.from === null) !== (i === 0)) fail("only the first band starts at null");
      if (band.from !== null && band.from <= previous) fail("bands must be in time order");
      previous = band.from ?? previous;
    });
  }

  assertUnique(
    "constraint",
    input.constraints.map((constraint) => constraint.id),
  );
  for (const kind of ["arrive_by", "max_detour", "avoid_tolls"] as const) {
    if (input.constraints.filter((c) => c.kind === kind).length > 1) fail(`more than one ${kind}`);
  }
  for (const c of input.constraints) {
    const mentioned =
      c.kind === "attribute" ? [c.stopId] : c.kind === "order" ? [c.before, c.after] : [];
    if (mentioned.some((id) => !stopIds.includes(id))) fail("constraint names an unknown stop");
    if (c.kind === "order" && c.before === c.after) fail("a stop is ordered against itself");
    if (c.kind === "arrive_by") assertMinutes("arrive_by", c.at, 0);
    if (c.kind === "max_detour") assertMinutes("max_detour", c.minutes, 0);
  }
}

// ---------------------------------------------------------------- choosing

const countPreferences = (plan: Plan, status: "met" | "unmet"): number =>
  plan.checks.filter((c) => c.strength === "prefer" && c.status === status).length;

/** Requested stop order, then place ID. Never the order the provider returned. */
function compareIdentity(a: Plan, b: Plan, requested: string[]): number {
  for (const [i, visit] of a.visits.entries()) {
    const other = b.visits[i];
    const difference =
      requested.indexOf(visit.stopId) - requested.indexOf(other?.stopId ?? visit.stopId);
    if (difference !== 0) return difference;
  }
  for (const [i, visit] of a.visits.entries()) {
    const other = b.visits[i]?.candidateId ?? visit.candidateId;
    if (visit.candidateId !== other) return visit.candidateId < other ? -1 : 1;
  }
  return 0;
}

function rankedPlans(input: SolverInput): Plan[] {
  let plans: Plan[] = [];
  search(input, true, (plan) => {
    plans.push(plan);
    return false;
  });
  if (plans.some((plan) => plan.confirmed)) plans = plans.filter((plan) => plan.confirmed);

  const fastest = plans.reduce((min, plan) => Math.min(min, plan.arriveAt), Infinity);
  const latest = fastest + (input.windowMinutes ?? DEFAULT_WINDOW_MINUTES);
  const requested = input.stops.map((stop) => stop.id);
  return plans
    .filter((plan) => plan.arriveAt <= latest)
    .map((plan) => ({
      plan,
      met: countPreferences(plan, "met"),
      unmet: countPreferences(plan, "unmet"),
    }))
    .sort(
      (a, b) =>
        b.met - a.met ||
        a.unmet - b.unmet ||
        a.plan.arriveAt - b.plan.arriveAt ||
        compareIdentity(a.plan, b.plan, requested),
    )
    .slice(0, input.maxPlans ?? DEFAULT_MAX_PLANS)
    .map(({ plan }) => plan);
}

// -------------------------------------------------------------- explaining

const withoutConstraint = (input: SolverInput, id: string): SolverInput => ({
  ...input,
  constraints: input.constraints.filter((c) => c.id !== id),
});

const withConstraint = (input: SolverInput, changed: Constraint): SolverInput => ({
  ...input,
  constraints: input.constraints.map((c) => (c.id === changed.id ? changed : c)),
});

const withoutStop = (input: SolverInput, stopId: string): SolverInput => ({
  ...input,
  stops: input.stops.filter((stop) => stop.id !== stopId),
  constraints: input.constraints.filter(
    (c) =>
      !(c.kind === "attribute" && c.stopId === stopId) &&
      !(c.kind === "order" && (c.before === stopId || c.after === stopId)),
  ),
});

const withDwell = (input: SolverInput, stopId: string, dwellMinutes: number): SolverInput => ({
  ...input,
  stops: input.stops.map((stop) => (stop.id === stopId ? { ...stop, dwellMinutes } : stop)),
});

function isFeasible(input: SolverInput): boolean {
  let found = false;
  search(input, true, () => (found = true));
  return found;
}

/** The smallest value of `measure` over feasible plans, or null if there are none. */
function smallest(input: SolverInput, measure: (plan: Plan) => number): number | null {
  let best: number | null = null;
  search(input, true, (plan) => {
    const value = measure(plan);
    if (best === null || value < best) best = value;
    return false;
  });
  return best;
}

const arrival = (plan: Plan): number => plan.arriveAt;

function problemsOf(plan: Plan, constraints: Constraint[]): Problem[] {
  const closed = plan.visits.filter((visit) => visit.hours === "closed");
  // "Open on arrival" at a closed place is the same problem, so list it once.
  const isRepeat = (id: string): boolean =>
    constraints.some((c) => c.id === id && c.kind === "attribute" && c.key === OPEN_ON_ARRIVAL);
  return [
    ...closed.map(({ stopId, candidateId }) => ({ kind: "closed" as const, stopId, candidateId })),
    ...plan.checks
      .filter((c) => c.strength === "must" && c.status === "unmet" && !isRepeat(c.constraintId))
      .map((check) => ({ kind: "constraint" as const, check })),
  ];
}

function closestPlan(input: SolverInput): Plan | null {
  const requested = input.stops.map((stop) => stop.id);
  let best: { plan: Plan; broken: number } | null = null;
  search(input, false, (plan) => {
    const broken = problemsOf(plan, input.constraints).length;
    const difference =
      best === null
        ? -1
        : broken - best.broken ||
          plan.arriveAt - best.plan.arriveAt ||
          compareIdentity(plan, best.plan, requested);
    if (difference < 0) best = { plan, broken };
    return false;
  });
  return (best as { plan: Plan } | null)?.plan ?? null;
}

function explain(input: SolverInput): InfeasibilityReport {
  const closest = closestPlan(input);
  const deadline = input.constraints.find((c) => c.kind === "arrive_by" && c.strength === "must");
  const deadlineAt = deadline?.kind === "arrive_by" ? deadline.at : null;
  const noDeadline = deadline ? withoutConstraint(input, deadline.id) : input;

  const earliestArrival = smallest(noDeadline, arrival) ?? closest?.arriveAt ?? null;
  const minutesLate =
    deadlineAt === null || earliestArrival === null
      ? null
      : Math.max(0, earliestArrival - deadlineAt);

  const empty = input.stops.filter((stop) => stop.candidates.length === 0);
  const problems: Problem[] = closest
    ? problemsOf(closest, input.constraints)
    : empty.length > 0
      ? empty.map((stop) => ({ kind: "no_candidates", stopId: stop.id }))
      : [{ kind: "no_route" }];

  return {
    status: "infeasible",
    problems,
    closest,
    earliestArrival,
    minutesLate,
    costliestStop:
      minutesLate !== null && minutesLate > 0 && earliestArrival !== null
        ? costliestStop(noDeadline, earliestArrival)
        : null,
    changes: findChanges(input),
  };
}

function costliestStop(
  noDeadline: SolverInput,
  earliestArrival: number,
): InfeasibilityReport["costliestStop"] {
  let costliest: InfeasibilityReport["costliestStop"] = null;
  for (const { id } of noDeadline.stops) {
    const without = smallest(withoutStop(noDeadline, id), arrival);
    if (without === null) continue;
    const savesMinutes = earliestArrival - without;
    if (savesMinutes > (costliest?.savesMinutes ?? 0)) costliest = { stopId: id, savesMinutes };
  }
  return costliest;
}

/** The smallest working change of each type. Every one is re-solved in full. */
function findChanges(input: SolverInput): Change[] {
  const best = (changed: SolverInput): Plan | undefined => rankedPlans(changed)[0];
  const changes: Change[] = [];

  let drop: Change | undefined;
  for (const { id } of input.stops) {
    const plan = best(withoutStop(input, id));
    if (plan && (!drop || plan.arriveAt < drop.plan.arriveAt)) {
      drop = { kind: "drop_stop", stopId: id, plan };
    }
  }
  if (drop) changes.push(drop);

  const earliest = Math.max(input.earliestDepartAt, input.departAt - MAX_EARLIER_MINUTES);
  for (let departAt = input.departAt - 1; departAt >= earliest; departAt--) {
    const changed = { ...input, departAt };
    const plan = isFeasible(changed) ? best(changed) : undefined;
    if (plan) {
      changes.push({ kind: "leave_earlier", departAt, plan });
      break;
    }
  }

  const shorten = shortenOneStop(input);
  if (shorten) changes.push(shorten);

  for (const must of input.constraints.filter((c) => c.strength === "must")) {
    const relaxed = withoutConstraint(input, must.id);
    if (must.kind === "arrive_by") {
      const at = smallest(relaxed, arrival);
      const plan = at === null ? undefined : best(withConstraint(input, { ...must, at }));
      if (at !== null && plan) {
        changes.push({ kind: "move_deadline", constraintId: must.id, at, plan });
      }
    } else if (must.kind === "max_detour") {
      const loose = withConstraint(input, { ...must, minutes: Number.MAX_SAFE_INTEGER });
      const minutes = smallest(
        loose,
        (plan) => plan.checks.find((c) => c.constraintId === must.id)?.actual ?? 0,
      );
      const plan =
        minutes === null ? undefined : best(withConstraint(input, { ...must, minutes }));
      if (minutes !== null && plan) {
        changes.push({ kind: "raise_detour", constraintId: must.id, minutes, plan });
      }
    } else {
      const plan = best(relaxed);
      if (plan) changes.push({ kind: "relax", constraintId: must.id, plan });
    }
  }
  return changes;
}

/** Cuts one stop by as few minutes as possible, always leaving at least one. */
function shortenOneStop(input: SolverInput): Change | undefined {
  const longest = Math.max(0, ...input.stops.map((stop) => stop.dwellMinutes));
  for (let cut = 1; cut < longest; cut++) {
    let found: Change | undefined;
    for (const { id, dwellMinutes } of input.stops) {
      if (dwellMinutes - cut < 1) continue;
      const changed = withDwell(input, id, dwellMinutes - cut);
      const plan = isFeasible(changed) ? rankedPlans(changed)[0] : undefined;
      if (plan && (!found || plan.arriveAt < found.plan.arriveAt)) {
        found = { kind: "shorten_dwell", stopId: id, dwellMinutes: dwellMinutes - cut, plan };
      }
    }
    if (found) return found;
  }
  return undefined;
}
