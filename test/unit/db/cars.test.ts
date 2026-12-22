import { beforeEach, describe, expect, test } from "vitest";
import type { CarFilters, Repository } from "../../../src/contracts/repository.js";
import { createRepository } from "../../../src/db/repository.js";
import { CARS, SOLD_CAR, UNKNOWN_VIN } from "../../helpers/cars.js";
import { createTestDatabase, insertCar } from "../../helpers/db.js";

const { corolla, rav4, golf, model3, f150, mustang } = CARS;
let db: ReturnType<typeof createTestDatabase>;
let repository: Repository;

beforeEach(() => {
  db = createTestDatabase();
  repository = createRepository(db);
});

describe("searchCars", () => {
  test("returns every unsold car, cheapest first, when there are no filters", () => {
    expect(repository.searchCars({})).toEqual([golf, corolla, mustang, rav4, model3, f150]);
  });

  test("sorts cars with the same price by VIN", () => {
    const later = { ...golf, vin: "ZZZ00000000000001" };
    const earlier = { ...golf, vin: "11100000000000001" };
    insertCar(db, later);
    insertCar(db, earlier);
    expect(repository.searchCars({ priceMax: golf.price })).toEqual([earlier, golf, later]);
  });

  test.each<[string, CarFilters, object[]]>([
    ["make", { make: "Ford" }, [mustang, f150]],
    ["model", { model: "Golf" }, [golf]],
    ["yearMin, inclusive", { yearMin: 2022 }, [rav4, model3]],
    ["yearMax, inclusive", { yearMax: 2019 }, [golf, mustang]],
    ["bodyType", { bodyType: "sedan" }, [corolla, model3]],
    ["fuelType", { fuelType: "petrol" }, [corolla, mustang, f150]],
    ["B-4: yearMin equal to yearMax", { yearMin: 2020, yearMax: 2020 }, [corolla]],
    ["B-7: priceMax equal to a price", { priceMax: 18_000 }, [golf, corolla]],
    ["B-7: priceMax 1 USD below a price", { priceMax: 17_999 }, [golf]],
    ["B-9: make in lower case", { make: "toyota" }, [corolla, rav4]],
    ["B-9: model in another case", { model: "rav4" }, [rav4]],
    ["B-11: SQL injection in make", { make: "' OR 1=1 --" }, []],
    ["B-11: SQL injection in model", { model: "' OR 1=1 --" }, []],
    ["B-11: wildcard in make", { make: "%" }, []],
    ["B-13: only a sold car matches", { make: SOLD_CAR.make }, []],
    ["part of a name does not match", { make: "Toy" }, []],
    ["undefined filters are ignored", { make: undefined, model: "Golf" }, [golf]],
  ])("filters by %s", (_name, filters, expected) => {
    expect(repository.searchCars(filters)).toEqual(expected);
  });

  test("combines all filters with AND", () => {
    const all: CarFilters = {
      make: "Toyota",
      model: "RAV4",
      yearMin: 2022,
      yearMax: 2022,
      priceMax: 31_000,
      bodyType: "suv",
      fuelType: "hybrid",
    };
    expect(repository.searchCars(all)).toEqual([rav4]);

    const mismatches: CarFilters[] = [
      { make: "Ford" },
      { model: "Corolla" },
      { yearMin: 2023, yearMax: 2024 },
      { yearMin: 2020, yearMax: 2021 },
      { priceMax: 30_999 },
      { bodyType: "sedan" },
      { fuelType: "petrol" },
    ];
    for (const mismatch of mismatches) {
      expect(repository.searchCars({ ...all, ...mismatch }), JSON.stringify(mismatch)).toEqual([]);
    }
  });
});

describe("findCar", () => {
  test("finds a car for sale", () => {
    expect(repository.findCar(corolla.vin)).toEqual({ car: corolla, sold: false });
  });

  test("finds a sold car and marks it as sold", () => {
    expect(repository.findCar(SOLD_CAR.vin)).toEqual({ car: SOLD_CAR, sold: true });
  });

  test("returns null for an unknown VIN", () => {
    expect(repository.findCar(UNKNOWN_VIN)).toBeNull();
  });
});
