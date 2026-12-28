# Wayfinder AI

A trip planner that turns a request like *"stop for gas and a quiet coffee, and get me to the mall by 4:30"* into a verified, constraint-aware route.

The model only interprets language. It never supplies coordinates, place facts, durations, distances or ETAs. Deterministic server code validates, calculates and executes, and every fact shown carries its source (`provider`, `simulated`, `user` or `unknown`).

The full specification is in [docs/SPEC.md](docs/SPEC.md).

## Status

Built phase by phase, following [docs/PROMPTS.md](docs/PROMPTS.md). This README is updated as each phase lands.

| Phase | What | State |
|---|---|---|
| 1 | Workspaces, tooling, CI, `TripIntent` Zod schemas | Done |
| 2 | Constraint solver (pure function) | Done |
| 3 | Database, API shell, map adapter | Built, not yet run against real Google Maps |
| 4 | Web app shell | Not started |
| 5 to 10 | Intent extraction, orchestrator, plan UI, security, live navigation, evaluation | Not started |

## What exists today

- **`packages/shared`**: Zod schemas for `TripIntent`, the only structure the model is allowed to produce, and for the user's trip text (1,000 characters max). Every object rejects keys it does not know, so the model has nowhere to put an invented coordinate, place ID or ETA. 49 tests cover valid, malformed and over-limit input.
- **`apps/api/src/solver`**: the constraint solver, a pure function. It picks a place for each stop and the best order, using opening hours, a deadline, required or preferred place attributes and stop orders, a detour limit and tolls. If nothing works, it reports what fails and the smallest change of each type that fixes it. The agreed cases are in [docs/solver-cases.md](docs/solver-cases.md), and random trips are checked against a separate brute-force solver.
- **`apps/api/src/time`**: converts a local clock time to an instant in the trip's time zone, including clock changes.
- **`apps/api/src/http`**: an Express API with anonymous sessions and a manual route between two typed places. It asks when a place has several matches. See [docs/API.md](docs/API.md).
- **`apps/api/src/maps`**: one interface with two providers. `fake` returns made-up places, labelled as simulated. `google` uses Places Text Search and Routes, with field masks, timeouts and two retries.
- **`apps/api/migrations`**: tables for sessions, trips, stops, preferences, pending actions, idempotency keys and evaluation events. Only sessions are used so far.
- **Not connected yet**: the solver runs only in tests, on made-up travel times. There is no model.
- **`apps/web`**: empty placeholder until phase 4.

## Stack

TypeScript (strict) in npm workspaces, Express, PostgreSQL, Zod, Vitest, Supertest, ESLint with `typescript-eslint`, GitHub Actions. Planned: React + Vite, Playwright.

TypeScript is pinned to 5.9 because `typescript-eslint` does not yet support 6.1 or later.

## Getting started

Requires Node 24 or later.

```sh
npm install
npm run typecheck
npm run lint
npm test
```

Tests need no database, key or network. They use PGlite, which is Postgres inside Node. CI also runs the migrations and a few checks on a real Postgres server.

To run the API, install PostgreSQL 15 or later, then:

1. Create the roles and database as an administrator: `psql -U postgres -f apps/api/db/setup.sql`
2. Set their passwords: run `psql -U postgres`, then `\password wayfinder_owner` and `\password wayfinder_app`.
3. Copy `.env.example` to `.env` and put in those passwords. Never commit `.env`.
4. Run `npm run db:migrate`, then `npm run dev`.

It uses simulated places by default. For real ones, set `MAPS_PROVIDER=google` and add a key restricted to Places API (New) and Routes API.

`npm run test:e2e` is a placeholder until phase 4.

## Layout

```
apps/
  api/          Express API, solver and migrations
  web/          React + Vite app (phase 4)
packages/
  shared/       Zod schemas shared by API and web
docs/
  SPEC.md       Source of truth
  PROMPTS.md    Build phases and their gates
.github/workflows/ci.yml   Typecheck, lint and test on every push
```
