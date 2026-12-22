import { beforeEach, describe, expect, test } from "vitest";
import { CARS, UNKNOWN_VIN } from "../../helpers/cars.js";
import { createTestDatabase } from "../../helpers/db.js";
import { at } from "../../helpers/time.js";

const { vin } = CARS.corolla;
let db: ReturnType<typeof createTestDatabase>;

function insertBooking(id: string, bookedVin = vin, email: string | null = "a@example.com") {
  db.prepare(
    `INSERT INTO bookings (id, vin, slot_start, customer_name, customer_email, created_at)
     VALUES (?, ?, 0, 'Anna', ?, 0)`,
  ).run(id, bookedVin, email);
}

function insertHour(bookingId: string, hour: string) {
  db.prepare("INSERT INTO booking_hours (booking_id, vin, hour_start) VALUES (?, ?, ?)").run(
    bookingId,
    vin,
    at(hour),
  );
}

describe("database schema", () => {
  beforeEach(() => {
    db = createTestDatabase();
  });

  test("rejects a second booking with the same id", () => {
    insertBooking("booking-1");
    expect(() => insertBooking("booking-1")).toThrow(/UNIQUE/);
  });

  test("rejects the same car in the same hour, but allows it on another day", () => {
    insertBooking("booking-1");
    insertBooking("booking-2");
    insertHour("booking-1", "2027-01-05T12:00:00Z");
    expect(() => insertHour("booking-2", "2027-01-05T12:00:00Z")).toThrow(/UNIQUE/);
    expect(() => insertHour("booking-2", "2027-01-06T12:00:00Z")).not.toThrow();
  });

  test("rejects a booking for an unknown VIN", () => {
    expect(() => insertBooking("booking-1", UNKNOWN_VIN)).toThrow(/FOREIGN KEY/);
  });

  test("rejects a booking without an email or phone", () => {
    expect(() => insertBooking("booking-1", vin, null)).toThrow(/CHECK/);
  });
});
