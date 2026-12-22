# Review report 1

- **Date:** 2026-12-22
- **Reviewed:** `feat/mcp-server` at `c16b0c1`, 25 commits
- **Result:** the server meets all five acceptance criteria. 0 high, 0 medium and 3 low findings.
- **Waiting for:** your decision on which findings to fix

## Test results

| Check | Result |
|---|---|
| Typecheck, lint, build | pass |
| All tests | 290 of 290 pass |
| Spec IDs without a test | none |
| MCP Inspector: search, booking, repeated booking, past date | all as the spec says |
| Load test: 6 server processes, 600 requests, each of 300 keys sent twice | 39 bookings, no overlaps, no duplicates |
| 30 rules broken on purpose, to see if the tests notice | 26 noticed; the other 4 break no spec case (one is finding 3) |

The reviewer ran these checks. The lead repeated the typecheck, lint, build, tests and the first three Inspector calls.

## Acceptance criteria

| Criterion | Evidence |
|---|---|
| Inputs validated with zod | boundary tests in `test/unit/tools/` |
| No past dates; the VIN must exist | S-1 to S-5, B-23 |
| Same `idempotencyKey` creates no second booking | K-1 to K-8, and C-2 with two server processes |
| Descriptions clear to an LLM | reviewer could call both tools from the descriptions alone; not tried with a real model |
| Tests and MCP Inspector | 290 tests; Inspector output in the README |

## What was done

1. **Foundation:** tooling, contracts, database schema, zod schemas
2. **Three agents in parallel:** slot rules, database and seed data, error messages and schema tests
3. **Two agents in parallel:** `search_inventory`, `book_test_drive`
4. **One agent:** database file and startup, end-to-end tests, README
5. **Independent review** by an agent that wrote none of the code

## Problems we met

- **Crash when two servers started at once on a new database file.** SQLite does not wait for the lock while it switches a new file to WAL mode. Fixed with a retry and a test in `9b1fa9d`.
- **The first concurrency test was too weak.** It caught a deliberate bug in only 2–3 of 78 pairs. It now sends one pair at a time and catches 72–75.
- **An agent overwrote the lead's check script** in a shared temporary folder. This was noticed before the next merge, and the checks were rerun with a separate script.
- **Two commit rules were not fully met.** The first two commits contain no tests yet, so `npm test` fails there. Four commits after the setup commit are over 200 lines (222 to 273), mostly tests.

## Findings

All three were reproduced by the lead.

### 1. Low: a retry fails if the name contains half an emoji

- **What happens:** if a client cuts a name in the middle of an emoji, the text contains a broken character. SQLite stores a replacement character instead, so the retry no longer matches and gets `IDEMPOTENCY_KEY_REUSED`. No second booking is created. Normal emoji and accents work.
- **Why fix it:** it breaks the rule "same key, same data returns the booking", though only for malformed input.
- **Fix:** clean the name in the zod schema, and add a test. This changes a frozen contract, so `docs/contracts.md` changes too.

### 2. Low: `CLAUDE.md` is out of date

- **What happens:** it says "No code exists yet", gives an example test file that does not exist, and its layout leaves out `src/contracts/` and `test/helpers/`.
- **Why fix it:** it is the first file a reviewer or agent reads.
- **Fix:** update these three places.

### 3. Low: no test checks that WAL mode is on

- **What happens:** all 290 tests still pass if the WAL setting is removed.
- **Why fix it:** the contract requires the setting, and someone could remove it unnoticed.
- **Fix:** one small test.

## Notes, no fix needed

- The tool descriptions do not give today's date. A model without a clock may first try a past date; the error then tells it the current time.
- `docs/contracts.md` says the second process waits for the lock. The new-file case from "Problems we met" is an exception that could be mentioned there.

## Proposed next cycle

Fix all three, one small commit each, then run a second review with a new reviewer.
