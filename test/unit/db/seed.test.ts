import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { describe, expect, test } from "vitest";
import { BODY_TYPES, type Car, FUEL_TYPES } from "../../../src/contracts/types.js";
import { openDatabase } from "../../../src/db/open.js";
import { seedIfEmpty } from "../../../src/db/seed.js";
import { CARS } from "../../helpers/cars.js";
import { insertCar } from "../../helpers/db.js";

function readCars(db: DatabaseSync) {
  return db
    .prepare("SELECT *, body_type AS bodyType, fuel_type AS fuelType FROM cars ORDER BY vin")
    .all() as unknown as (Car & { sold: number })[];
}

/** Starts a process that says "ready" and then seeds. Uses the build that `npm test` makes first. */
function startSeedProcess(path: string) {
  const build = new URL("../../../dist/db/", import.meta.url);
  const script = `
    import { openDatabase } from ${JSON.stringify(new URL("open.js", build).href)};
    import { seedIfEmpty } from ${JSON.stringify(new URL("seed.js", build).href)};
    const db = openDatabase(${JSON.stringify(path)});
    process.stdout.write("ready", () => seedIfEmpty(db));
  `;
  const child = spawn(process.execPath, ["--input-type=module", "--eval", script], {
    stdio: ["ignore", "pipe", "inherit"],
  });
  return { ready: once(child.stdout, "data"), exited: once(child, "exit") };
}

describe("seedIfEmpty", () => {
  test("adds about 30 cars, 4 of them sold", () => {
    const db = openDatabase(":memory:");
    seedIfEmpty(db);
    const cars = readCars(db);
    expect(cars).toHaveLength(30);
    expect(cars.filter((car) => car.sold === 1)).toHaveLength(4);
  });

  test("uses well-formed VINs, ASCII names and known types", () => {
    const db = openDatabase(":memory:");
    seedIfEmpty(db);
    const cars = readCars(db);
    for (const car of cars) {
      expect(car.vin).toMatch(/^[A-HJ-NPR-Z0-9]{17}$/);
      expect(car.make + car.model).toMatch(/^[ -~]+$/);
    }
    expect(new Set(cars.map((car) => car.bodyType))).toEqual(new Set(BODY_TYPES));
    expect(new Set(cars.map((car) => car.fuelType))).toEqual(new Set(FUEL_TYPES));
  });

  test("does nothing on the second call", () => {
    const db = openDatabase(":memory:");
    seedIfEmpty(db);
    const before = readCars(db);
    seedIfEmpty(db);
    expect(readCars(db)).toEqual(before);
  });

  test("does nothing when any car exists", () => {
    const db = openDatabase(":memory:");
    insertCar(db, CARS.corolla);
    seedIfEmpty(db);
    expect(readCars(db)).toHaveLength(1);
  });

  test("seeds once when two processes start on the same new file", async () => {
    const directory = mkdtempSync(join(tmpdir(), "car-dealer-"));
    const path = join(directory, "test.db");
    const db = openDatabase(path);
    try {
      // Holding the write lock until both are ready makes them compete for it.
      db.exec("BEGIN IMMEDIATE");
      const processes = [startSeedProcess(path), startSeedProcess(path)];
      await Promise.all(processes.map((process) => process.ready));
      db.exec("COMMIT");
      const exits = await Promise.all(processes.map((process) => process.exited));
      expect(exits.map(([code]) => code)).toEqual([0, 0]);
      expect(readCars(db)).toHaveLength(30);
    } finally {
      db.close();
      rmSync(directory, { recursive: true });
    }
  });
});
