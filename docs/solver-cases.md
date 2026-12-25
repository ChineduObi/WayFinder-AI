# Solver test cases

Written before the solver, for review. Each row becomes at least one test. Rules come from SPEC sections 0 and 5.

## How to read this

- Unless a row says otherwise: leave at 14:00, places are open all day, there are no tolls and no other constraints.
- `O` is the origin, `D` the destination. `O-G 5` means 5 minutes of travel. Legs work both ways unless marked `→`. A leg that isn't listed is missing.
- **Travel** excludes time spent at stops (dwell). **Arrive** includes it.

**Base trip**, used by many rows: gas `G` (dwell 5), then pharmacy `P` (dwell 10).
Legs: O-G 5, O-P 10, G-P 5, P-D 10, G-D 20, O-D 12.
- Order G, P: travel 5+5+10 = 20, arrive 14:35.
- Order P, G: travel 10+5+20 = 35, arrive 14:50.

**Pharmacy trip**: one pharmacy stop, dwell 10, direct O-D 12.
- P1: O-P1 5, P1-D 10. Travel 15, reach P1 at 14:05, arrive 14:25.
- P2: O-P2 8, P2-D 12. Travel 20, reach P2 at 14:08, arrive 14:30.

**Coffee trip**: one coffee stop, dwell 15, candidates C1, C2, C3. Rows give total travel for each.

## Work these out by hand

This is the phase gate. Fill in the blanks before the solver exists; your answers become the tests.

**H1. Three stops and a deadline.** Leave 13:30, must arrive by 15:05.
Dwell: gas 5, pharmacy 10, coffee 30.
Only these legs exist: O→G 10, G→P 15, P→C 20, C→D 30, O→P 20, G→C 25, P→D 35.

| Question | Your answer |
|---|---|
| Earliest arrival with all three stops | |
| Minutes late | |
| Which single changes fix it, and the arrival for each | |
| Which stop costs the most time, and how much | |

**H2. Preferences against time.** Coffee trip, must arrive by 14:39. Prefer quiet, prefer accessible parking.

| Candidate | Travel | Quiet | Accessible parking |
|---|---|---|---|
| C1 | 20 | false | false |
| C2 | 23 | true | unknown |
| C3 | 25 | true | true |

| Question | Your answer |
|---|---|
| Which candidates are feasible | |
| Which one wins, and its arrival | |
| What is shown as unknown or unmet for the winner | |

## Ordering

| # | Situation | Expected |
|---|---|---|
| 1 | No stops, O-D 20 | Feasible, arrive 14:20 |
| 2 | Base trip, no order given | G, P wins, arrive 14:35 |
| 3 | Base trip, must visit P before G | P, G, arrive 14:50. G, P is not offered |
| 4 | Base trip, prefer P before G | G, P wins: the other order is 15 minutes slower, outside the window. Order preference shown as unmet |
| 5 | As 4, but G-D is 8, so P, G travels 23 | P, G wins, arrive 14:38: 3 minutes slower but meets the preference |
| 6 | Base trip, must G before P and must P before G | Infeasible. Four single changes fix it: drop "P before G" (14:35), drop "G before P" (14:50), remove G (14:30), remove P (14:30) |

## Deadline

| # | Situation | Expected |
|---|---|---|
| 7 | Base trip, must arrive by 14:35 | Feasible: exactly on time counts |
| 8 | Base trip, must arrive by 14:30 | Infeasible, earliest 14:35, 5 late. Fixes: deadline to 14:35, remove G (14:30), remove P (14:30). Both removals save 5 minutes, so the costliest stop is the first requested, G |
| 9 | Base trip, must arrive by 14:10 | Infeasible, earliest 14:35, 25 late. Only moving the deadline fixes it; removing either stop still gives 14:30 |
| 10 | Base trip, prefer to arrive by 14:30 | Feasible, G, P at 14:35. Deadline preference shown as missed by 5 minutes |

## Opening hours

| # | Situation | Expected |
|---|---|---|
| 11 | Pharmacy trip, P1 closed at 14:00, P2 open | P2, arrive 14:30 |
| 12 | Pharmacy trip, only P1, closed at 14:00 | Infeasible: closed. Fix: remove the pharmacy, arrive 14:12 |
| 13 | Only P1, opens 14:06, reached 14:05 | Infeasible: no waiting. Fix as in 12 |
| 14 | Only P1, opens 14:05, reached 14:05 | Feasible, arrive 14:25 |
| 15 | Only P1, closes 14:10, but the 10-minute stop ends 14:15 | Infeasible: closes during the stop |
| 16 | Only P1, closes 14:15, stop ends 14:15 | Feasible |
| 17 | Only P1, hours unknown, not asked about | Feasible, hours labelled unknown |
| 18 | Only P1, hours unknown, must be open on arrival | No feasible plan. P1 offered as unverified, needs acceptance |
| 19 | Leave 00:20, P1 open 22:00 to 02:00, reached 00:25 | Feasible: hours can cross midnight |

## Place attributes

| # | Situation | Expected |
|---|---|---|
| 20 | Must have accessible parking. P1 false, P2 true | P2, arrive 14:30. P1 is excluded |
| 21 | Same must. P1 unknown, P2 true | P2 is the plan. P1 listed separately as unverified, below P2 although it is faster |
| 22 | Same must. Only P1, unknown | No feasible plan, and not "infeasible": P1 needs acceptance |
| 23 | Same must. Only P1, false | Infeasible. Fixes: drop the parking requirement (14:25), remove the pharmacy (14:12) |
| 24 | Coffee, prefer quiet. C1 travel 20, unknown. C2 travel 24, true | C2, arrive 14:39 |
| 25 | As 24, C2 travel 25 | C2: exactly 5 minutes is inside the window |
| 26 | As 24, C2 travel 26 | C1, arrive 14:35. Quiet labelled unknown |
| 27 | Prefer quiet. C1 travel 21, unknown. C2 travel 20, false | C2: unknown earns no credit, so the faster one wins |

## Ties

| # | Situation | Expected |
|---|---|---|
| 28 | C1 and C2 both travel 20, C1 9 km, C2 8 km | C2: shorter distance |
| 29 | Two stops, both orders equal in time and distance | The order the user requested |
| 30 | C1 and C2 equal in everything | C1: stable ID order |
| 31 | Row 30 with the candidates passed in reverse | Still C1 |

## Detour, tolls and missing routes

| # | Situation | Expected |
|---|---|---|
| 32 | Direct 20, must detour at most 10, plan travels 30 | Feasible, whatever the dwell time |
| 33 | As 32, plan travels 31 | Infeasible: detour 11. Fixes: allow 11, or remove the stop |
| 34 | Must avoid tolls. C1 travel 20 with a toll, C2 travel 30 without | C2 |
| 35 | Must avoid tolls. Only C1, tolls unknown | Needs acceptance: tolls unverified |
| 36 | The leg from C1 to D is missing, C2 is complete | C2. The missing leg is never treated as 0 minutes |

## More than one problem

| # | Situation | Expected |
|---|---|---|
| 37 | Base trip, G and P both closed | Infeasible, no single change fixes it. Closest plan is G, P at 14:35, breaking two musts |
| 38 | Five stops with 3 candidates each | All 29,160 plans considered |
| 39 | Six stops, or 4 candidates for one stop | Input rejected |

## St. John's time (America/St_Johns)

Tested on the conversion helper, outside the solver. Winter is UTC-3:30, summer is UTC-2:30.

| # | Situation | Expected |
|---|---|---|
| 40 | 16:30 on 2026-12-28 | 20:00 UTC |
| 41 | 16:30 on 2026-07-15 | 19:00 UTC |
| 42 | 02:30 on 2027-03-14, skipped when clocks go forward | Rejected as a time that doesn't exist |
| 43 | 01:30 on 2026-11-01, happens twice when clocks go back | The earlier one, 04:00 UTC: safer for a deadline |
| 44 | "By 16:30", no date, now 15:00 local | Today |
| 45 | "By 16:30", no date, now 17:00 local | Tomorrow, with the date shown to the user |
| 46 | Base trip leaving 17:30 UTC on 2026-12-28 (14:00 local), must arrive by 14:35 local | Feasible, exactly on time at 18:05 UTC |

## Rules added here, not yet in the spec

Rows that depend on each are in brackets.

1. A place must stay open for the whole stop, not only on arrival (15, 16).
2. When nothing works, the "closest plan" is the one breaking the fewest musts, then the earliest arrival (37).
3. A clock time that happens twice means the earlier one (43).
4. A deadline with no date means the next time that clock time comes round (45).
