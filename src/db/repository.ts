import type { DatabaseSync } from "node:sqlite";
import type { Repository } from "../contracts/repository.js";
import type { Booking, Car, Timestamp } from "../contracts/types.js";

const DAY_MS = 24 * 60 * 60 * 1000;

const CAR_COLUMNS =
  "vin, make, model, year, price, body_type AS bodyType, fuel_type AS fuelType, sold";

/** A row selected with `CAR_COLUMNS`. SQLite has no boolean type, so `sold` is 0 or 1. */
type CarRow = Car & { sold: 0 | 1 };

function toCar({ sold: _sold, ...car }: CarRow): Car {
  return car;
}

export function createRepository(db: DatabaseSync): Repository {
  // A filter that is not set is bound as NULL, which turns its condition off.
  // `make` and `model` ignore case because their columns are COLLATE NOCASE.
  const searchCars = db.prepare(`
    SELECT ${CAR_COLUMNS} FROM cars
    WHERE sold = 0
      AND (:make IS NULL OR make = :make)
      AND (:model IS NULL OR model = :model)
      AND (:yearMin IS NULL OR year >= :yearMin)
      AND (:yearMax IS NULL OR year <= :yearMax)
      AND (:priceMax IS NULL OR price <= :priceMax)
      AND (:bodyType IS NULL OR body_type = :bodyType)
      AND (:fuelType IS NULL OR fuel_type = :fuelType)
      AND NOT EXISTS (
        SELECT 1 FROM booking_hours
        WHERE booking_hours.vin = cars.vin
          AND hour_start IN (SELECT value FROM json_each(:freeDuring))
      )
    ORDER BY price, vin
  `);
  const findCar = db.prepare(`SELECT ${CAR_COLUMNS} FROM cars WHERE vin = ?`);
  const busyHours = db.prepare(`
    SELECT vin, hour_start AS hourStart FROM booking_hours
    WHERE hour_start >= ? AND hour_start < ?
  `);
  const findBooking = db.prepare(`
    SELECT id, vin, slot_start AS slotStart, customer_name AS customerName,
      customer_email AS customerEmail, customer_phone AS customerPhone, created_at AS createdAt
    FROM bookings WHERE id = ?
  `);
  const insertBooking = db.prepare(`
    INSERT INTO bookings
      (id, vin, slot_start, customer_name, customer_email, customer_phone, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  // Only a taken hour is skipped, which shows as 0 changes. Any other violation still throws.
  const insertHour = db.prepare(`
    INSERT INTO booking_hours (booking_id, vin, hour_start) VALUES (?, ?, ?)
    ON CONFLICT (vin, hour_start) DO NOTHING
  `);

  return {
    searchCars(filters, freeDuring = []) {
      const rows = searchCars.all({
        make: filters.make ?? null,
        model: filters.model ?? null,
        yearMin: filters.yearMin ?? null,
        yearMax: filters.yearMax ?? null,
        priceMax: filters.priceMax ?? null,
        bodyType: filters.bodyType ?? null,
        fuelType: filters.fuelType ?? null,
        freeDuring: JSON.stringify(freeDuring),
      });
      return (rows as unknown as CarRow[]).map(toCar);
    },

    findCar(vin) {
      const row = findCar.get(vin) as CarRow | undefined;
      return row ? { car: toCar(row), sold: row.sold === 1 } : null;
    },

    busyHoursOn(day) {
      const rows = busyHours.all(day, day + DAY_MS) as { vin: string; hourStart: Timestamp }[];
      const hoursByVin = new Map<string, Set<Timestamp>>();
      for (const { vin, hourStart } of rows) {
        const hours = hoursByVin.get(vin) ?? new Set();
        hoursByVin.set(vin, hours.add(hourStart));
      }
      return hoursByVin;
    },

    findBooking(id) {
      const row = findBooking.get(id) as Booking | undefined;
      return row ? { ...row } : null;
    },

    insertBooking(booking, hours) {
      insertBooking.run(
        booking.id,
        booking.vin,
        booking.slotStart,
        booking.customerName,
        booking.customerEmail,
        booking.customerPhone,
        booking.createdAt,
      );
      for (const hour of hours) {
        const { changes } = insertHour.run(booking.id, booking.vin, hour);
        if (changes === 0) return "hour_taken";
      }
      return "inserted";
    },

    transaction(work) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = work();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        // SQLite ends the transaction itself after some errors, such as a full disk.
        if (db.isTransaction) db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
