# Project rules

Read `docs/SPEC.md` before any work. It is the source of truth. If a request conflicts with it, stop and say so.

## Working style

- Build only the phase I ask for, then stop.
- Before coding, list the files you will touch and any decision the spec does not cover. Wait for my OK.
- Do not change the "Decisions I own" table or weaken a test to make it pass.
- Prefer plain code over new dependencies. Ask before adding one.
- Finish each phase by running typecheck, lint and tests, and show the real results. Say plainly what is untested or mocked.
- Do not commit. I review the diff and commit.

## Hard rules

- The model never produces coordinates, place facts, durations, distances or ETAs.
- The solver is a pure function: no I/O, no model calls, no reading the clock. Pass the time in.
- Validate with Zod at every boundary: HTTP, model output, tool arguments, provider responses.
- Missing provider data is `unknown`, never `false`.
- Provider code lives only in adapters. Tests use fakes and make no network calls.
- SQL is parameterized and scoped by session ID.
- Never read, print or commit `.env`. Keep `.env.example` current with placeholder values.
- Never log raw user text, addresses or coordinates.
- Label simulated data in both the API response and the UI.

## Commands

Keep this list current: `npm run dev`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`, `npm run db:migrate`
