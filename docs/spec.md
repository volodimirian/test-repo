# Specification: Car Dealer MCP Server

Status: approved. IDs (`UC-`, `S-`, `O-`, `B-`, `K-`, `C-`) are referenced from test names.

## 1. Scope

Two tools over stdio: `search_inventory` (read-only) and `book_test_drive` (writes one booking).

Out of scope: cancelling or moving a booking, listing bookings, editing inventory, marking a car as sold through a tool, authentication, notifications, limits per customer.

## 2. Domain rules

### Time slots

- All dates and times are UTC, written as `YYYY-MM-DDTHH:mm:ssZ`. Other offsets are rejected, not converted.
- A booking takes one slot of exactly 2 hours. The caller sends only the start; the server derives the end.
- The customer chooses any whole-hour start from **09:00 to 15:00**, Monday to Friday. The dealer is open 09:00–17:00, so 15:00 is the last start. Weekends are not bookable.
- Two slots overlap when they share any hour. Slots that only touch (12:00–14:00 and 14:00–16:00) do not overlap.
- A **free start time** for a car is a bookable start whose 2 hours do not overlap any booking of that car. Example: with one booking at 12:00, the free starts are 09:00, 10:00, 14:00 and 15:00. After 15:00 is booked too, 14:00 is no longer free, because only one hour is left.
- A slot is bookable when `now < slotStart <= now + 14 days`, where 14 days is exactly 14 × 24 hours.
- A slot that has already started counts as past.

### Cars

- A car is identified by its VIN: 17 characters, digits and capital letters except I, O and Q. Input is trimmed and upper-cased. The check digit is not verified, because many non-US VINs do not use it.
- A car is either available for sale or sold. Seed data sets this; no tool changes it.
- **Sold** cars never appear in search and cannot be booked.
- **Booked** cars are hidden only when the search asks for a time that overlaps the booking, or for a day with no free start left. Otherwise they stay visible.

### Bookings

- Bookings of one car never overlap. Different cars can be booked for the same time.
- When requests compete for overlapping times of the same car, exactly one succeeds and the others get `SLOT_TAKEN`. Each booking stores one row per occupied hour with a `UNIQUE (vin, hour_start)` constraint, so the database guarantees this, including across server processes.
- A failed request writes nothing.

### Idempotency

- Each `idempotencyKey` belongs to at most one booking (`UNIQUE`) and never expires.
- Same key, same data: returns the original booking with `replayed: true` and writes nothing.
- Same key, different data: fails with `IDEMPOTENCY_KEY_REUSED`. The original booking is unchanged.
- "Same data" compares VIN, slot start, name, email and phone after normalisation.
- A failed request does not use up its key.
- The key is checked **before** the date, VIN and slot rules. A retry therefore still returns the booking after its slot has started or its car has been sold.

## 3. Tool: `search_inventory`

### Input

All fields are optional; filters combine with AND. Unknown fields are rejected.

| Field | Rule |
|---|---|
| `make` | 1–50 characters after trimming; exact match, ignoring case |
| `model` | 1–50 characters after trimming; exact match, ignoring case |
| `yearMin`, `yearMax` | integer 1980–2100; `yearMin <= yearMax` when both are set |
| `priceMax` | integer 1–10,000,000, whole USD, inclusive |
| `bodyType` | `sedan`, `hatchback`, `wagon`, `suv`, `coupe`, `convertible`, `van`, `pickup` |
| `fuelType` | `petrol`, `diesel`, `hybrid`, `electric` |
| `availableAt` | slot start; same slot rules as booking; hides cars whose bookings overlap it |
| `availableOn` | date `YYYY-MM-DD`; returns free start times for that day and hides cars with none; cannot be combined with `availableAt` |
| `limit` | integer 1–25, default 5 |

### Output

- `cars`: list of `vin`, `make`, `model`, `year`, `price` (whole USD), `bodyType`, `fuelType`, sorted by price ascending, then VIN. With `availableOn`, each car also has `freeStartTimes`, a list of slot starts in time order.
- `total`: number of matching cars before `limit`, so the LLM knows when to narrow the search.

No matches is a success with `cars: []` and `total: 0`.

For `availableOn`, a day before today gives `SLOT_IN_PAST`, a day after the date of `now + 14 days` gives `SLOT_TOO_FAR`, and a weekend gives `INVALID_SLOT`, checked in that order. Free start times never include a start that is past or too far ahead.

### Description for the LLM

> Search cars the dealer currently has for sale. All filters are optional and combine with AND. Results are sorted by price, cheapest first; `total` shows how many cars match, so narrow the filters if it is larger than the number returned. Prices are in USD. If the customer wants a test drive at a known time, pass `availableAt` to hide cars that are busy then. To see which times are free on a day, pass `availableOn`; each car then lists its `freeStartTimes`. Use the returned `vin` with `book_test_drive`.

## 4. Tool: `book_test_drive`

### Input

Unknown fields are rejected.

| Field | Required | Rule |
|---|---|---|
| `vin` | yes | VIN format from section 2 |
| `slotStart` | yes | slot rules from section 2 |
| `customerName` | yes | 1–100 characters after trimming |
| `customerEmail` | one of the two | valid email, at most 254 characters, compared in lower case |
| `customerPhone` | one of the two | international format: `+`, then 8–15 digits, not starting with 0 |
| `idempotencyKey` | yes | 8–64 characters: letters, digits, `-`, `_`; case-sensitive |

### Output

`bookingId`, `vin`, `make`, `model`, `year`, `slotStart`, `slotEnd`, `createdAt`, `replayed`. Customer contact details are not returned.

### Order of checks

1. Input schema
2. Idempotency key: replay or `IDEMPOTENCY_KEY_REUSED`
3. Slot: `SLOT_IN_PAST`, then `SLOT_TOO_FAR`, then `INVALID_SLOT`
4. Car: `VIN_NOT_FOUND`, then `CAR_SOLD`
5. Insert: `SLOT_TAKEN`

Steps 2–5 run in one write transaction. The first failure is returned.

### Description for the LLM

> Book a 2-hour test drive for one car. Get the `vin` from `search_inventory`; never guess it. It can start at any whole hour from 09:00 to 15:00 UTC, Monday to Friday, up to 14 days ahead; use `search_inventory` with `availableOn` to see free times. Ask the customer for their name and an email or phone number; do not invent them. Create a new UUID as `idempotencyKey` for each new booking, and reuse the same key only when retrying the same request. If the slot is taken, offer one of the free times in the error message or another car.

## 5. Errors

Every error is a tool result with `isError: true`. Business errors use the text `CODE: message`; schema errors use the SDK's own message, which names the field.

| Code | Message must tell the LLM |
|---|---|
| `SLOT_IN_PAST` | the current UTC time, and to choose a later slot |
| `SLOT_TOO_FAR` | the latest time that can be booked |
| `INVALID_SLOT` | the allowed start times (whole hours 09:00–15:00 UTC, Monday to Friday) |
| `VIN_NOT_FOUND` | to get a VIN from `search_inventory` |
| `CAR_SOLD` | to search for another car |
| `SLOT_TAKEN` | the car's remaining free start times that day, or that there are none |
| `IDEMPOTENCY_KEY_REUSED` | to use a new key for a new booking |
| `INTERNAL_ERROR` | that it failed, with no stack trace, SQL or customer data |

`search_inventory` can return the three slot-rule errors and `INTERNAL_ERROR`.

## 6. Use cases

- **UC-1 Search by filters.** The LLM searches for "SUV, up to 30,000 USD". It gets up to 5 matching cars and the total.
- **UC-2 Search for a slot.** The LLM passes `availableAt`. Cars with an overlapping booking and sold cars are missing; cars booked at other times are present.
- **UC-3 Nothing found.** The LLM gets an empty list, not an error, and can relax the filters.
- **UC-4 Book.** With a valid VIN, slot, customer and new key, one booking is stored and returned with `replayed: false`.
- **UC-5 Retry after a lost response.** The LLM repeats the call with the same key and data. It gets the same `bookingId` with `replayed: true`; one booking exists.
- **UC-6 Key reused by mistake.** The LLM sends an old key with another car or time. It gets `IDEMPOTENCY_KEY_REUSED`; nothing changes.
- **UC-7 Two customers, one slot.** Both request the same car at the same or overlapping times at once. One gets a booking, the other `SLOT_TAKEN`.
- **UC-8 Unknown or sold car.** The booking is refused with `VIN_NOT_FOUND` or `CAR_SOLD`.
- **UC-9 See free times.** The LLM passes `availableOn`. Each car lists its free start times for that day, and the customer picks one.
- **UC-10 Restart.** After a server restart, bookings remain and an old key still replays.

## 7. Boundary values

Slot cases use a fixed clock. Unless stated otherwise, `now` is `2027-01-04T10:00:00Z`, a Monday.

### Slots (both tools)

| ID | `now` | Slot start | Expected |
|---|---|---|---|
| S-1 | default | `2027-01-04T11:00:00Z` | accepted (later today) |
| S-2 | default | `2027-01-04T09:00:00Z` | `SLOT_IN_PAST` (already started) |
| S-3 | default | `2027-01-03T15:00:00Z` | `SLOT_IN_PAST` |
| S-4 | `2027-01-04T10:59:59Z` | `2027-01-04T11:00:00Z` | accepted (1 second before) |
| S-5 | `2027-01-04T11:00:00Z` | `2027-01-04T11:00:00Z` | `SLOT_IN_PAST` (starts now) |
| S-6 | `2027-01-04T11:00:00Z` | `2027-01-18T11:00:00Z` | accepted (exactly 14 days) |
| S-7 | `2027-01-04T10:59:59Z` | `2027-01-18T11:00:00Z` | `SLOT_TOO_FAR` (1 second over) |
| S-8 | default | `2027-01-05T15:00:00Z` | accepted (last start of the day) |
| S-9 | default | `2027-01-05T08:00:00Z`, `T16:00:00Z` | `INVALID_SLOT` (outside hours) |
| S-10 | default | `2027-01-05T09:30:00Z`, `T09:00:01Z` | `INVALID_SLOT` (not a whole hour) |
| S-11 | default | `2027-01-09T09:00:00Z`, `2027-01-10T09:00:00Z` | `INVALID_SLOT` (Saturday, Sunday) |
| S-12 | default | `2027-01-05T11:00:00+02:00` | schema error (offset) |
| S-13 | default | `2027-01-05`, `2027-01-05T09:00:00` | schema error (no time, no `Z`) |
| S-14 | default | `2027-02-29T09:00:00Z` | schema error (date does not exist) |
| S-15 | `2028-02-20T10:00:00Z` | `2028-02-29T09:00:00Z` | accepted (leap day) |
| S-16 | default | `2027-01-05T09:00:00Z`, `T10:00:00Z`, `T14:00:00Z` | accepted (first start; any whole hour) |

### Overlaps and free times

All on `2027-01-05`, same car, unless stated otherwise.

| ID | Existing bookings | Request | Expected |
|---|---|---|---|
| O-1 | 12:00 | book 11:00, 12:00 or 13:00 | `SLOT_TAKEN`, message lists 09:00, 10:00, 14:00, 15:00 |
| O-2 | 12:00 | book 10:00 or 14:00 | booked (slots only touch) |
| O-3 | 12:00, 15:00 | book 14:00 | `SLOT_TAKEN` (only 14:00–15:00 is left) |
| O-4 | 12:00 | book 12:00 for another car | booked |
| O-5 | none | search `availableOn` | all 7 starts, 09:00 to 15:00 |
| O-6 | 12:00 | search `availableOn` | 09:00, 10:00, 14:00, 15:00 |
| O-7 | 10:00, 12:00, 14:00 | search `availableOn` | car hidden; 09:00 and 15:00 overlap bookings |
| O-8 | none | `availableOn` today, `now` 10:00 | 11:00 to 15:00 |
| O-9 | none | `availableOn` today, `now` 15:00 | empty result, no error |
| O-10 | none | `availableOn` `2027-01-18`, `now` 10:00 | 09:00 and 10:00 only (14-day limit) |
| O-11 | none | `availableOn` `2027-01-03`, `2027-01-19`, `2027-01-09` | `SLOT_IN_PAST`, `SLOT_TOO_FAR`, `INVALID_SLOT` |
| O-12 | none | `availableOn` with `availableAt`, or `2027-02-29` | schema error |

### Search

| ID | Input | Expected |
|---|---|---|
| B-1 | no arguments, more than 5 cars for sale | 5 cars, `total` counts all |
| B-2 | `limit` 1, 25 | accepted |
| B-3 | `limit` 0, 26, -1, 2.5, `"5"` | schema error |
| B-4 | `yearMin` = `yearMax` | accepted, that year only |
| B-5 | `yearMin` > `yearMax` | schema error |
| B-6 | year 1980, 2100 / 1979, 2101 | accepted / schema error |
| B-7 | `priceMax` equal to a car's price / 1 USD less | car included / excluded |
| B-8 | `priceMax` 1, 10,000,000 / 0, 10,000,001 | accepted / schema error |
| B-9 | `make` `"toyota"`, `" Toyota "` | same result as `"Toyota"` |
| B-10 | `make` empty, only spaces, 51 characters | schema error |
| B-11 | `make` `"' OR 1=1 --"` or `"%"` | empty result, no error |
| B-12 | unknown `bodyType`, or unknown field | schema error |
| B-13 | filters matching only a sold car | empty result |
| B-14 | car booked at 11:00, search `availableAt` 10:00, 11:00, 12:00 / 13:00 / no time | hidden / shown / shown |

### Booking input

| ID | Input | Expected |
|---|---|---|
| B-20 | VIN of 16 or 18 characters | schema error |
| B-21 | VIN containing I, O or Q | schema error |
| B-22 | existing VIN in lower case or with outer spaces | accepted |
| B-23 | well-formed VIN not in the database | `VIN_NOT_FOUND` |
| B-24 | VIN of a sold car | `CAR_SOLD` |
| B-25 | name of 1, 100 characters / empty, only spaces, 101 | accepted / schema error |
| B-26 | email only, phone only, both | accepted |
| B-27 | neither email nor phone | schema error naming both fields |
| B-28 | phone with 8, 15 digits / 7, 16 digits, no `+`, `+0…` | accepted / schema error |
| B-29 | malformed email | schema error |
| B-30 | key of 8, 64 characters / 7, 65, containing a space | accepted / schema error |
| B-31 | each required field missing in turn | schema error naming the field |

### Idempotency

| ID | Scenario | Expected |
|---|---|---|
| K-1 | same key and data twice | same `bookingId`, second `replayed: true`, 1 row |
| K-2 | same key, one of VIN, slot, name, email or phone changed | `IDEMPOTENCY_KEY_REUSED`, 1 row, original unchanged |
| K-3 | same key, VIN in lower case and extra spaces around the name | replay |
| K-4 | new key, same car, slot and customer | `SLOT_TAKEN` |
| K-5 | retry after the slot has started | replay, not `SLOT_IN_PAST` |
| K-6 | retry after the car was sold | replay, not `CAR_SOLD` |
| K-7 | request fails with `SLOT_TAKEN`, then same key with a free slot | booked |
| K-8 | server restarted between the two calls | replay |

### Concurrency

Run with two server processes sharing one database file.

| ID | Scenario | Expected |
|---|---|---|
| C-1 | different keys, same car, same start | exactly 1 booking, the other gets `SLOT_TAKEN` |
| C-5 | different keys, same car, starts 1 hour apart | exactly 1 booking, the other gets `SLOT_TAKEN` |
| C-2 | same key and data | 1 booking, both get the same `bookingId`, one is a replay |
| C-3 | different cars, same slot | both booked |
| C-4 | same car, slots that do not overlap | both booked |

## 8. Acceptance criteria coverage

| Criterion | Covered by |
|---|---|
| Inputs validated with zod | S-12 to S-14, O-12, B-2 to B-12, B-20 to B-31 |
| No past dates; VIN must exist | S-1 to S-5, B-23 |
| Same `idempotencyKey` creates no second booking | K-1 to K-8, C-2 |
| Descriptions clear to an LLM | sections 3–5; a test checks that every tool and field has a description |
| Tests and MCP Inspector | all IDs above; Inspector run of UC-1, UC-4, UC-5 and a past date, with output saved in the README |
