import type { DatabaseSync } from "node:sqlite";
import type { Car } from "../../src/contracts/types.js";
import { openDatabase } from "../../src/db/open.js";
import { CARS, SOLD_CAR } from "./cars.js";

export function insertCar(db: DatabaseSync, car: Car, sold = false): void {
  db.prepare(
    `INSERT INTO cars (vin, make, model, year, price, body_type, fuel_type, sold)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    car.vin,
    car.make,
    car.model,
    car.year,
    car.price,
    car.bodyType,
    car.fuelType,
    sold ? 1 : 0,
  );
}

/** A fresh in-memory database holding the fixture cars. */
export function createTestDatabase(): DatabaseSync {
  const db = openDatabase(":memory:");
  for (const car of Object.values(CARS)) insertCar(db, car);
  insertCar(db, SOLD_CAR, true);
  return db;
}
