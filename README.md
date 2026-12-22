# Car Dealer MCP Server

An [MCP](https://modelcontextprotocol.io) server that lets an LLM client search a car dealer's inventory and book test drives. It runs on stdio and keeps its data in one SQLite file.

- [docs/spec.md](docs/spec.md): behaviour, use cases and boundary values. Test names use its IDs.
- [docs/contracts.md](docs/contracts.md): code boundaries, database schema and zod schemas

## Setup

Requires Node.js 24. SQLite is built into Node, so there is nothing else to install.

```bash
npm install
npm run build
npm test              # unit, integration and end-to-end tests
npm run typecheck
npm run lint
```

Add the server to an MCP client, with the absolute path of your copy:

```json
{
  "mcpServers": {
    "car-dealer": {
      "command": "node",
      "args": ["/absolute/path/to/car-dealer/dist/index.js"]
    }
  }
}
```

The first start creates `data/dealer.db` in the project, filled with 30 invented cars, 4 of them sold. To use another file, set the environment variable `DEALER_DB_PATH`, for example with `"env": { "DEALER_DB_PATH": "/absolute/path/to/dealer.db" }` next to `args`. To start again with fresh data, stop the server and delete the file.

## Tools

- **`search_inventory`** (read-only) finds cars for sale by make, model, year, price, body type and fuel type. `availableAt` hides cars that are busy at a given time; `availableOn` lists each car's free start times on a day.
- **`book_test_drive`** books one car, by VIN, for 2 hours. It needs a start time, the customer's name, an email or phone, and an `idempotencyKey`.

Test drives start on a whole hour from 09:00 to 15:00 UTC, Monday to Friday, up to 14 days ahead.

## Design decisions

- **Idempotency.** The `idempotencyKey` is the primary key of the booking. The same key with the same data returns the original booking with `replayed: true`; with different data it is an error. The key is checked before the date, so a late retry still gets its booking.
- **No overlapping bookings.** Each booking stores one row per occupied hour with `UNIQUE (vin, hour_start)`, and all checks run in one write transaction. This also holds when two server processes share the file, which the end-to-end tests check.
- **UTC only.** Tools read and write times as `2027-01-05T14:00:00Z`, which LLMs handle better than numbers. Other offsets are rejected, not converted. Code and database use millisecond timestamps.
- **Errors for the LLM.** Expected failures are tool results such as `SLOT_TAKEN: ...` that say what to do next. Internal details are never returned.

## MCP Inspector

`npm run inspect` builds the server and opens the web UI, using `data/dealer.db`.

The command line runs below use a temporary database. Inspector does not pass your shell's variables to the server, so set `DEALER_DB_PATH` with `-e`. The output is real, from 2026-12-22; to repeat the booking, use a weekday in the next 14 days. The only thing cut from the successful replies is `content`, which repeats `structuredContent` as text.

```bash
npm run build
DB=$(mktemp -d)/dealer.db
```

### Search: SUV up to 30,000 USD (UC-1)

```bash
npx mcp-inspector --cli -e DEALER_DB_PATH=$DB node dist/index.js \
  --method tools/call --tool-name search_inventory \
  --tool-arg bodyType=suv priceMax=30000
```

```json
{
  "structuredContent": {
    "cars": [
      {
        "vin": "KNDCB3LC4L5000025",
        "make": "Kia",
        "model": "Niro",
        "year": 2020,
        "price": 19900,
        "bodyType": "suv",
        "fuelType": "hybrid"
      },
      {
        "vin": "JM3KFBCM6K0000028",
        "make": "Mazda",
        "model": "CX-5",
        "year": 2019,
        "price": 21400,
        "bodyType": "suv",
        "fuelType": "petrol"
      },
      {
        "vin": "7FARW2H88LE000005",
        "make": "Honda",
        "model": "CR-V",
        "year": 2020,
        "price": 24500,
        "bodyType": "suv",
        "fuelType": "petrol"
      },
      {
        "vin": "KM8K53AG2NU000023",
        "make": "Hyundai",
        "model": "Kona",
        "year": 2022,
        "price": 24900,
        "bodyType": "suv",
        "fuelType": "electric"
      },
      {
        "vin": "WVGZZZ5N6LW000009",
        "make": "Volkswagen",
        "model": "Tiguan",
        "year": 2020,
        "price": 25900,
        "bodyType": "suv",
        "fuelType": "diesel"
      }
    ],
    "total": 6
  }
}
```

### Book (UC-4)

```bash
npx mcp-inspector --cli -e DEALER_DB_PATH=$DB node dist/index.js \
  --method tools/call --tool-name book_test_drive \
  --tool-arg vin=JTMRWRFV2ND000003 slotStart=2026-12-30T10:00:00Z "customerName=Anna Smith" \
  customerEmail=anna@example.com idempotencyKey=3f2b8c1e-6d4a-4f7b-9a55-0c1d2e3f4a5b
```

```json
{
  "structuredContent": {
    "bookingId": "3f2b8c1e-6d4a-4f7b-9a55-0c1d2e3f4a5b",
    "vin": "JTMRWRFV2ND000003",
    "make": "Toyota",
    "model": "RAV4",
    "year": 2022,
    "slotStart": "2026-12-30T10:00:00Z",
    "slotEnd": "2026-12-30T12:00:00Z",
    "createdAt": "2026-12-22T00:16:10Z",
    "replayed": false
  }
}
```

### The same call again (UC-5)

The same booking comes back, with `replayed: true`.

```json
{
  "structuredContent": {
    "bookingId": "3f2b8c1e-6d4a-4f7b-9a55-0c1d2e3f4a5b",
    "vin": "JTMRWRFV2ND000003",
    "make": "Toyota",
    "model": "RAV4",
    "year": 2022,
    "slotStart": "2026-12-30T10:00:00Z",
    "slotEnd": "2026-12-30T12:00:00Z",
    "createdAt": "2026-12-22T00:16:10Z",
    "replayed": true
  }
}
```

### A date in the past

```bash
npx mcp-inspector --cli -e DEALER_DB_PATH=$DB node dist/index.js \
  --method tools/call --tool-name book_test_drive \
  --tool-arg vin=JTMRWRFV2ND000003 slotStart=2026-01-05T10:00:00Z "customerName=Anna Smith" \
  customerEmail=anna@example.com idempotencyKey=9c1d7e2a-5b3f-4a86-8d10-7e6f5a4b3c2d
```

Inspector exits with code 5, because the tool result is an error. The last line is Inspector's own.

```
{
  "content": [
    {
      "type": "text",
      "text": "SLOT_IN_PAST: This time has already passed. It is now 2026-12-22T00:16:13Z. Choose a later slot."
    }
  ],
  "isError": true
}
{"error":{"code":"tool_is_error","message":"Tool 'book_test_drive' returned isError:true."}}
```
