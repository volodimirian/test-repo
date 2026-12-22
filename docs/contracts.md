# Contracts: Car Dealer MCP Server

Status: approved. This document fixes the boundaries between the parts, so that several agents can work at the same time. Behaviour is defined in `docs/spec.md`; if the two disagree, the spec wins.

After approval, step 0 of `docs/plan.md` turns these blocks into source files. From then on they are frozen: a builder agent that needs a change stops and reports it.

## 1. Who provides and who uses each contract

| Contract | File | Implemented by | Used by |
|---|---|---|---|
| Types, `Clock` | `src/contracts/types.ts` | lead | everyone |
| Errors | `src/contracts/errors.ts` | lead; message texts by agent C | A, D, E |
| Slot rules | `src/contracts/slots.ts` | agent A | D, E |
| Repository | `src/contracts/repository.ts` | agent B | D, E |
| Tool registration | `src/contracts/tools.ts` | agents D, E | `server.ts` |
| Database schema | `src/db/schema.ts` | lead | B |
| Zod schemas | `src/tools/*.schema.ts` | lead | C (tests), D, E |

A call passes through them in this order: zod schema → tool handler → slot rules and repository → database.

## 2. Types

```ts
/**
 * Unix time in milliseconds, the same number as `Date.now()`. Always UTC, so it needs no time zone.
 * It holds the full date and time: 1799157600000 is 2027-01-05 14:00 UTC.
 */
export type Timestamp = number;

/** Source of "now". Domain and tool code must use this instead of `Date.now()`. */
export type Clock = () => Timestamp;

export const BODY_TYPES = [
  "sedan",
  "hatchback",
  "wagon",
  "suv",
  "coupe",
  "convertible",
  "van",
  "pickup",
] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export const FUEL_TYPES = ["petrol", "diesel", "hybrid", "electric"] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

export interface Car {
  vin: string;
  make: string;
  model: string;
  year: number;
  price: number;
  bodyType: BodyType;
  fuelType: FuelType;
}

/** What the customer asked for, after normalisation. Used to detect a reused id. */
export interface BookingRequest {
  /** Sent by the client. The same id never creates a second booking. */
  id: string;
  vin: string;
  slotStart: Timestamp;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
}

export interface Booking extends BookingRequest {
  createdAt: Timestamp;
}
```

## 3. Errors

Business code throws `BusinessError` with facts only. One place turns it into the text the LLM reads, so agents A, D and E never write messages.

```ts
/** Expected failures, each with the facts its message needs. The text is written in `tools/errors.ts`. */
export type BusinessErrorDetails =
  | { code: "SLOT_IN_PAST"; now: Timestamp }
  | { code: "SLOT_TOO_FAR"; latest: Timestamp }
  | { code: "INVALID_SLOT" }
  | { code: "VIN_NOT_FOUND"; vin: string }
  | { code: "CAR_SOLD"; vin: string }
  | { code: "SLOT_TAKEN"; freeStartTimes: Timestamp[] }
  | { code: "IDEMPOTENCY_KEY_REUSED" };

/** Any other thrown error is reported to the client as `INTERNAL_ERROR`, without its message. */
export class BusinessError extends Error {
  readonly details: BusinessErrorDetails;

  constructor(details: BusinessErrorDetails) {
    super(details.code);
    this.name = "BusinessError";
    this.details = details;
  }
}
```

The tool result for an error is `{ isError: true, content: [{ type: "text", text: "CODE: message" }] }`.

## 4. Slot rules

Pure functions: no database, no real clock.

```ts
export const FIRST_START_HOUR = 9;
export const LAST_START_HOUR = 15;
export const SLOT_HOURS = 2;
export const MAX_DAYS_AHEAD = 14;

/** Pure slot rules, implemented in `domain/slots.ts`. See spec section 2, "Time slots". */
export interface SlotRules {
  /** Throws SLOT_IN_PAST, SLOT_TOO_FAR or INVALID_SLOT, checked in that order. */
  assertBookable(slotStart: Timestamp, now: Timestamp): void;

  /** The same three errors for a whole day (`availableOn`). A `day` is the timestamp of 00:00 UTC. */
  assertBookableDay(day: Timestamp, now: Timestamp): void;

  slotEnd(slotStart: Timestamp): Timestamp;

  /** The hours a slot occupies: 12:00 gives 12:00 and 13:00. */
  hoursOf(slotStart: Timestamp): Timestamp[];

  /** Bookable starts on `day` that do not overlap `busyHours`, in time order. */
  freeStartTimes(day: Timestamp, now: Timestamp, busyHours: ReadonlySet<Timestamp>): Timestamp[];
}
```

## 5. Repository

The only code that contains SQL.

```ts
export interface CarFilters {
  make?: string | undefined;
  model?: string | undefined;
  yearMin?: number | undefined;
  yearMax?: number | undefined;
  priceMax?: number | undefined;
  bodyType?: BodyType | undefined;
  fuelType?: FuelType | undefined;
}

/** All database access, implemented in `db/repository.ts`. Methods are synchronous, like `node:sqlite`. */
export interface Repository {
  /**
   * Every unsold car matching the filters, sorted by price, then VIN.
   * Cars booked during any of `freeDuring` are left out. The caller applies the limit.
   */
  searchCars(filters: CarFilters, freeDuring?: readonly Timestamp[]): Car[];

  /** Finds sold cars too, so the caller can tell CAR_SOLD from VIN_NOT_FOUND. */
  findCar(vin: string): { car: Car; sold: boolean } | null;

  /** Booked hours on one day, by VIN. Cars with no bookings that day are absent. */
  busyHoursOn(day: Timestamp): Map<string, Set<Timestamp>>;

  findBooking(id: string): Booking | null;

  /**
   * Stores a booking and its occupied hours. Returns "hour_taken" if the car is already booked
   * in one of them; the caller must then throw, so that the transaction rolls back.
   */
  insertBooking(booking: Booking, hours: readonly Timestamp[]): "inserted" | "hour_taken";

  /** Runs `work` in one write transaction (`BEGIN IMMEDIATE`). Rolls back if it throws. */
  transaction<T>(work: () => T): T;
}
```

## 6. Database schema

- `cars` 1 → many `bookings`
- `bookings` 1 → exactly 2 `booking_hours`
- `slot_start`, `hour_start` and `created_at` are timestamps (section 2). SQLite has no timestamp type, so they are `INTEGER`.
- `sold` is a boolean in the code. SQLite has no boolean type, so the column is `INTEGER` limited to 0 and 1.

```sql
CREATE TABLE IF NOT EXISTS cars (
  vin        TEXT PRIMARY KEY CHECK (length(vin) = 17),
  make       TEXT NOT NULL COLLATE NOCASE,
  model      TEXT NOT NULL COLLATE NOCASE,
  year       INTEGER NOT NULL CHECK (year BETWEEN 1980 AND 2100),
  price      INTEGER NOT NULL CHECK (price > 0),
  body_type  TEXT NOT NULL,
  fuel_type  TEXT NOT NULL,
  sold       INTEGER NOT NULL DEFAULT 0 CHECK (sold IN (0, 1))
) STRICT;

CREATE TABLE IF NOT EXISTS bookings (
  id              TEXT PRIMARY KEY,
  vin             TEXT NOT NULL REFERENCES cars (vin),
  slot_start      INTEGER NOT NULL,
  customer_name   TEXT NOT NULL,
  customer_email  TEXT,
  customer_phone  TEXT,
  created_at      INTEGER NOT NULL,
  CHECK (customer_email IS NOT NULL OR customer_phone IS NOT NULL)
) STRICT;

-- One row per occupied hour. hour_start is a full timestamp: date and hour, not only the hour.
-- A booking on 2027-01-05 at 12:00 stores 2027-01-05 12:00 and 2027-01-05 13:00,
-- so the car stays free at 12:00 on every other day.
-- The unique constraint is what makes overlapping bookings impossible.
CREATE TABLE IF NOT EXISTS booking_hours (
  booking_id  TEXT NOT NULL REFERENCES bookings (id),
  vin         TEXT NOT NULL REFERENCES cars (vin),
  hour_start  INTEGER NOT NULL,
  UNIQUE (vin, hour_start)
) STRICT;
```

Settings for every connection. `busy_timeout` makes a second server process wait for the write lock instead of failing at once.

```sql
PRAGMA busy_timeout = 5000;
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
```

What the database guarantees by itself:

- one booking per `id`
- no overlapping bookings of one car, as long as the code stores both hour rows (agent B tests this)
- no booking for a VIN that does not exist
- no booking without an email or phone

## 7. Zod schemas

The tool descriptions are in the spec, sections 3 and 4. The `.describe()` texts below are also read by the LLM.

The LLM sends and receives times as text such as `2027-01-05T14:00:00Z`, because LLMs often make mistakes when calculating timestamps. Zod converts the input to a timestamp, and the handler converts output times back to text. All code between them, and the database, uses numbers.

The input keeps the name `idempotencyKey` because the task's acceptance criteria use it. The handler stores it as the booking's `id` and returns it as `bookingId`.

### Shared fields

```ts
export const vinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NPR-Z0-9]{17}$/, "VIN must be 17 letters and digits, without I, O or Q");

/** Format only. Opening hours, weekends and the 14-day limit are business rules, not schema rules. */
export const slotStartSchema = z.iso
  .datetime({
    precision: 0,
    error: "Must be a real UTC date and time like 2027-01-05T14:00:00Z",
  })
  .transform((text): Timestamp => Date.parse(text));
```

### `search_inventory`

```ts
const nameFilter = z.string().trim().min(1).max(50);
const yearFilter = z.number().int().min(1980).max(2100);

export const searchInventoryInput = z
  .strictObject({
    make: nameFilter.optional().describe("Exact brand name, any case. Example: Toyota"),
    model: nameFilter.optional().describe("Exact model name, any case. Example: Corolla"),
    yearMin: yearFilter.optional().describe("Earliest model year, inclusive. Example: 2020"),
    yearMax: yearFilter.optional().describe("Latest model year, inclusive. Example: 2024"),
    priceMax: z
      .number()
      .int()
      .min(1)
      .max(10_000_000)
      .optional()
      .describe("Highest price in whole USD, inclusive. Example: 30000"),
    bodyType: z.enum(BODY_TYPES).optional().describe("Body type. Example: suv"),
    fuelType: z.enum(FUEL_TYPES).optional().describe("Fuel type. Example: hybrid"),
    availableAt: slotStartSchema
      .optional()
      .describe(
        "Only cars free for a 2-hour test drive starting at this UTC time: a whole hour from " +
          "09:00 to 15:00, Monday to Friday, within 14 days. Example: 2027-01-05T14:00:00Z. " +
          "Do not combine with availableOn.",
      ),
    availableOn: z.iso
      .date({ error: "Must be a real date like 2027-01-05" })
      .transform((text): Timestamp => Date.parse(text))
      .optional()
      .describe(
        "List free test drive start times on this UTC day, Monday to Friday, within 14 days. " +
          "Example: 2027-01-05. Do not combine with availableAt.",
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(25)
      .default(5)
      .describe("Most cars to return, 1 to 25. Default 5."),
  })
  .refine((v) => v.yearMin === undefined || v.yearMax === undefined || v.yearMin <= v.yearMax, {
    path: ["yearMin"],
    error: "yearMin must not be later than yearMax",
  })
  .refine((v) => v.availableAt === undefined || v.availableOn === undefined, {
    path: ["availableOn"],
    error: "Use either availableAt or availableOn, not both",
  });

export const searchInventoryOutput = z.object({
  cars: z.array(
    z.object({
      vin: z.string(),
      make: z.string(),
      model: z.string(),
      year: z.number().int(),
      price: z.number().int(),
      bodyType: z.enum(BODY_TYPES),
      fuelType: z.enum(FUEL_TYPES),
      freeStartTimes: z
        .array(z.string())
        .optional()
        .describe("Free UTC start times on the requested day. Only present with availableOn."),
    }),
  ),
  total: z.number().int().describe("Number of matching cars before the limit was applied"),
});

export type SearchInventoryInput = z.output<typeof searchInventoryInput>;
export type SearchInventoryOutput = z.output<typeof searchInventoryOutput>;
```

### `book_test_drive`

```ts
export const bookTestDriveInput = z
  .strictObject({
    vin: vinSchema.describe("VIN of the car, from search_inventory. Example: WVWZZZ1JZXW000001"),
    slotStart: slotStartSchema.describe(
      "Start of the test drive in UTC, on a whole hour. Example: 2027-01-05T14:00:00Z",
    ),
    customerName: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe("Customer's name as they gave it. Example: Anna Smith"),
    customerEmail: z
      .email()
      .max(254)
      .toLowerCase()
      .optional()
      .describe("Customer's email. Required if there is no phone. Example: anna@example.com"),
    customerPhone: z
      .string()
      .regex(/^\+[1-9]\d{7,14}$/, "Must be + and 8 to 15 digits, like +14155550123")
      .optional()
      .describe(
        "Customer's phone in international format, no spaces. Required if there is no email. " +
          "Example: +14155550123",
      ),
    idempotencyKey: z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,64}$/, "Must be 8 to 64 letters, digits, - or _")
      .describe(
        "New UUID for each new booking; the same value only when retrying the same request. " +
          "Example: 3f2b8c1e-6d4a-4f7b-9a55-0c1d2e3f4a5b",
      ),
  })
  .refine((v) => v.customerEmail !== undefined || v.customerPhone !== undefined, {
    path: ["customerEmail"],
    error: "Provide customerEmail or customerPhone",
  });

export const bookTestDriveOutput = z.object({
  bookingId: z.string(),
  vin: z.string(),
  make: z.string(),
  model: z.string(),
  year: z.number().int(),
  slotStart: z.string(),
  slotEnd: z.string(),
  createdAt: z.string(),
  replayed: z
    .boolean()
    .describe("True if this key was already used and the original booking is returned"),
});

export type BookTestDriveInput = z.output<typeof bookTestDriveInput>;
export type BookTestDriveOutput = z.output<typeof bookTestDriveOutput>;
```

## 8. Tool registration

```ts
export interface ToolDeps {
  clock: Clock;
  repository: Repository;
  slots: SlotRules;
}

/** Each tool file exports one of these; `server.ts` only calls them. */
export type RegisterTool = (server: McpServer, deps: ToolDeps) => void;
```

## 9. Points to check

1. **Milliseconds are rejected in tool input.** `2027-01-05T14:00:00Z` is valid, `2027-01-05T14:00:00.000Z` is not.
2. **Ignoring case works for English letters only.** SQLite does not match `CITROËN` with `Citroën`, so seed data uses names such as `Citroen`.
3. **The limit is applied in code, not in SQL.** The repository returns all matching cars, because `total` and free start times need the full list. This suits a dealer's stock, not millions of cars.
4. **"Email or phone" is not visible in the JSON Schema** the LLM receives. It is stated in the field descriptions and enforced by zod.
5. **Sold cars stay in the database** with `sold = 1`, so old bookings remain valid and the error can say `CAR_SOLD`.
6. **Customer contact details are stored as plain text** in the local SQLite file. Fine for a test assignment, not for production.
