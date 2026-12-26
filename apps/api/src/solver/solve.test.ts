import { describe, expect, it } from "vitest";
import { resolveLocalTime } from "../time/local-time.js";
import { solve } from "./solve.js";
import type {
  Candidate,
  Change,
  Constraint,
  InfeasibilityReport,
  Known,
  Leg,
  Plan,
  SolverInput,
  SolverStop,
} from "./types.js";

// Numbers refer to rows in docs/solver-cases.md. Expected values come from
// that table, which was agreed before the solver existed.

const DAY = Date.parse("2026-12-28T00:00:00Z") / 60_000;
const at = (clock: string): number => {
  const [h, m] = clock.split(":").map(Number);
  return DAY + (h ?? 0) * 60 + (m ?? 0);
};
const clock = (instant: number): string => new Date(instant * 60_000).toISOString().slice(11, 16);

const place = (id: string, more: Partial<Candidate> = {}): Candidate => ({
  id,
  hours: [{ from: DAY - 1440, to: DAY + 2880 }],
  attributes: {},
  ...more,
});
const stop = (id: string, dwellMinutes: number, candidates = [place(id)]): SolverStop => ({
  id,
  dwellMinutes,
  candidates,
});
const leg = (from: string, to: string, minutes: number, hasTolls: Known = false): Leg => ({
  from,
  to,
  bands: [{ from: null, minutes, meters: minutes * 1000, hasTolls }],
});
/** "O-G 5" is both ways, "O>G 5" is one way. */
const legs = (...specs: string[]): Leg[] =>
  specs.flatMap((spec) => {
    const [, a = "", way, b = "", minutes] = /^(\w+)([->])(\w+) (\d+)$/.exec(spec) ?? [];
    const one = leg(a, b, Number(minutes));
    return way === "-" ? [one, leg(b, a, Number(minutes))] : [one];
  });

const trip = (more: Partial<SolverInput>): SolverInput => ({
  originId: "O",
  destinationId: "D",
  departAt: at("14:00"),
  earliestDepartAt: more.departAt ?? at("14:00"),
  stops: [],
  legs: [],
  constraints: [],
  ...more,
});

const BASE_LEGS = ["O-G 5", "O-P 10", "G-P 5", "P-D 10", "G-D 20", "O-D 12"];
const base = (...constraints: Constraint[]): SolverInput =>
  trip({ stops: [stop("G", 5), stop("P", 10)], legs: legs(...BASE_LEGS), constraints });
const pharmacy = (candidates: Candidate[], ...constraints: Constraint[]): SolverInput =>
  trip({
    stops: [stop("P", 10, candidates)],
    legs: legs("O-D 12", "O-P1 5", "P1-D 10", "O-P2 8", "P2-D 12"),
    constraints,
  });
/** Each candidate's total travel, split into 10 minutes there and the rest back. */
const coffee = (options: [Candidate, number][], ...constraints: Constraint[]): SolverInput =>
  trip({
    stops: [stop("C", 15, options.map(([candidate]) => candidate))],
    legs: options.flatMap(([c, travel]) => legs(`O-${c.id} 10`, `${c.id}-D ${String(travel - 10)}`)),
    constraints,
  });
const traffic = (more: Partial<SolverInput> = {}): SolverInput =>
  trip({
    stops: [stop("G", 5)],
    legs: [
      leg("O", "G", 5),
      {
        from: "G",
        to: "D",
        bands: [
          { from: null, minutes: 10, meters: 10_000, hasTolls: false },
          { from: at("14:10"), minutes: 20, meters: 10_000, hasTolls: false },
        ],
      },
    ],
    ...more,
  });

const arriveBy = (time: string, strength: "must" | "prefer" = "must"): Constraint => ({
  id: "deadline",
  kind: "arrive_by",
  at: at(time),
  strength,
});
const order = (before: string, after: string, strength: "must" | "prefer" = "must"): Constraint => ({
  id: `${before}<${after}`,
  kind: "order",
  before,
  after,
  strength,
});
const want = (stopId: string, key: string, strength: "must" | "prefer"): Constraint => ({
  id: key,
  kind: "attribute",
  stopId,
  key,
  strength,
});
const parking = (value: Known) => ({ attributes: { accessible_parking: value } });
const quiet = (value: Known) => ({ attributes: { quiet: value } });

const plansOf = (input: SolverInput): Plan[] => {
  const result = solve(input);
  if (result.status !== "feasible") throw new Error("expected a feasible plan");
  return result.plans;
};
const winner = (input: SolverInput): Plan => {
  const plan = plansOf(input)[0];
  if (!plan) throw new Error("no plan");
  return plan;
};
const report = (input: SolverInput): InfeasibilityReport => {
  const result = solve(input);
  if (result.status !== "infeasible") throw new Error("expected an infeasible trip");
  return result;
};
/** "G P 14:35" */
const show = (plan: Plan): string =>
  [...plan.visits.map((v) => v.candidateId), clock(plan.arriveAt)].join(" ");
const statusOf = (plan: Plan, id: string) => plan.checks.find((c) => c.constraintId === id)?.status;
const showChange = (change: Change): string => {
  const arrive = clock(change.plan.arriveAt);
  switch (change.kind) {
    case "drop_stop":
      return `drop ${change.stopId}: ${arrive}`;
    case "leave_earlier":
      return `leave ${clock(change.departAt)}: ${arrive}`;
    case "move_deadline":
      return `deadline ${clock(change.at)}: ${arrive}`;
    case "shorten_dwell":
      return `${change.stopId} for ${String(change.dwellMinutes)}: ${arrive}`;
    case "raise_detour":
      return `detour ${String(change.minutes)}: ${arrive}`;
    case "relax":
      return `relax ${change.constraintId}: ${arrive}`;
  }
};
const changes = (r: InfeasibilityReport): string[] => r.changes.map(showChange);

describe("worked by hand", () => {
  it("H1: three stops and a deadline", () => {
    const h1 = (deadline: string, more: Partial<SolverInput> = {}): SolverInput =>
      trip({
        departAt: at("13:30"),
        earliestDepartAt: at("11:30"),
        stops: [stop("G", 5), stop("P", 10), stop("C", 30)],
        legs: legs("O>G 10", "G>P 15", "P>C 20", "C>D 30", "O>P 20", "G>C 25", "P>D 35"),
        constraints: [arriveBy(deadline)],
        ...more,
      });
    const r = report(h1("15:05"));
    expect(r.closest && show(r.closest)).toBe("G P C 15:30");
    expect(clock(r.earliestArrival ?? 0)).toBe("15:30");
    expect(r.minutesLate).toBe(25);
    expect(r.costliestStop).toEqual({ stopId: "C", savesMinutes: 45 });
    expect(changes(r)).toEqual([
      "drop C: 14:45",
      "leave 13:05: 15:05",
      "C for 5: 15:05",
      "deadline 15:30: 15:30",
    ]);

    // Dropping either other stop is still late, by the agreed amounts.
    const twoStops = (...ids: string[]) =>
      report(h1("15:05", { stops: h1("15:05").stops.filter((s) => ids.includes(s.id)) }));
    expect(twoStops("G", "C").minutesLate).toBe(5);
    expect(twoStops("P", "C").minutesLate).toBe(15);
  });

  it("H2: preferences against time", () => {
    const options: [Candidate, number][] = [
      [place("C1", { attributes: { quiet: false, accessible_parking: false } }), 20],
      [place("C2", { attributes: { quiet: true, accessible_parking: "unknown" } }), 23],
      [place("C3", { attributes: { quiet: true, accessible_parking: true } }), 25],
    ];
    const input = coffee(
      options,
      arriveBy("14:39"),
      want("C", "quiet", "prefer"),
      want("C", "accessible_parking", "prefer"),
    );
    expect(plansOf(input).map(show)).toEqual(["C2 14:38", "C1 14:35"]);
    expect(statusOf(winner(input), "quiet")).toBe("met");
    expect(statusOf(winner(input), "accessible_parking")).toBe("unknown");
    // An unknown preference does not make the plan unconfirmed.
    expect(winner(input).confirmed).toBe(true);
  });
});

describe("ordering", () => {
  it("1: no stops", () => {
    expect(show(winner(trip({ legs: legs("O-D 20") })))).toBe("14:20");
  });
  it("2: picks the faster order", () => {
    expect(show(winner(base()))).toBe("G P 14:35");
  });
  it("3 and 47: a must order is kept, and legs are not chained", () => {
    const plans = plansOf(base(order("P", "G")));
    expect(plans.map(show)).toEqual(["P G 14:50"]);
    expect(plans[0]?.travelMinutes).toBe(35);
  });
  it("4: a preferred order outside the window loses", () => {
    const plan = winner(base(order("P", "G", "prefer")));
    expect(show(plan)).toBe("G P 14:35");
    expect(statusOf(plan, "P<G")).toBe("unmet");
  });
  it("5: a preferred order inside the window wins", () => {
    const input = base(order("P", "G", "prefer"));
    input.legs = legs("O-G 5", "O-P 10", "G-P 5", "P-D 10", "G-D 8", "O-D 12");
    expect(show(winner(input))).toBe("P G 14:38");
  });
  it("6: contradictory orders", () => {
    expect(changes(report(base(order("G", "P"), order("P", "G"))))).toEqual([
      "drop G: 14:30",
      "relax G<P: 14:50",
      "relax P<G: 14:35",
    ]);
  });
});

describe("deadline", () => {
  it("7: exactly on time counts", () => {
    expect(show(winner(base(arriveBy("14:35"))))).toBe("G P 14:35");
  });
  it("8: five minutes late", () => {
    const r = report(base(arriveBy("14:30")));
    expect(r.minutesLate).toBe(5);
    expect(r.costliestStop).toEqual({ stopId: "G", savesMinutes: 5 });
    expect(changes(r)).toEqual(["drop G: 14:30", "P for 5: 14:30", "deadline 14:35: 14:35"]);
  });
  it("9: only moving the deadline is enough", () => {
    const r = report(base(arriveBy("14:10")));
    expect(r.minutesLate).toBe(25);
    expect(changes(r)).toEqual(["deadline 14:35: 14:35"]);
  });
  it("10: a missed preferred deadline is shown", () => {
    const plan = winner(base(arriveBy("14:30", "prefer")));
    expect(show(plan)).toBe("G P 14:35");
    expect(plan.checks[0]).toMatchObject({
      status: "unmet",
      required: at("14:30"),
      actual: at("14:35"),
    });
  });
  it("48: one minute over", () => {
    expect(report(base(arriveBy("14:34"))).minutesLate).toBe(1);
  });
});

describe("opening hours", () => {
  const hours = (from: string, to: string) => ({ hours: [{ from: at(from), to: at(to) }] });
  const closed = hours("08:00", "14:00");

  it("11: goes to the open one", () => {
    expect(show(winner(pharmacy([place("P1", closed), place("P2")])))).toBe("P2 14:30");
  });
  it("12: the only one is closed", () => {
    const r = report(pharmacy([place("P1", closed)]));
    expect(r.problems).toEqual([{ kind: "closed", stopId: "P", candidateId: "P1" }]);
    expect(r.minutesLate).toBeNull();
    expect(changes(r)).toEqual(["drop P: 14:12"]);
  });
  it("12: 'open on arrival' at a closed place is one problem, not two", () => {
    const r = report(pharmacy([place("P1", closed)], want("P", "open_on_arrival", "must")));
    expect(r.problems).toHaveLength(1);
  });
  it("13: does not wait for opening", () => {
    expect(changes(report(pharmacy([place("P1", hours("14:06", "20:00"))])))).toEqual([
      "drop P: 14:12",
    ]);
  });
  it("14: opening exactly on arrival is fine", () => {
    expect(show(winner(pharmacy([place("P1", hours("14:05", "20:00"))])))).toBe("P1 14:25");
  });
  it("15: closes during the stop", () => {
    expect(changes(report(pharmacy([place("P1", hours("08:00", "14:10"))])))).toEqual([
      "drop P: 14:12",
      "P for 5: 14:20",
    ]);
  });
  it("16: closing exactly at the end of the stop is fine", () => {
    expect(show(winner(pharmacy([place("P1", hours("08:00", "14:15"))])))).toBe("P1 14:25");
  });
  it("17: unknown hours are labelled", () => {
    const plan = winner(pharmacy([place("P1", { hours: "unknown" })]));
    expect(plan.visits[0]?.hours).toBe("unknown");
    expect(plan.confirmed).toBe(true);
  });
  it("18: unknown hours with a must are unconfirmed", () => {
    const plan = winner(
      pharmacy([place("P1", { hours: "unknown" })], want("P", "open_on_arrival", "must")),
    );
    expect(show(plan)).toBe("P1 14:25");
    expect(plan.confirmed).toBe(false);
  });
  it("19: hours can cross midnight", () => {
    const input = pharmacy([
      place("P1", { hours: [{ from: at("00:00") - 120, to: at("02:00") }] }),
    ]);
    input.departAt = input.earliestDepartAt = at("00:20");
    expect(show(winner(input))).toBe("P1 00:45");
  });
});

describe("place attributes", () => {
  const must = want("P", "accessible_parking", "must");
  const prefer = want("C", "quiet", "prefer");

  it("20: a must rules out false", () => {
    const plans = plansOf(pharmacy([place("P1", parking(false)), place("P2", parking(true))], must));
    expect(plans.map(show)).toEqual(["P2 14:30"]);
  });
  it("21: confirmed beats a faster unknown", () => {
    const plans = plansOf(
      pharmacy([place("P1", parking("unknown")), place("P2", parking(true))], must),
    );
    expect(plans.map(show)).toEqual(["P2 14:30"]);
  });
  it.each([
    ["unknown", place("P1", parking("unknown"))],
    ["not listed", place("P1")],
  ])("22: an attribute that is %s is unconfirmed", (_name, candidate) => {
    const plan = winner(pharmacy([candidate], must));
    expect(show(plan)).toBe("P1 14:25");
    expect(plan.confirmed).toBe(false);
  });
  it("22: an inherited property name is still unknown", () => {
    const plan = winner(pharmacy([place("P1")], want("P", "constructor", "must")));
    expect(plan.confirmed).toBe(false);
  });
  it("23 and 54: nothing qualifies", () => {
    const r = report(pharmacy([place("P1", parking(false))], must));
    expect(r.problems).toMatchObject([{ check: { constraintId: "accessible_parking" } }]);
    expect(changes(r)).toEqual(["drop P: 14:12", "relax accessible_parking: 14:25"]);
  });
  it.each([
    [24, 24, "C2 14:39"],
    [25, 30, "C2 14:45"],
    [26, 31, "C1 14:35"],
  ])("%i: quiet at %i minutes against unknown at 20", (_row, travel, expected) => {
    const plan = winner(
      coffee([[place("C1", quiet("unknown")), 20], [place("C2", quiet(true)), travel]], prefer),
    );
    expect(show(plan)).toBe(expected);
    if (expected.startsWith("C1")) expect(statusOf(plan, "quiet")).toBe("unknown");
  });
  it("27: unknown beats false", () => {
    const plan = winner(
      coffee([[place("C1", quiet("unknown")), 21], [place("C2", quiet(false)), 20]], prefer),
    );
    expect(show(plan)).toBe("C1 14:36");
  });
  it("52: the window is measured after dropping unconfirmed plans", () => {
    const plans = plansOf(
      coffee(
        [[place("C1", parking("unknown")), 20], [place("C2", parking(true)), 35]],
        want("C", "accessible_parking", "must"),
      ),
    );
    expect(plans.map(show)).toEqual(["C2 14:50"]);
  });
  it("53: only an unknown is left", () => {
    const plan = winner(
      coffee(
        [[place("C1", parking(false)), 20], [place("C2", parking("unknown")), 23]],
        want("C", "accessible_parking", "must"),
      ),
    );
    expect(show(plan)).toBe("C2 14:38");
    expect(plan.confirmed).toBe(false);
  });
});

describe("ties", () => {
  it("28: earlier arrival", () => {
    expect(show(winner(coffee([[place("C1"), 21], [place("C2"), 20]])))).toBe("C2 14:35");
  });
  it("29: requested order", () => {
    const input = trip({
      stops: [stop("P", 5), stop("G", 5)],
      legs: legs("O-G 5", "O-P 5", "G-P 5", "G-D 5", "P-D 5"),
    });
    expect(plansOf(input).map(show)).toEqual(["P G 14:25", "G P 14:25"]);
  });
  it("30 and 31: stable ID, whatever order the candidates arrive in", () => {
    const options: [Candidate, number][] = [[place("C1"), 20], [place("C2"), 20]];
    expect(plansOf(coffee(options)).map(show)).toEqual(["C1 14:35", "C2 14:35"]);
    expect(plansOf(coffee(options.toReversed())).map(show)).toEqual(["C1 14:35", "C2 14:35"]);
  });
});

describe("detour, tolls and missing legs", () => {
  const detour: Constraint = { id: "detour", kind: "max_detour", minutes: 10, strength: "must" };
  const noTolls: Constraint = { id: "tolls", kind: "avoid_tolls", strength: "must" };
  const withDirect = (travel: number): SolverInput => {
    const input = coffee([[place("C1"), travel]], detour);
    return { ...input, legs: [...input.legs, leg("O", "D", 20)] };
  };

  it("32: a detour at the limit, not counting dwell", () => {
    expect(show(winner(withDirect(30)))).toBe("C1 14:45");
  });
  it("33: a detour one minute over", () => {
    const r = report(withDirect(31));
    expect(r.problems).toMatchObject([{ check: { required: 10, actual: 11 } }]);
    expect(changes(r)).toEqual(["drop C: 14:20", "detour 11: 14:46"]);
  });
  it("an unknown direct route leaves the detour unconfirmed", () => {
    expect(winner(coffee([[place("C1"), 30]], detour)).confirmed).toBe(false);
  });
  it("34: avoids a tolled route", () => {
    const input = coffee([[place("C1"), 20], [place("C2"), 30]], noTolls);
    input.legs = input.legs.map((l) => (l.to === "C1" ? leg(l.from, l.to, 10, true) : l));
    expect(plansOf(input).map(show)).toEqual(["C2 14:45"]);
  });
  it("35: unknown tolls are unconfirmed", () => {
    const input = coffee([[place("C1"), 20]], noTolls);
    input.legs = input.legs.map((l) => (l.to === "C1" ? leg(l.from, l.to, 10, "unknown") : l));
    expect(winner(input).confirmed).toBe(false);
  });
  it("36: a missing leg is never treated as 0 minutes", () => {
    const input = coffee([[place("C1"), 20], [place("C2"), 30]]);
    input.legs = input.legs.filter((l) => !(l.from === "C1" && l.to === "D"));
    expect(plansOf(input).map(show)).toEqual(["C2 14:45"]);
  });
  it("reports no route, and a stop with no candidates", () => {
    expect(report(trip({}))).toMatchObject({
      problems: [{ kind: "no_route" }],
      closest: null,
      earliestArrival: null,
      changes: [],
    });
    const r = report(trip({ stops: [stop("P", 10, [])], legs: legs("O-D 12") }));
    expect(r.problems).toEqual([{ kind: "no_candidates", stopId: "P" }]);
    expect(changes(r)).toEqual(["drop P: 14:12"]);
  });
});

describe("travel time by departure", () => {
  it("49: uses the time you leave each place", () => {
    const plan = winner(traffic());
    expect(show(plan)).toBe("G 14:30");
    expect(plan.travelMinutes).toBe(25);
  });
  it("50: leaving earlier is re-solved, not subtracted", () => {
    const r = report(
      traffic({ constraints: [arriveBy("14:20")], earliestDepartAt: at("12:00") }),
    );
    expect(r.minutesLate).toBe(10);
    expect(changes(r)).toContain("leave 13:59: 14:19");
  });
  it("51: not offered when the user is leaving now", () => {
    const r = report(traffic({ constraints: [arriveBy("14:20")] }));
    expect(r.changes.some((c) => c.kind === "leave_earlier")).toBe(false);
  });
  it("never suggests leaving more than 2 hours earlier", () => {
    const input = base(arriveBy("12:34"));
    input.earliestDepartAt = at("08:00");
    expect(changes(report(input))).toEqual(["deadline 14:35: 14:35"]);
    input.constraints = [arriveBy("12:35")];
    expect(changes(report(input))).toContain("leave 12:00: 12:35");
  });
});

describe("more than one problem", () => {
  it("37: no single change is enough", () => {
    const shut = (id: string) => place(id, { hours: [] });
    const r = report({ ...base(), stops: [stop("G", 5, [shut("G")]), stop("P", 10, [shut("P")])] });
    expect(r.closest && show(r.closest)).toBe("G P 14:35");
    expect(r.problems).toHaveLength(2);
    expect(r.changes).toEqual([]);
  });

  it("39: rejects input over the limits", () => {
    const six = ["a", "b", "c", "d", "e", "f"].map((id) => stop(id, 5));
    expect(() => solve(trip({ stops: six }))).toThrow(RangeError);
    const four = ["a", "b", "c", "d"].map((id) => place(id));
    expect(() => solve(trip({ stops: [stop("s", 5, four)] }))).toThrow(RangeError);
  });

  it.each<[string, Partial<SolverInput>]>([
    ["fractional minutes", { stops: [stop("G", 1.5)] }],
    ["an unknown stop", { constraints: [order("G", "X")] }],
    ["two deadlines", { constraints: [arriveBy("14:00"), { ...arriveBy("15:00"), id: "b" }] }],
    ["a duplicate leg", { legs: [leg("O", "D", 1), leg("O", "D", 2)] }],
    ["an earliest departure after the departure", { earliestDepartAt: at("15:00") }],
  ])("rejects %s", (_name, more) => {
    expect(() => solve(trip(more))).toThrow(RangeError);
  });
});

it("46: St. John's local time end to end", () => {
  const deadline = resolveLocalTime({
    localTime: "14:35",
    date: "2026-12-28",
    timeZone: "America/St_Johns",
    now: at("17:30"),
  });
  if (!deadline.ok) throw new Error("expected a valid time");
  const input = base({ id: "deadline", kind: "arrive_by", at: deadline.at, strength: "must" });
  input.departAt = input.earliestDepartAt = at("17:30");
  expect(show(winner(input))).toBe("G P 18:05");
});
