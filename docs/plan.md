# Implementation plan: Car Dealer MCP Server

Source of truth: `docs/spec.md` for behaviour, `docs/contracts.md` for the code boundaries. Agents may not change them; a gap or conflict stops that agent and comes to you.

## Roles
- **Lead (me):** writes the contracts, starts agents, checks and merges their work, writes reports
- **Builder agents:** up to 3 at once, each in its own branch and git worktree under `.worktrees/` in this repo (git-ignored), each with a fixed list of files it owns
- **Reviewer agent:** fresh for every review, reports only, never edits code
- Both agent roles are saved in `.claude/agents/` (`builder.md`, `reviewer.md`), so you can read and change their rules

## Step 0: Foundation and contracts (lead, blocks everything)
- `package.json`, TypeScript, Biome and Vitest configs, npm scripts from `CLAUDE.md`, agent files, `.worktrees/` in `.gitignore` and excluded from lint and tests
- `src/contracts/`: domain types, error codes, repository interface, `Clock`, function signatures for slot rules and tool registration
- `src/db/schema.ts`: `cars`, `bookings` (`id` is the idempotency key), `booking_hours` with `UNIQUE (vin, hour_start)`
- `src/tools/*.schema.ts`: zod schemas and tool descriptions
- `server.ts` with stub tools, and test helpers: fixed clock, in-memory database, car fixture
- Gate: all checks pass and Inspector opens. **Stop: you approve the contracts, then they are frozen**

## Step 1: Three builders in parallel
- **A, slot rules** (`src/domain/`, `test/unit/domain/`): S-1 to S-11, S-15, S-16, and the free-time logic for the O cases
- **B, database** (`src/db/` except the schema, `test/unit/db/`): seed of about 30 cars, search query, booking insert, key lookup, unique constraints
- **C, tool inputs and errors** (`src/tools/errors.ts`, `test/unit/tools/`): error messages for the LLM, and tests of the frozen zod schemas for all schema-error cases

## Step 2: Two builders in parallel, after step 1 is merged
- **D, `search_inventory`** (its handler and integration test): remaining B-1 to B-14, O-5 to O-11
- **E, `book_test_drive`** (its handler and integration test): check order, O-1 to O-4, remaining B-20 to B-31, K-1 to K-7

## Step 3: Finish (one builder)
- `index.ts`; end-to-end tests over real stdio: C-1 to C-5 with two processes, K-8 restart
- Inspector run of UC-1, UC-4, UC-5 and a past date; README with setup, usage and that output

## How the work is controlled
- Before each merge I check that the branch touched only its own files and left the contracts alone, that its spec IDs have tests, and that typecheck, lint, build and all tests pass
- If a contract must change, the agent stops and tells me; I ask you, change it in its own commit, then update the other branches
- After each step I push and give you a short summary with the commit list

## Commits you can read one by one
- One finished idea per commit, with its tests, aiming for under 200 changed lines (lockfile and seed data excepted)
- Every commit passes typecheck and tests; the message says what and why, with spec IDs, e.g. `Add slot overlap rule (O-1 to O-3)`
- Branches are rebased, not squashed, into `feat/mcp-server`, so history stays small, linear and grouped by agent

## Step 4: Review cycle
1. A fresh reviewer compares the code with the spec, runs all checks and looks for missing tests; I confirm each finding is real
2. I write `docs/reports/review-N.md`, **even when nothing was found**: test results, what was done, problems we met, findings by severity, and what to fix and why
3. **Stop: you read the report** and choose what to fix
4. Fixes go in as small commits, one per finding, each with a test that failed before; then back to 1 with a new reviewer
- The cycle ends when a report has no findings, or you accept the ones left. Then I offer a pull request

## Your stops
- After step 0 (contracts) and after every review report. Steps 1 to 3 run without stopping unless something is blocked
