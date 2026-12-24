# Build prompts

Use one phase per Claude Code session and run `/clear` between phases. Start each in plan mode, read the plan, then approve.
Do not start a phase until the previous gate passes and is committed.

## Day 1: foundation

### 1. Scaffold and schemas
> Read docs/SPEC.md. Scaffold the npm workspaces in section 2 with strict TypeScript, lint, Vitest and a GitHub Actions workflow. Implement only the shared Zod schemas from section 3, with tests for valid, malformed and over-limit input. No UI, database or API routes yet.

Gate: tests pass in CI. You can explain why TripIntent has no coordinate field.

### 2. Solver
> Implement section 5 as a pure function. First write the test cases as a table in plain English and stop for my review. Then implement. Cover: ordering, an unreachable deadline, a closed place, unknown attributes, ties, relaxation, and America/St_Johns time.

Gate: you worked out at least two expected answers by hand before seeing the output.

### 3. Database, API shell, map adapter
> Add migrations for section 7, anonymous sessions, the error format, and a MapsProvider interface with a fake and a Google implementation. Add POST /api/trips/plan/manual. Use field masks, timeouts and bounded retries.

Gate: one real route in St. John's returns through the API.

### 4. App shell
> Build the web shell: map, text entry, location permission with a denied state that accepts a typed start address, and the manual route displayed with distance and ETA.

Gate: works on your phone's browser with location denied.

## Day 2: core navigation

### 5. Intent extraction
> Add the ModelProvider interface with a fake and the provider chosen in the spec. Implement text to TripIntent with a versioned prompt, one repair attempt and the 10-second total budget with fallback.

Gate: try 10 phrasings of your own. Save the failures as test cases.

### 6. Orchestrator
> Implement the tool registry and bounded loop in section 4, including opaque session-scoped refs, clarification, pending actions and idempotent confirm. Connect it to the solver with two-stage routing. Add tests for a failed tool that recovers, an unknown tool, a raw-coordinate argument and a ref from another session.

Gate: demos 1 and 2 work with real providers.

## Day 3: advanced behaviour

### 7. Plan UI and changes
> Show clarification choices, the ordered plan, why it was chosen, unverified attributes, conflicts with alternatives, and a confirm step. Add mid-trip changes.

Gate: demos 2 and 5 work end to end.

### 8. Security
> Implement section 9. Add adversarial tests using a fake model that obeys the injected instruction, so the tests prove the server blocks it even when the model is fooled.

Gate: demo 3 passes with the fooled model.

## Day 4: live and quality

### 9. Live navigation
> Implement section 8 with a labelled GPS replay, ETA refresh, off-route detection and recalculation. Add trip history with view and delete.

### 10. Evaluation
> Add an evaluation runner that writes docs/EVALUATION.csv with input, expected, actual, pass/fail, latency and cost. Include ambiguity, ordering, impossible deadline, malformed tool output, hallucination attempt, injection, timeout, location denial and route change. Keep failures in the file. Run the deterministic subset in CI.

Gate: at least 12 cases. Feature freeze tonight.

## Day 5: submission

### 11. Cold review (fresh session)
> Review this repository against docs/SPEC.md as a sceptical senior engineer. Find bugs, unmet requirements, misleading claims and leaked secrets. Report file and line. Do not edit anything.

### 12. Documents
> Draft the README, docs/ARCHITECTURE.md with a diagram, and docs/PRIVACY.md from the code as it exists, not from the spec. Include known limitations and a short design for each capability from C to I. Mark anything you could not verify.

Rewrite the "what I designed, implemented and verified" section yourself from DECISIONS.md.

## DECISIONS.md

Add a line whenever you overrule Claude, catch a bug or pick between options: date, what, why.
