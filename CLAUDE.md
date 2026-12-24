# Project rules

Read `docs/SPEC.md` before any work. It is the source of truth. If a request conflicts with it, stop and say so.

## Working style

- Build only the phase I ask for, then stop.
- Before coding, list the files you will touch and any decision the spec does not cover. Wait for my OK.
- Do not change the "Decisions I own" table or weaken a test to make it pass.
- Prefer plain code over new dependencies. Ask before adding one.
- Finish each phase by running typecheck, lint and tests, and show the real results. Say plainly what is untested or mocked.

## Git workflow

Remote: `origin` → https://github.com/ChineduObi/WayFinder-AI

- Each phase gets its own branch off `main`, named `phase-<n>-<short-name>`. Small changes outside a phase (docs, config) may go straight to `main`.
- Commit after each working step, not once at the end of the phase. One logical change per commit.
- Before every commit, run `npm run typecheck`, `npm run lint` and `npm test`. Commit only if all three pass. Never commit failing or half-done code to get it saved.
- Check `git status` before staging. Stage files by name, not with `git add -A`, and never stage `.env` or anything with secrets.
- Write the commit subject in the imperative, under 72 characters, e.g. "Add Zod schema for trip intent". Put the why in the body if it isn't obvious.
- Push after every commit.
- At the end of a phase, open a pull request into `main` that summarizes what was built, the check results and anything untested or mocked. I review and merge it. Do not merge it yourself.
- Never force-push, rewrite pushed history or delete branches without asking.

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
