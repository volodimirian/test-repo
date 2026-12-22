import { beforeEach, describe, expect, test } from "vitest";
import type { Repository } from "../../../src/contracts/repository.js";
import { createRepository } from "../../../src/db/repository.js";
import { CARS } from "../../helpers/cars.js";
import { createTestDatabase } from "../../helpers/db.js";
import { at } from "../../helpers/time.js";
import { booking, NOON, ONE_PM, THREE_PM, TWO_PM } from "./booking-fixture.js";

const { corolla, golf } = CARS;
let repository: Repository;

beforeEach(() => {
  repository = createRepository(createTestDatabase());
});

describe("searchCars with freeDuring", () => {
  const isFound = (freeDuring?: number[]) =>
    repository.searchCars({ model: "Corolla" }, freeDuring).length === 1;

  beforeEach(() => {
    repository.insertBooking(booking, [NOON, ONE_PM]);
  });

  test("B-14: hides a car booked in any of the hours", () => {
    expect(isFound([at("2027-01-05T11:00:00Z"), NOON])).toBe(false);
    expect(isFound([NOON, ONE_PM])).toBe(false);
    expect(isFound([ONE_PM, TWO_PM])).toBe(false);
  });

  test("B-14: shows the car when no hour is booked or no time is given", () => {
    expect(isFound([TWO_PM, THREE_PM])).toBe(true);
    expect(isFound([at("2027-01-06T12:00:00Z"), at("2027-01-06T13:00:00Z")])).toBe(true);
    expect(isFound([])).toBe(true);
    expect(isFound()).toBe(true);
  });

  test("keeps the other cars", () => {
    const found = repository.searchCars({}, [NOON, ONE_PM]);
    expect(found).toHaveLength(Object.keys(CARS).length - 1);
    expect(found).not.toContainEqual(corolla);
  });
});

describe("busyHoursOn", () => {
  const DAY = at("2027-01-05T00:00:00Z");

  test("returns an empty map when nothing is booked", () => {
    expect(repository.busyHoursOn(DAY)).toEqual(new Map());
  });

  test("groups the booked hours by VIN", () => {
    repository.insertBooking(booking, [NOON, ONE_PM]);
    repository.insertBooking({ ...booking, id: "booking-2" }, [TWO_PM, THREE_PM]);
    repository.insertBooking({ ...booking, id: "booking-3", vin: golf.vin }, [ONE_PM, TWO_PM]);
    expect(repository.busyHoursOn(DAY)).toEqual(
      new Map([
        [corolla.vin, new Set([NOON, ONE_PM, TWO_PM, THREE_PM])],
        [golf.vin, new Set([ONE_PM, TWO_PM])],
      ]),
    );
  });

  test("includes 00:00 and 23:00 of the day, but no hour of the days around it", () => {
    const first = DAY;
    const last = at("2027-01-05T23:00:00Z");
    const dayBefore = at("2027-01-04T23:00:00Z");
    const dayAfter = at("2027-01-06T00:00:00Z");
    repository.insertBooking(booking, [dayBefore, first, last, dayAfter]);
    expect(repository.busyHoursOn(DAY)).toEqual(new Map([[corolla.vin, new Set([first, last])]]));
  });
});
