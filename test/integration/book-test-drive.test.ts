import type { DatabaseSync } from "node:sqlite";
import type { Client } from "@modelcontextprotocol/client";
import { beforeEach, describe, expect, test } from "vitest";
import { CARS } from "../helpers/cars.js";
import { connectTestClient } from "../helpers/client.js";
import { createTestDatabase } from "../helpers/db.js";
import { DEFAULT_NOW, fixedClock } from "../helpers/time.js";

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
