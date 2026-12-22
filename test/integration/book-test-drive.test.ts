import type { DatabaseSync } from "node:sqlite";
import type { Client } from "@modelcontextprotocol/client";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { CARS, SOLD_CAR, UNKNOWN_VIN } from "../helpers/cars.js";
import { connectTestClient } from "../helpers/client.js";
import { createTestDatabase } from "../helpers/db.js";
import { at, DEFAULT_NOW, fixedClock } from "../helpers/time.js";

const { corolla, golf } = CARS;

/** A valid request for the Corolla at 12:00. */
const REQUEST = {
  vin: corolla.vin,
  slotStart: "2027-01-05T12:00:00Z",
  customerName: "Anna Smith",
  customerEmail: "anna@example.com",
  customerPhone: "+14155550123",
  idempotencyKey: "key-00000001",
};

let db: DatabaseSync;
let clock: ReturnType<typeof fixedClock>;
let client: Client;
let keyCount: number;

beforeEach(async () => {
  db = createTestDatabase();
  clock = fixedClock();
  client = await connectTestClient({ db, clock });
  keyCount = 0;
});

function call(args: Record<string, unknown>) {
  return client.callTool({ name: "book_test_drive", arguments: args });
}

function textOf(result: Awaited<ReturnType<typeof call>>): string {
  const [block] = result.content;
  if (block?.type !== "text") throw new Error("Expected a text block");
  return block.text;
}

/** Books with a fresh key and expects success. */
async function book(changes: Record<string, unknown> = {}) {
  keyCount += 1;
  const result = await call({ ...REQUEST, idempotencyKey: `fresh-key-${keyCount}`, ...changes });
  expect(result.isError, textOf(result)).toBeFalsy();
  return result;
}

/** Expects an error with this code and returns its text. */
async function expectError(code: string, args: Record<string, unknown>): Promise<string> {
  const result = await call(args);
  expect(result.isError).toBe(true);
  expect(result.structuredContent).toBeUndefined();
  expect(textOf(result)).toMatch(new RegExp(`^${code}: `));
  return textOf(result);
}

function onJan5(...hours: number[]): string[] {
  return hours.map((hour) => `2027-01-05T${String(hour).padStart(2, "0")}:00:00Z`);
}

function timesIn(message: string): string[] {
  return message.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z/g) ?? [];
}

function rows(): { bookings: unknown[]; hours: unknown[] } {
  return {
    bookings: db.prepare("SELECT * FROM bookings ORDER BY id").all(),
    hours: db.prepare("SELECT * FROM booking_hours ORDER BY vin, hour_start").all(),
  };
}

function expectRowCounts(bookings: number): void {
  expect(rows().bookings).toHaveLength(bookings);
  expect(rows().hours).toHaveLength(bookings * 2);
}

function sell(vin: string): void {
  db.prepare("UPDATE cars SET sold = 1 WHERE vin = ?").run(vin);
}

describe("booking", () => {
  test("UC-4: stores one booking and returns it without customer details", async () => {
    const result = await call(REQUEST);

    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toEqual({
      bookingId: REQUEST.idempotencyKey,
      vin: corolla.vin,
      make: "Toyota",
      model: "Corolla",
      year: 2020,
      slotStart: "2027-01-05T12:00:00Z",
      slotEnd: "2027-01-05T14:00:00Z",
      createdAt: "2027-01-04T10:00:00Z",
      replayed: false,
    });
    expect(JSON.parse(textOf(result))).toEqual(result.structuredContent);
    expect(JSON.stringify(result)).not.toMatch(/Anna|Smith|anna@example\.com|14155550123/);
    expectRowCounts(1);
  });

  test("B-22: books a VIN sent in lower case with outer spaces", async () => {
    const result = await book({ vin: `  ${corolla.vin.toLowerCase()} ` });
    expect(result.structuredContent).toMatchObject({ vin: corolla.vin });
    expect(rows().bookings).toMatchObject([{ vin: corolla.vin }]);
  });

  test.each([
    ["email only", "customerPhone", { customer_email: "anna@example.com", customer_phone: null }],
    ["phone only", "customerEmail", { customer_email: null, customer_phone: "+14155550123" }],
    ["both", "", { customer_email: "anna@example.com", customer_phone: "+14155550123" }],
  ])("B-26: accepts %s", async (_name, omitted, stored) => {
    const entries = Object.entries(REQUEST).filter(([field]) => field !== omitted);
    const result = await call(Object.fromEntries(entries));
    expect(result.isError).toBeFalsy();
    expect(rows().bookings).toMatchObject([stored]);
  });

  test("reads the clock once, while holding the write lock", async () => {
    const heldLock: boolean[] = [];
    client = await connectTestClient({
      db,
      clock: () => {
        heldLock.push(db.isTransaction);
        return DEFAULT_NOW;
      },
    });
    await book();
    expect(heldLock).toEqual([true]);
  });
});

describe("overlaps", () => {
  test.each(onJan5(11, 12, 13))("O-1: %s overlaps a 12:00 booking", async (slotStart) => {
    await book();
    const before = rows();
    const message = await expectError("SLOT_TAKEN", { ...REQUEST, slotStart });
    expect(timesIn(message)).toEqual(onJan5(9, 10, 14, 15));
    expect(rows()).toEqual(before);
  });

  test.each(onJan5(10, 14))("O-2: %s only touches a 12:00 booking", async (slotStart) => {
    await book();
    await book({ slotStart });
    expectRowCounts(2);
  });

  test("O-3: 14:00 is taken when 12:00 and 15:00 are booked", async () => {
    await book();
    await book({ slotStart: "2027-01-05T15:00:00Z" });
    const slotStart = "2027-01-05T14:00:00Z";
    const message = await expectError("SLOT_TAKEN", { ...REQUEST, slotStart });
    expect(timesIn(message)).toEqual(onJan5(9, 10));
    expectRowCounts(2);
  });

  test("O-4: another car can be booked at the same time", async () => {
    await book();
    await book({ vin: golf.vin });
    expectRowCounts(2);
  });

  test("SLOT_TAKEN says so when the car has no free start left that day", async () => {
    for (const slotStart of onJan5(10, 12, 14)) await book({ slotStart });
    const message = await expectError("SLOT_TAKEN", REQUEST);
    expect(message).toContain("no free start times left");
    expect(timesIn(message)).toEqual([]);
  });

  test.each(onJan5(12, 13))(
    "UC-7: of two requests at once, 12:00 and %s, one wins",
    async (slotStart) => {
      const results = await Promise.all([
        call(REQUEST),
        call({ ...REQUEST, slotStart, idempotencyKey: "key-00000002" }),
      ]);
      const failed = results.filter((result) => result.isError);
      expect(failed.map(textOf)).toEqual([expect.stringMatching(/^SLOT_TAKEN: /)]);
      expectRowCounts(1);
    },
  );
});

describe("refused requests", () => {
  test.each([
    ["SLOT_IN_PAST", "2027-01-04T09:00:00Z", "2027-01-04T10:00:00Z"],
    ["SLOT_TOO_FAR", "2027-01-18T11:00:00Z", "2027-01-18T10:00:00Z"],
    ["INVALID_SLOT", "2027-01-05T08:00:00Z", "from 09:00 to 15:00 UTC, Monday to Friday"],
  ])("%s: refuses %s and explains why", async (code, slotStart, fact) => {
    expect(await expectError(code, { ...REQUEST, slotStart })).toContain(fact);
    expectRowCounts(0);
  });

  test("B-23, UC-8: a VIN that is not in the database", async () => {
    const message = await expectError("VIN_NOT_FOUND", { ...REQUEST, vin: UNKNOWN_VIN });
    expect(message).toContain("search_inventory");
    expectRowCounts(0);
  });

  test("B-24, UC-8: a sold car", async () => {
    await expectError("CAR_SOLD", { ...REQUEST, vin: SOLD_CAR.vin });
    expectRowCounts(0);
  });

  test("a schema error reaches the client and names the field", async () => {
    const result = await call({ ...REQUEST, slotStart: "2027-01-05" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("slotStart");
    expectRowCounts(0);
  });

  test("INTERNAL_ERROR hides the details of an unexpected failure and writes nothing", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    db.exec(`CREATE TRIGGER fail BEFORE INSERT ON booking_hours
      BEGIN SELECT RAISE(ABORT, 'secret detail'); END`);

    const message = await expectError("INTERNAL_ERROR", REQUEST);
    const logged = JSON.stringify(log.mock.calls);
    log.mockRestore();

    expect(message).toBe(
      "INTERNAL_ERROR: The request failed because of a problem in the server. Try again later.",
    );
    expect(logged).not.toMatch(/secret|Anna|anna@example\.com|14155550123/);
    expectRowCounts(0);
  });
});

/** Each request breaks two neighbouring rules; the earlier check must win. */
describe("order of checks", () => {
  test.each([
    ["SLOT_IN_PAST before INVALID_SLOT", { slotStart: "2027-01-03T15:00:00Z" }],
    ["SLOT_TOO_FAR before INVALID_SLOT", { slotStart: "2027-01-23T09:00:00Z" }],
    ["INVALID_SLOT before VIN_NOT_FOUND", { slotStart: onJan5(8)[0], vin: UNKNOWN_VIN }],
    ["INVALID_SLOT before CAR_SOLD", { slotStart: onJan5(8)[0], vin: SOLD_CAR.vin }],
  ])("%s", async (name, changes) => {
    await expectError(name.split(" ")[0] ?? "", { ...REQUEST, ...changes });
    expectRowCounts(0);
  });

  test("CAR_SOLD before SLOT_TAKEN", async () => {
    await book();
    sell(corolla.vin);
    await expectError("CAR_SOLD", REQUEST);
    expectRowCounts(1);
  });
});

describe("idempotency", () => {
  test("K-1, UC-5: the same key and data return the original booking", async () => {
    const first = await call(REQUEST);
    const before = rows();
    clock.set(DEFAULT_NOW + 60_000);
    const second = await call(REQUEST);

    expect(second.isError).toBeFalsy();
    expect(second.structuredContent).toEqual({ ...JSON.parse(textOf(first)), replayed: true });
    expect(JSON.parse(textOf(second))).toEqual(second.structuredContent);
    expect(rows()).toEqual(before);
    expectRowCounts(1);
  });

  test.each([
    ["VIN", { vin: golf.vin }],
    ["slot", { slotStart: "2027-01-05T14:00:00Z" }],
    ["name", { customerName: "Anna Jones" }],
    ["email", { customerEmail: "other@example.com" }],
    ["phone", { customerPhone: "+14155550199" }],
    ["email removed", { customerEmail: undefined }],
    ["phone removed", { customerPhone: undefined }],
  ])("K-2, UC-6: the same key with a different %s is refused", async (_name, changes) => {
    await call(REQUEST);
    const before = rows();
    const message = await expectError("IDEMPOTENCY_KEY_REUSED", { ...REQUEST, ...changes });
    expect(message).toContain("new key");
    expect(rows()).toEqual(before);
    expectRowCounts(1);
  });

  test("K-3: data that is equal after normalisation is a replay", async () => {
    await call(REQUEST);
    const result = await call({
      ...REQUEST,
      vin: corolla.vin.toLowerCase(),
      customerName: "  Anna Smith ",
      customerEmail: "Anna@Example.com",
    });
    expect(result.structuredContent).toMatchObject({ replayed: true });
    expectRowCounts(1);
  });

  test("K-4: a new key for the same car, slot and customer is SLOT_TAKEN", async () => {
    await call(REQUEST);
    await expectError("SLOT_TAKEN", { ...REQUEST, idempotencyKey: "key-00000002" });
    expectRowCounts(1);
  });

  test("K-5: a retry after the slot has started is a replay", async () => {
    await call(REQUEST);
    clock.set(at("2027-01-05T12:00:00Z"));
    const result = await call(REQUEST);
    expect(result.structuredContent).toMatchObject({
      replayed: true,
      createdAt: "2027-01-04T10:00:00Z",
    });
    expectRowCounts(1);
  });

  test("K-6: a retry after the car was sold is a replay", async () => {
    await call(REQUEST);
    sell(corolla.vin);
    const result = await call(REQUEST);
    expect(result.structuredContent).toMatchObject({ replayed: true });
    expectRowCounts(1);
  });

  test("K-7: a key whose request failed can be used again", async () => {
    await book();
    await expectError("SLOT_TAKEN", REQUEST);
    const result = await call({ ...REQUEST, slotStart: "2027-01-05T14:00:00Z" });
    expect(result.structuredContent).toMatchObject({
      bookingId: REQUEST.idempotencyKey,
      replayed: false,
    });
    expectRowCounts(2);
  });

  test("order of checks: a reused key is reported before a past slot", async () => {
    await call(REQUEST);
    const slotStart = "2027-01-04T09:00:00Z";
    await expectError("IDEMPOTENCY_KEY_REUSED", { ...REQUEST, slotStart });
    expectRowCounts(1);
  });

  test("order of checks: a schema error is reported before a reused key", async () => {
    await call(REQUEST);
    const result = await call({ ...REQUEST, slotStart: "2027-01-05" });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("slotStart");
    expect(textOf(result)).not.toContain("IDEMPOTENCY_KEY_REUSED");
  });
});
