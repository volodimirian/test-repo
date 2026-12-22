import type { DatabaseSync } from "node:sqlite";
import type { BodyType, FuelType } from "../contracts/types.js";
import { createRepository } from "./repository.js";

type SeedCar = [
  vin: string,
  make: string,
  model: string,
  year: number,
  price: number,
  bodyType: BodyType,
  fuelType: FuelType,
];

// Invented cars. VINs are fixed, so that the examples in the README keep working.
const CARS_FOR_SALE: SeedCar[] = [
  ["JTDEPMAE5MJ000001", "Toyota", "Corolla", 2021, 19_500, "sedan", "hybrid"],
  ["JTDBR32E7J0000002", "Toyota", "Corolla", 2018, 14_200, "sedan", "petrol"],
  ["JTMRWRFV2ND000003", "Toyota", "RAV4", 2022, 29_800, "suv", "hybrid"],
  ["2HGFC2F54KH000004", "Honda", "Civic", 2019, 16_900, "sedan", "petrol"],
  ["7FARW2H88LE000005", "Honda", "CR-V", 2020, 24_500, "suv", "petrol"],
  ["5FNRL6H71MB000006", "Honda", "Odyssey", 2021, 32_400, "van", "petrol"],
  ["WVWZZZCD3PW000008", "Volkswagen", "Golf", 2023, 26_700, "hatchback", "petrol"],
  ["WVGZZZ5N6LW000009", "Volkswagen", "Tiguan", 2020, 25_900, "suv", "diesel"],
  ["WV2ZZZ7H0KH000010", "Volkswagen", "Multivan", 2019, 34_900, "van", "diesel"],
  ["5YJ3E1EAXNF000011", "Tesla", "Model 3", 2022, 28_900, "sedan", "electric"],
  ["7SAYGDEE2PA000012", "Tesla", "Model Y", 2023, 37_500, "suv", "electric"],
  ["1FTFW1E55MF000013", "Ford", "F-150", 2021, 41_200, "pickup", "petrol"],
  ["1FTVW1EL7PW000014", "Ford", "F-150 Lightning", 2023, 52_800, "pickup", "electric"],
  ["1FA6P8CF4K5000015", "Ford", "Mustang", 2019, 27_400, "coupe", "petrol"],
  ["WBA5R1C51LA000017", "BMW", "3 Series", 2020, 28_300, "sedan", "petrol"],
  ["WBA33AZ09PC000019", "BMW", "4 Series", 2023, 49_900, "convertible", "petrol"],
  ["WAUZZZF43KA000020", "Audi", "A4", 2019, 23_700, "wagon", "diesel"],
  ["WAUZZZF50MA000021", "Audi", "A5", 2021, 36_800, "coupe", "petrol"],
  ["W1KZF8DB5NA000022", "Mercedes-Benz", "E-Class", 2022, 46_500, "sedan", "diesel"],
  ["KM8K53AG2NU000023", "Hyundai", "Kona", 2022, 24_900, "suv", "electric"],
  ["KMHC75LC7KU000024", "Hyundai", "Ioniq", 2019, 15_600, "hatchback", "hybrid"],
  ["KNDCB3LC4L5000025", "Kia", "Niro", 2020, 19_900, "suv", "hybrid"],
  ["1N4AZ1CP8JC000026", "Nissan", "Leaf", 2018, 11_300, "hatchback", "electric"],
  ["JM3KFBCM6K0000028", "Mazda", "CX-5", 2019, 21_400, "suv", "petrol"],
  ["YV1ZWA8V9M2000029", "Volvo", "V60", 2021, 31_900, "wagon", "hybrid"],
  ["TMBJJ7NE3G0000030", "Skoda", "Octavia", 2016, 9_800, "wagon", "diesel"],
];

const SOLD_CARS: SeedCar[] = [
  ["WVWZZZ1K9JW000007", "Volkswagen", "Golf", 2018, 13_800, "hatchback", "diesel"],
  ["1FATP8UH8L5000016", "Ford", "Mustang", 2020, 29_600, "convertible", "petrol"],
  ["WBA6N7106MA000018", "BMW", "3 Series", 2021, 33_600, "wagon", "diesel"],
  ["JM1NDAM71H0000027", "Mazda", "MX-5", 2017, 18_700, "convertible", "petrol"],
];

/**
 * Fills an empty database with cars. The check runs inside the write transaction, so when two
 * server processes start on the same new file, the second one waits and then finds the cars.
 */
export function seedIfEmpty(db: DatabaseSync): void {
  createRepository(db).transaction(() => {
    if (db.prepare("SELECT 1 FROM cars LIMIT 1").get()) return;
    const insertCar = db.prepare(`
      INSERT INTO cars (vin, make, model, year, price, body_type, fuel_type, sold)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const car of CARS_FOR_SALE) insertCar.run(...car, 0);
    for (const car of SOLD_CARS) insertCar.run(...car, 1);
  });
}
