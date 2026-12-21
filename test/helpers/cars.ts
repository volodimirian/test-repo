import type { Car } from "../../src/contracts/types.js";

const corolla: Car = {
  vin: "JTDBR32E720000001",
  make: "Toyota",
  model: "Corolla",
  year: 2020,
  price: 18_000,
  bodyType: "sedan",
  fuelType: "petrol",
};

/** Six cars for sale (one more than the default search limit) and one sold car. */
export const CARS = {
  corolla,
  rav4: {
    ...corolla,
    vin: "JTMRWRFV700000002",
    model: "RAV4",
    year: 2022,
    price: 31_000,
    bodyType: "suv",
    fuelType: "hybrid",
  },
  golf: {
    ...corolla,
    vin: "WVWZZZ1KZ00000003",
    make: "Volkswagen",
    model: "Golf",
    year: 2019,
    price: 15_500,
    bodyType: "hatchback",
    fuelType: "diesel",
  },
  model3: {
    ...corolla,
    vin: "5YJ3E1EA000000004",
    make: "Tesla",
    model: "Model 3",
    year: 2023,
    price: 35_000,
    fuelType: "electric",
  },
  f150: {
    ...corolla,
    vin: "1FTFW1E5000000005",
    make: "Ford",
    model: "F-150",
    year: 2021,
    price: 42_000,
    bodyType: "pickup",
  },
  mustang: {
    ...corolla,
    vin: "1FA6P8CF000000006",
    make: "Ford",
    model: "Mustang",
    year: 2018,
    price: 27_000,
    bodyType: "coupe",
  },
} satisfies Record<string, Car>;

export const SOLD_CAR: Car = {
  ...corolla,
  vin: "WBA8E9G5000000007",
  make: "BMW",
  model: "320i",
  year: 2017,
  price: 16_000,
};

/** A well-formed VIN that is in no fixture. */
export const UNKNOWN_VIN = "ZZZZZZZZZZZZZZZZZ";
