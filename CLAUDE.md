# Car Dealer MCP Server

An MCP server (stdio) that lets an LLM client search a car dealer's inventory and book test drives.
It is a test assignment / portfolio project: reviewers will read the code, so favour clarity over features.

**Status:** setup phase. No code exists yet; the scripts and layout below are the target, created by the first implementation task.

## Tools

- `search_inventory`: find cars in stock by filters. Read-only.
- `book_test_drive`: book a test drive for one car by VIN. Writes one booking.

## Acceptance criteria

1. All tool inputs are validated with zod.
2. `book_test_drive` rejects dates in the past and checks that the VIN exists.
3. Repeating a call with the same `idempotencyKey` does not create a second booking.
4. Tool descriptions are clear to an LLM.
5. Automated tests pass, and the server is checked through MCP Inspector.

Detailed behaviour and boundary values belong in `docs/spec.md` (next step). Once it exists, it is the source of truth: if code and spec disagree, raise it instead of silently changing either.

## Stack

- Node.js 24, ESM only, npm
- TypeScript 7, `strict`
- `@modelcontextprotocol/server` 2.x: the official SDK, v2 line
- `@modelcontextprotocol/client` 2.x: dev dependency, tests only
- zod 4
- SQLite through the built-in `node:sqlite` (no native dependency)
- Vitest 5 for tests, Biome 2 for lint and formatting
- `@modelcontextprotocol/inspector` 2.x for the manual and CLI check

### SDK v2 notes

Most examples online are for v1 (`@modelcontextprotocol/sdk`). Do not install it or copy its imports. Docs: https://ts.sdk.modelcontextprotocol.io/v2/

- `McpServer` comes from `@modelcontextprotocol/server`
- `StdioServerTransport` comes from `@modelcontextprotocol/server/stdio`
- `Client` and `InMemoryTransport` come from `@modelcontextprotocol/client`
- Pass `inputSchema` and `outputSchema` as full zod objects (`z.strictObject({...})`), not raw shapes
- The SDK turns a failed input schema into a result with `isError: true`; it does not throw

## Commands

- `npm run build`: compile `src/` to `dist/`
- `npm start`: run the built server on stdio
- `npm test`: run all tests
- `npm test -- test/unit/booking.test.ts`: run one file
- `npm run typecheck`: type-check `src/` and `test/`
- `npm run lint` / `npm run lint:fix`: Biome check / autofix
- `npm run inspect`: build, then open Inspector on the server

Inspector from the command line (build first):

```bash
npx mcp-inspector --cli node dist/index.js --method tools/list
npx mcp-inspector --cli node dist/index.js --method tools/call --tool-name search_inventory --tool-arg make=Toyota
```

A tool result with `isError: true` makes the Inspector CLI exit with code 5.

## Layout

```
src/
  index.ts      entry point: open the database, connect stdio
  server.ts     createServer(deps): registers the tools
  tools/        one file per tool: schemas, description, thin handler
  domain/       business rules, no MCP or SQL imports
  db/           schema, seed data, queries
test/
  unit/         domain and db
  integration/  tools called through an in-memory client
  e2e/          the built server over real stdio
docs/spec.md    use cases and boundary values
```

## Rules

- **stdout belongs to the MCP protocol.** Never use `console.log` in `src/`; log with `console.error`.
- Pass the clock and the database into `createServer`. Domain code never calls `new Date()` for "now", so date tests are deterministic.
- Enforce idempotency with a `UNIQUE` constraint in SQLite, not only a lookup before insert: two server processes may share the file.
- Use prepared statements with bound parameters for all SQL.
- Expected failures (unknown VIN, past date) return `isError: true` with a message that tells the LLM what to fix. Never expose stack traces or SQL.
- Every input field has a `.describe()` giving its format and an example.
- Tests use an in-memory database and never touch the real file.
- Every acceptance criterion and spec boundary value has a test.
- Docs, code, comments and tool descriptions are in English.

## Definition of done

`npm run typecheck`, `npm run lint`, `npm run build` and `npm test` pass. If a tool's schema, description or behaviour changed, also check it through Inspector.
