# Wayfinder AI

A trip planner that turns a request like *"stop for gas and a quiet coffee, and get me to the mall by 4:30"* into a verified, constraint-aware route.

The model only interprets language. It never supplies coordinates, place facts, durations, distances or ETAs. Deterministic server code validates, calculates and executes, and every fact shown carries its source (`provider`, `simulated`, `user` or `unknown`).

The full specification is in [docs/SPEC.md](docs/SPEC.md).

## Status

Built phase by phase, following [docs/PROMPTS.md](docs/PROMPTS.md). This README is updated as each phase lands.

| Phase | What | State |
|---|---|---|
| 1 | Workspaces, tooling, CI, `TripIntent` Zod schemas | Done |
| 2 | Constraint solver (pure function) | Next |
| 3 | Database, API shell, map adapter | Not started |
| 4 | Web app shell | Not started |
| 5 to 10 | Intent extraction, orchestrator, plan UI, security, live navigation, evaluation | Not started |

## What exists today

- **`packages/shared`**: Zod schemas for `TripIntent`, the only structure the model is allowed to produce, and for the user's trip text (1,000 characters max). Every object rejects keys it does not know, so the model has nowhere to put an invented coordinate, place ID or ETA. 49 tests cover valid, malformed and over-limit input.
- **`apps/api`** and **`apps/web`**: empty placeholders. The Express API and the React + Vite app arrive in phases 3 and 4.

## Stack

TypeScript (strict) in npm workspaces, Zod, Vitest, ESLint with `typescript-eslint`, GitHub Actions. Planned: Express, React + Vite, PostgreSQL, Supertest, Playwright.

TypeScript is pinned to 5.9 because `typescript-eslint` does not yet support 6.1 or later.

## Getting started

Requires Node 24 or later.

```sh
npm install
npm run typecheck
npm run lint
npm test
```

`npm run dev`, `npm run test:e2e` and `npm run db:migrate` are placeholders that print which phase adds them.

Copy `.env.example` to `.env` for local settings. Never commit `.env`.

## Layout

```
apps/
  api/          Express API (phase 3)
  web/          React + Vite app (phase 4)
packages/
  shared/       Zod schemas shared by API and web
docs/
  SPEC.md       Source of truth
  PROMPTS.md    Build phases and their gates
.github/workflows/ci.yml   Typecheck, lint and test on every push
```
