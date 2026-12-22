import { describe, expect, test } from "vitest";
import { searchInventoryInput } from "../../../src/tools/search-inventory.schema.js";
import { at } from "../../helpers/time.js";
import { invalidFields } from "./schema-helpers.js";

const parse = (input: unknown) => searchInventoryInput.parse(input);
const fieldsRejectedIn = (input: unknown) => invalidFields(searchInventoryInput, input);

test("no arguments: every filter is optional and the limit is 5", () => {
  expect(parse({})).toEqual({ limit: 5 });
});

describe("availableAt and availableOn", () => {
  test("are converted to timestamps", () => {
    expect(parse({ availableAt: "2027-01-05T14:00:00Z" }).availableAt).toBe(1_799_157_600_000);
    expect(parse({ availableOn: "2027-01-05" }).availableOn).toBe(at("2027-01-05T00:00:00Z"));
  });

  test.each([
    ["S-12", "2027-01-05T11:00:00+02:00"],
    ["S-13", "2027-01-05"],
    ["S-13", "2027-01-05T09:00:00"],
    ["S-14", "2027-02-29T09:00:00Z"],
    ["milliseconds", "2027-01-05T14:00:00.000Z"],
  ])("%s: rejects availableAt %s", (_id, availableAt) => {
    expect(fieldsRejectedIn({ availableAt })).toEqual(["availableAt"]);
  });

  test("O-12: rejects availableOn together with availableAt", () => {
    const input = { availableOn: "2027-01-05", availableAt: "2027-01-05T14:00:00Z" };
    expect(fieldsRejectedIn(input)).toEqual(["availableOn"]);
  });

  test("O-12: rejects a day that does not exist", () => {
    expect(fieldsRejectedIn({ availableOn: "2027-02-29" })).toEqual(["availableOn"]);
  });
});

describe("limit", () => {
  test.each([1, 25])("B-2: accepts %j", (limit) => {
    expect(parse({ limit }).limit).toBe(limit);
  });

  test.each([0, 26, -1, 2.5, "5"])("B-3: rejects %j", (limit) => {
    expect(fieldsRejectedIn({ limit })).toEqual(["limit"]);
  });
});

describe("yearMin and yearMax", () => {
  test("B-4: accepts the same year for both", () => {
    expect(parse({ yearMin: 2020, yearMax: 2020 })).toMatchObject({ yearMin: 2020, yearMax: 2020 });
  });

  test("B-5: rejects yearMin later than yearMax", () => {
    expect(fieldsRejectedIn({ yearMin: 2021, yearMax: 2020 })).toEqual(["yearMin"]);
  });

  describe.each(["yearMin", "yearMax"] as const)("%s", (field) => {
    test.each([1980, 2100])("B-6: accepts %i", (year) => {
      expect(parse({ [field]: year })[field]).toBe(year);
    });

    test.each([1979, 2101])("B-6: rejects %i", (year) => {
      expect(fieldsRejectedIn({ [field]: year })).toEqual([field]);
    });
  });
});

describe("priceMax", () => {
  test.each([1, 10_000_000])("B-8: accepts %i", (priceMax) => {
    expect(parse({ priceMax }).priceMax).toBe(priceMax);
  });

  test.each([0, 10_000_001])("B-8: rejects %i", (priceMax) => {
    expect(fieldsRejectedIn({ priceMax })).toEqual(["priceMax"]);
  });
});

describe.each(["make", "model"] as const)("%s", (field) => {
  test("is trimmed before its length is checked", () => {
    expect(parse({ [field]: " Toyota " })[field]).toBe("Toyota");
    expect(parse({ [field]: ` ${"a".repeat(50)} ` })[field]).toBe("a".repeat(50));
  });

  test.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["51 characters", "a".repeat(51)],
  ])("B-10: rejects %s", (_case, value) => {
    expect(fieldsRejectedIn({ [field]: value })).toEqual([field]);
  });
});

describe("B-12: unknown values and fields", () => {
  test("rejects an unknown bodyType or fuelType", () => {
    expect(fieldsRejectedIn({ bodyType: "spaceship" })).toEqual(["bodyType"]);
    expect(fieldsRejectedIn({ fuelType: "steam" })).toEqual(["fuelType"]);
  });

  test("rejects an unknown field and names it", () => {
    expect(fieldsRejectedIn({ colour: "red" })).toEqual(["colour"]);
  });
});
