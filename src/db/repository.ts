import type { DatabaseSync } from "node:sqlite";
import type { Repository } from "../contracts/repository.js";
import type { Car } from "../contracts/types.js";

function notImplemented(): never {
  throw new Error("Not implemented: step 1, agent B");
}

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

    busyHoursOn: notImplemented,
    findBooking: notImplemented,
    insertBooking: notImplemented,
    transaction: notImplemented,
  };
}
