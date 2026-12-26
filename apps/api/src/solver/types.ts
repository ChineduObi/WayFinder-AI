/**
 * Solver input and output (SPEC §5).
 *
 * Instants are whole minutes since the Unix epoch and durations are whole
 * minutes, so results never depend on rounding.
 */

export const MAX_SOLVER_STOPS = 5;
export const MAX_CANDIDATES_PER_STOP = 3;
export const DEFAULT_WINDOW_MINUTES = 10;
export const DEFAULT_MAX_PLANS = 3;
export const MAX_EARLIER_MINUTES = 120;

export type Known = boolean | "unknown";
export type Strength = "must" | "prefer";

export interface OpenInterval {
  from: number;
  to: number;
}

export interface Candidate {
  id: string;
  /** Hours as instants, so they can cross midnight. An empty list means closed. */
  hours: OpenInterval[] | "unknown";
  /** A key that isn't listed is unknown, never false. */
  attributes: Record<string, Known>;
}

export interface SolverStop {
  id: string;
  dwellMinutes: number;
  candidates: Candidate[];
}

/** One leg's figures for departures from `from` until the next band starts. */
export interface LegBand {
  /** null on the first band only: it covers every earlier departure. */
  from: number | null;
  minutes: number;
  meters: number;
  hasTolls: Known;
}

export interface Leg {
  from: string;
  to: string;
  bands: LegBand[];
}

/** Hours decide this key, not the candidate's own attributes. */
export const OPEN_ON_ARRIVAL = "open_on_arrival";

export type Constraint = { id: string; strength: Strength } & (
  | { kind: "attribute"; stopId: string; key: string }
  | { kind: "order"; before: string; after: string }
  | { kind: "arrive_by"; at: number }
  | { kind: "max_detour"; minutes: number }
  | { kind: "avoid_tolls" }
);

export interface SolverInput {
  originId: string;
  destinationId: string;
  departAt: number;
  /** Equal to `departAt` when the user is leaving now. */
  earliestDepartAt: number;
  /** In the order the user asked for them. */
  stops: SolverStop[];
  legs: Leg[];
  constraints: Constraint[];
  windowMinutes?: number;
  maxPlans?: number;
}

export interface Check {
  constraintId: string;
  kind: Constraint["kind"];
  strength: Strength;
  status: "met" | "unmet" | "unknown";
  /** Deadline instant or detour minutes. null when there is no number to show. */
  required: number | null;
  actual: number | null;
}

export interface Visit {
  stopId: string;
  candidateId: string;
  arriveAt: number;
  leaveAt: number;
  hours: "open" | "closed" | "unknown";
}

export interface Plan {
  departAt: number;
  arriveAt: number;
  travelMinutes: number;
  meters: number;
  /** False when a must is unknown: show "unconfirmed, check before you go". */
  confirmed: boolean;
  visits: Visit[];
  checks: Check[];
}

export type Problem =
  | { kind: "constraint"; check: Check }
  | { kind: "closed"; stopId: string; candidateId: string }
  | { kind: "no_candidates"; stopId: string }
  | { kind: "no_route" };

/** One change that makes the trip work, with the re-solved plan. */
export type Change = { plan: Plan } & (
  | { kind: "drop_stop"; stopId: string }
  | { kind: "leave_earlier"; departAt: number }
  | { kind: "move_deadline"; constraintId: string; at: number }
  | { kind: "shorten_dwell"; stopId: string; dwellMinutes: number }
  | { kind: "raise_detour"; constraintId: string; minutes: number }
  | { kind: "relax"; constraintId: string }
);

export interface InfeasibilityReport {
  status: "infeasible";
  /** What the closest plan breaks. */
  problems: Problem[];
  /** Fewest musts broken, then earliest arrival. null if no route is complete. */
  closest: Plan | null;
  /** Meeting every other must if possible, otherwise the closest plan's arrival. */
  earliestArrival: number | null;
  /** null when there is no must deadline. */
  minutesLate: number | null;
  /** The stop whose removal saves the most time. Only when the plan is late. */
  costliestStop: { stopId: string; savesMinutes: number } | null;
  /** Empty when no single change is enough. */
  changes: Change[];
}

export type SolverResult = { status: "feasible"; plans: Plan[] } | InfeasibilityReport;
