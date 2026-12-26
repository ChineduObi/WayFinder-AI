# Solver test cases

Written before the solver, for review. Each row becomes at least one test. Rules come from SPEC sections 0 and 5.

## How to read this

- Unless a row says otherwise: leave at 14:00, places are open all day, there are no tolls and no other constraints. The user can't leave earlier unless a row says so.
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

**Traffic trip**: gas `G`, dwell 5. Only these legs exist: O→G 5; G→D 10 when leaving G before 14:10, 20 from 14:10 on.

## Worked answers

Worked out by hand before the solver existed. These answers become the tests. In H1 the user can leave up to 2 hours earlier.

**H1. Three stops and a deadline.** Leave 13:30, must arrive by 15:05.
Dwell: gas 5, pharmacy 10, coffee 30.
Only these legs exist: O→G 10, G→P 15, P→C 20, C→D 30, O→P 20, G→C 25, P→D 35.

The only possible order is G, P, C. Travel 10+15+20+30 = 75, dwell 5+10+30 = 45, total 120.

| Question | Answer |
|---|---|
| Earliest arrival with all three stops | 15:30 |
| Minutes late | 25 |
| Drop one stop: which ones fix it, and the arrival for each | Only coffee: 14:45. Dropping pharmacy gives 15:10 (5 late). Dropping gas gives 15:20 (15 late) |
| Leave earlier: latest start that works | 13:05, arrive 15:05 |
| Move the deadline: earliest deadline that works | 15:30, arrive 15:30 |
| Shorten one dwell: which stop, and the longest dwell that works | Coffee, 5 minutes (down from 30), arrive 15:05. Cutting gas or pharmacy to 0 isn't enough |
| Dropping which stop saves the most time, and how much | Coffee, 45 minutes (30 dwell + 15 travel) |

**H2. Preferences against time.** Coffee trip, must arrive by 14:39. Prefer quiet, prefer accessible parking.

| Candidate | Travel | Quiet | Accessible parking | Arrive |
|---|---|---|---|---|
| C1 | 20 | false | false | 14:35 |
| C2 | 23 | true | unknown | 14:38 |
| C3 | 25 | true | true | 14:40 |

| Question | Answer |
|---|---|
| Which candidates are feasible | C1 and C2. C3 is 1 minute late |
| Which one wins, and its arrival | C2, 14:38. It meets quiet and is only 3 minutes slower than C1 |
| What is shown as unknown or unmet for the winner | Accessible parking is unknown. Nothing is unmet |

## Ordering

| # | Situation | Expected |
|---|---|---|
| 1 | No stops, O-D 20 | Feasible, arrive 14:20 |
| 2 | Base trip, no order given | G, P wins, arrive 14:35 |
| 3 | Base trip, must visit P before G | P, G, arrive 14:50. G, P is not offered |
| 4 | Base trip, prefer P before G | G, P wins: the other order is 15 minutes slower, outside the window. Order preference shown as unmet |
| 5 | As 4, but G-D is 8, so P, G travels 23 | P, G wins, arrive 14:38: 3 minutes slower but meets the preference |
| 6 | Base trip, must G before P and must P before G | Infeasible. Fixes: relax "P before G" (14:35), relax "G before P" (14:50), or drop a stop (both give 14:30, so G, the first requested) |

## Deadline

| # | Situation | Expected |
|---|---|---|
| 7 | Base trip, must arrive by 14:35 | Feasible: exactly on time counts |
| 8 | Base trip, must arrive by 14:30 | Infeasible, earliest 14:35, 5 late. Fixes: deadline to 14:35, drop G (14:30), or cut the pharmacy stop from 10 to 5 (14:30). Both removals save 5 minutes, so the costliest stop is the first requested, G |
| 9 | Base trip, must arrive by 14:10 | Infeasible, earliest 14:35, 25 late. Only moving the deadline fixes it; dropping either stop still gives 14:30 |
| 10 | Base trip, prefer to arrive by 14:30 | Feasible, G, P at 14:35. Deadline preference shown as missed by 5 minutes |

## Opening hours

| # | Situation | Expected |
|---|---|---|
| 11 | Pharmacy trip, P1 closed at 14:00, P2 open | P2, arrive 14:30 |
| 12 | Pharmacy trip, only P1, closed at 14:00 | Infeasible: closed. Fix: remove the pharmacy, arrive 14:12 |
| 13 | Only P1, opens 14:06, reached 14:05 | Infeasible: no waiting. Fix as in 12 |
| 14 | Only P1, opens 14:05, reached 14:05 | Feasible, arrive 14:25 |
| 15 | Only P1, closes 14:10, but the 10-minute stop ends 14:15 | Infeasible: closes during the stop. Fixes: cut the stop to 5 minutes (14:20), or drop it (14:12) |
| 16 | Only P1, closes 14:15, stop ends 14:15 | Feasible |
| 17 | Only P1, hours unknown, not asked about | Feasible, hours labelled unknown |
| 18 | Only P1, hours unknown, must be open on arrival | P1, arrive 14:25, shown as unconfirmed |
| 19 | Leave 00:20, P1 open 22:00 to 02:00, reached 00:25 | Feasible: hours can cross midnight |

## Place attributes

| # | Situation | Expected |
|---|---|---|
| 20 | Must have accessible parking. P1 false, P2 true | P2, arrive 14:30. P1 is excluded |
| 21 | Same must. P1 unknown, P2 true | P2, arrive 14:30. P1 is dropped although it is faster |
| 22 | Same must. Only P1, unknown | P1, arrive 14:25, shown as unconfirmed |
| 23 | Same must. Only P1, false | Infeasible. Fixes: drop the parking requirement (14:25), remove the pharmacy (14:12) |
| 24 | Coffee, prefer quiet. C1 travel 20, unknown. C2 travel 24, true | C2, arrive 14:39 |
| 25 | As 24, C2 travel 30 | C2, arrive 14:45: exactly 10 minutes is inside the window |
| 26 | As 24, C2 travel 31 | C1, arrive 14:35. Quiet labelled unknown |
| 27 | Prefer quiet. C1 travel 21, unknown. C2 travel 20, false | C1: unknown beats false inside the window |

## Ties

| # | Situation | Expected |
|---|---|---|
| 28 | C1 and C2 meet the same preferences, C1 travels 21, C2 travels 20 | C2: earlier arrival |
| 29 | Two stops, both orders arrive at the same time | The order the user requested |
| 30 | C1 and C2 equal in everything | C1: stable ID order |
| 31 | Row 30 with the candidates passed in reverse | Still C1 |

## Detour, tolls and missing routes

| # | Situation | Expected |
|---|---|---|
| 32 | Direct 20, must detour at most 10, plan travels 30 | Feasible, whatever the dwell time |
| 33 | As 32, plan travels 31 | Infeasible: detour 11. Fixes: allow 11, or remove the stop |
| 34 | Must avoid tolls. C1 travel 20 with a toll, C2 travel 30 without | C2 |
| 35 | Must avoid tolls. Only C1, tolls unknown | C1, shown as unconfirmed |
| 36 | The leg from C1 to D is missing, C2 is complete | C2. The missing leg is never treated as 0 minutes |

## More than one problem

| # | Situation | Expected |
|---|---|---|
| 37 | Base trip, G and P both closed | Infeasible, no single change fixes it. Closest plan is G, P at 14:35, breaking two musts |
| 38 | Five stops with 3 candidates each | Same answer as checking all 29,160 plans one by one |
| 39 | Six stops, or 4 candidates for one stop | Input rejected |

## Travel time by departure

| # | Situation | Expected |
|---|---|---|
| 47 | Base trip, must visit P before G | Travel 35, arrive 14:50, not 14:45: G→D is used as given, not chained through P |
| 48 | Base trip, must arrive by 14:34 | Infeasible, 1 late |
| 49 | Traffic trip | Travel 25, arrive 14:30, not 14:20: G→D uses the time you leave G |
| 50 | Traffic trip, must arrive by 14:20, can leave earlier | 10 late. Leaving 1 minute earlier fixes it: leave 13:59, arrive 14:19 |
| 51 | Row 50, but the user is leaving now | "Leave earlier" is not offered |

## Requirements against speed

| # | Situation | Expected |
|---|---|---|
| 52 | Coffee, must have accessible parking. C1 travel 20, unknown. C2 travel 35, true | C2, arrive 14:50. The window doesn't apply, because C1 is dropped first |
| 53 | Same must. C1 travel 20, false. C2 travel 23, unknown | C2, arrive 14:38, shown as unconfirmed |
| 54 | Same must. Only C1, false | No plan. Reason: accessible parking |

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
