import { beforeEach, describe, expect, test } from "vitest";
import type { Repository } from "../../../src/contracts/repository.js";
import type { Booking } from "../../../src/contracts/types.js";
import { createRepository } from "../../../src/db/repository.js";
import { CARS, UNKNOWN_VIN } from "../../helpers/cars.js";
import { createTestDatabase } from "../../helpers/db.js";
import { at } from "../../helpers/time.js";
import { booking, NOON, ONE_PM, THREE_PM, TWO_PM } from "./booking-fixture.js";

const { golf } = CARS;
let db: ReturnType<typeof createTestDatabase>;
let repository: Repository;

function countRows(table: "bookings" | "booking_hours"): unknown {
  return db.prepare(`SELECT count(*) AS count FROM ${table}`).get()?.count;
}

beforeEach(() => {
  db = createTestDatabase();
  repository = createRepository(db);
});

describe("insertBooking and findBooking", () => {
  test.each<[string, Partial<Booking>]>([
    ["email and phone", {}],
    ["email only", { customerPhone: null }],
    ["phone only", { customerEmail: null }],
  ])("B-26: stores and returns a booking with %s", (_name, contact) => {
    const stored = { ...booking, ...contact };
    expect(repository.insertBooking(stored, [NOON, ONE_PM])).toBe("inserted");
    expect(repository.findBooking(stored.id)).toEqual(stored);
    expect(countRows("booking_hours")).toBe(2);
  });

  test("returns null for an unknown id", () => {
    expect(repository.findBooking("unknown")).toBeNull();
  });

  test.each([
    ["the first hour", [ONE_PM, TWO_PM]],
    ["the second hour", [at("2027-01-05T11:00:00Z"), NOON]],
  ])("O-1: reports a taken hour when %s is booked, and rollback leaves no rows", (_name, hours) => {
    repository.insertBooking(booking, [NOON, ONE_PM]);
    const taken = new Error("slot taken");

    expect(() =>
      repository.transaction(() => {
        expect(repository.insertBooking({ ...booking, id: "booking-2" }, hours)).toBe("hour_taken");
        throw taken;
      }),
    ).toThrow(taken);

    expect(repository.findBooking("booking-2")).toBeNull();
    expect(countRows("bookings")).toBe(1);
    expect(countRows("booking_hours")).toBe(2);
  });

  test("O-2: accepts a booking that only touches another", () => {
    repository.insertBooking(booking, [NOON, ONE_PM]);
    const next = { ...booking, id: "booking-2", slotStart: TWO_PM };
    expect(repository.insertBooking(next, [TWO_PM, THREE_PM])).toBe("inserted");
  });

  test("O-4: accepts the same hours for another car", () => {
    repository.insertBooking(booking, [NOON, ONE_PM]);
    const other = { ...booking, id: "booking-2", vin: golf.vin };
    expect(repository.insertBooking(other, [NOON, ONE_PM])).toBe("inserted");
  });

  test("throws for a duplicate id and keeps the original", () => {
    repository.insertBooking(booking, [NOON, ONE_PM]);
    const duplicate = { ...booking, customerName: "Bob", slotStart: TWO_PM };
    expect(() => repository.insertBooking(duplicate, [TWO_PM, THREE_PM])).toThrow(/bookings\.id/);
    expect(repository.findBooking(booking.id)).toEqual(booking);
  });

  test("throws for an unknown VIN", () => {
    const unknown = { ...booking, vin: UNKNOWN_VIN };
    expect(() => repository.insertBooking(unknown, [NOON, ONE_PM])).toThrow(/FOREIGN KEY/);
  });
});
