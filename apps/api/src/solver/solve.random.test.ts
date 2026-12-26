import { describe, expect, it } from "vitest";
import { solve } from "./solve.js";
import type { Candidate, Constraint, Known, Leg, LegBand, SolverInput } from "./types.js";

/**
 * Checks the solver against a plain brute-force version written separately:
 * no pruning, no bounds, every plan simulated in full (row 38).
 */

/** Small seeded generator, so a failure can be repeated. */
function randomFrom(seed: number) {
  let state = seed;
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number): number => min + Math.floor(next() * (max - min + 1));
  const chance = (p: number): boolean => next() < p;
  const known = (): Known => (chance(0.3) ? "unknown" : chance(0.6));
  return { int, chance, known };
}

const START = 30_000_000;

function randomTrip(seed: number, stopCount: number, candidateCount: number): SolverInput {
  const { int, chance, known } = randomFrom(seed);
  const stops = Array.from({ length: stopCount }, (_, s) => ({
    id: `s${String(s)}`,
    dwellMinutes: int(1, 20),
    candidates: Array.from({ length: candidateCount }, (_, c): Candidate => {
      const from = START + int(-60, 40);
      return {
        id: `s${String(s)}c${String(c)}`,
        hours: chance(0.2) ? "unknown" : chance(0.6) ? [{ from, to: from + int(60, 300) }] : [{ from: 0, to: START * 2 }],
        attributes: { a: known(), b: known() },
      };
    }),
  }));
  const ids = ["O", "D", ...stops.flatMap((s) => s.candidates.map((c) => c.id))];
  const legs: Leg[] = ids.flatMap((from) =>
    ids
      .filter((to) => to !== from && !chance(0.05))
      .map((to) => {
        const band = (start: number | null): LegBand => ({
          from: start,
          minutes: int(1, 30),
          meters: 1000,
          hasTolls: chance(0.05) ? true : chance(0.05) ? "unknown" : false,
        });
        return { from, to, bands: chance(0.3) ? [band(null), band(START + int(5, 60))] : [band(null)] };
      }),
  );
  const strength = () => (chance(0.4) ? "must" : "prefer");
  const constraints: Constraint[] = [];
  for (const { id } of stops) {
    for (const key of ["a", "b", "open_on_arrival"]) {
      if (chance(0.25)) {
        constraints.push({ id: `${id}.${key}`, kind: "attribute", stopId: id, key, strength: strength() });
      }
    }
  }
  if (stopCount > 1 && chance(0.5)) {
    constraints.push({ id: "order", kind: "order", before: "s1", after: "s0", strength: strength() });
  }
  if (chance(0.6)) {
    constraints.push({ id: "by", kind: "arrive_by", at: START + int(20, 40 + stopCount * 25), strength: strength() });
  }
  if (chance(0.3)) {
    constraints.push({ id: "detour", kind: "max_detour", minutes: int(5, 60), strength: strength() });
  }
  if (chance(0.3)) constraints.push({ id: "tolls", kind: "avoid_tolls", strength: strength() });
  return {
    originId: "O",
    destinationId: "D",
    departAt: START,
    earliestDepartAt: START - int(0, 30),
    stops,
    legs,
    constraints,
    maxPlans: 1,
  };
}

const permutations = <T>(items: T[]): T[][] =>
  items.length === 0
    ? [[]]
    : items.flatMap((item, i) =>
        permutations(items.filter((_, j) => j !== i)).map((rest) => [item, ...rest]),
      );

interface Reference {
  key: string;
  arriveAt: number;
  confirmed: boolean;
  met: number;
  unmet: number;
  rank: string;
}

function bruteForce(input: SolverInput): { count: number; best: Reference | undefined } {
  const band = (from: string, to: string, when: number): LegBand | undefined => {
    const bands = input.legs.find((l) => l.from === from && l.to === to)?.bands ?? [];
    let current: LegBand | undefined;
    for (const b of bands) if (b.from === null || when >= b.from) current = b;
    return current;
  };
  const direct = band("O", "D", input.departAt)?.minutes;
  const choices = input.stops.reduce<Candidate[][]>(
    (all, stop) => all.flatMap((chosen) => stop.candidates.map((c) => [...chosen, c])),
    [[]],
  );
  const orders = permutations(input.stops.map((_, i) => i));
  let count = 0;
  const feasible: Reference[] = [];

  for (const order of orders) {
    for (const chosen of choices) {
      count++;
      let now = input.departAt;
      let travel = 0;
      let here = "O";
      const tolls: Known[] = [];
      const hours: Known[] = [];
      let possible = true;
      for (const i of [...order, -1]) {
        const to = i === -1 ? "D" : (chosen[i]?.id ?? "");
        const used = band(here, to, now);
        if (!used) {
          possible = false;
          break;
        }
        now += used.minutes;
        travel += used.minutes;
        tolls.push(used.hasTolls);
        here = to;
        if (i !== -1) {
          const leave = now + (input.stops[i]?.dwellMinutes ?? 0);
          const list = chosen[i]?.hours ?? [];
          const arrive = now;
          hours[i] = list === "unknown" ? "unknown" : list.some((h) => h.from <= arrive && h.to >= leave);
          now = leave;
        }
      }
      if (!possible || hours.includes(false)) continue;

      const results = input.constraints.map((c): [string, Known] => {
        const index = (id: string) => input.stops.findIndex((s) => s.id === id);
        switch (c.kind) {
          case "attribute":
            return [
              c.strength,
              (c.key === "open_on_arrival"
                ? hours[index(c.stopId)]
                : chosen[index(c.stopId)]?.attributes[c.key]) ?? "unknown",
            ];
          case "order":
            return [c.strength, order.indexOf(index(c.before)) < order.indexOf(index(c.after))];
          case "arrive_by":
            return [c.strength, now <= c.at];
          case "max_detour":
            return [c.strength, direct === undefined ? "unknown" : travel - direct <= c.minutes];
          case "avoid_tolls":
            return [c.strength, tolls.includes(true) ? false : tolls.includes("unknown") ? "unknown" : true];
        }
      });
      if (results.some(([s, v]) => s === "must" && v === false)) continue;
      const tally = (value: Known) => results.filter(([s, v]) => s === "prefer" && v === value).length;
      feasible.push({
        key: order.map((i) => chosen[i]?.id).join(">"),
        arriveAt: now,
        confirmed: !results.some(([s, v]) => s === "must" && v === "unknown"),
        met: tally(true),
        unmet: tally(false),
        rank: `${order.join("")}|${order.map((i) => chosen[i]?.id).join("|")}`,
      });
    }
  }

  let left = feasible.some((p) => p.confirmed) ? feasible.filter((p) => p.confirmed) : feasible;
  const fastest = left.reduce((min, p) => Math.min(min, p.arriveAt), Infinity);
  left = left.filter((p) => p.arriveAt - fastest <= 10);
  left.sort(
    (a, b) =>
      b.met - a.met || a.unmet - b.unmet || a.arriveAt - b.arriveAt || (a.rank < b.rank ? -1 : 1),
  );
  return { count, best: left[0] };
}

const summary = (input: SolverInput) => {
  const result = solve(input);
  const plan = result.status === "feasible" ? result.plans[0] : undefined;
  return (
    plan && {
      key: plan.visits.map((v) => v.candidateId).join(">"),
      arriveAt: plan.arriveAt,
      confirmed: plan.confirmed,
    }
  );
};
const reference = (input: SolverInput) => {
  const { best } = bruteForce(input);
  return best && { key: best.key, arriveAt: best.arriveAt, confirmed: best.confirmed };
};

describe("against brute force", () => {
  it("gives the same answer on 600 random small trips", () => {
    let feasible = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const input = randomTrip(seed, seed % 4, 1 + (seed % 3));
      const expected = reference(input);
      expect(summary(input), `seed ${String(seed)}`).toEqual(expected);
      if (expected) feasible++;
    }
    // Guard against the generator drifting to all-feasible or all-infeasible.
    expect(feasible).toBeGreaterThan(100);
    expect(feasible).toBeLessThan(500);
  });

  it("38: gives the same answer at full size", () => {
    for (const seed of [1, 2, 3]) {
      const input = randomTrip(seed, 5, 3);
      expect(bruteForce(input).count).toBe(29_160);
      expect(summary(input), `seed ${String(seed)}`).toEqual(reference(input));
    }
  });

  it("every suggested change is the smallest that works", () => {
    let checked = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const input = randomTrip(seed, 1 + (seed % 3), 1 + (seed % 2));
      const result = solve(input);
      if (result.status === "feasible") continue;
      const works = (changed: SolverInput) => bruteForce(changed).best !== undefined;

      const leaves = [];
      for (let t = input.departAt - 1; t >= input.earliestDepartAt; t--) {
        if (works({ ...input, departAt: t })) leaves.push(t);
      }
      const leave = result.changes.find((c) => c.kind === "leave_earlier");
      expect(leave?.departAt, `seed ${String(seed)}`).toBe(leaves[0]);

      const cuts = input.stops.flatMap((stop) =>
        Array.from({ length: stop.dwellMinutes - 1 }, (_, i) => i + 1).filter((cut) =>
          works({
            ...input,
            stops: input.stops.map((s) =>
              s.id === stop.id ? { ...s, dwellMinutes: s.dwellMinutes - cut } : s,
            ),
          }),
        ),
      );
      const shorten = result.changes.find((c) => c.kind === "shorten_dwell");
      const before = input.stops.find((s) => s.id === shorten?.stopId)?.dwellMinutes;
      expect(shorten && (before ?? 0) - shorten.dwellMinutes, `seed ${String(seed)}`).toBe(
        cuts.length > 0 ? Math.min(...cuts) : undefined,
      );

      const move = result.changes.find((c) => c.kind === "move_deadline");
      if (move) {
        const withDeadline = (at: number): SolverInput => ({
          ...input,
          constraints: input.constraints.map((c) => (c.kind === "arrive_by" ? { ...c, at } : c)),
        });
        expect(works(withDeadline(move.at))).toBe(true);
        expect(works(withDeadline(move.at - 1))).toBe(false);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(50);
  });
});

it("does not change its input and gives the same result twice", () => {
  const input = randomTrip(7, 3, 3);
  const copy = structuredClone(input);
  const first = solve(input);
  expect(input).toEqual(copy);
  expect(solve(input)).toEqual(first);
});
