import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { Car } from "../../src/contracts/types.js";
import { createRepository } from "../../src/db/repository.js";
import { slotRules } from "../../src/domain/slots.js";
import type { SearchInventoryOutput } from "../../src/tools/search-inventory.schema.js";
import { CARS, SOLD_CAR } from "../helpers/cars.js";
import { connectTestClient } from "../helpers/client.js";
import { createTestDatabase, insertCar } from "../helpers/db.js";
import { at, DEFAULT_NOW, fixedClock } from "../helpers/time.js";

let db: DatabaseSync;

beforeEach(() => {
  db = createTestDatabase();
});

async function callSearch(args: Record<string, unknown>, now = DEFAULT_NOW) {
  const client = await connectTestClient({ db, clock: fixedClock(now) });
  return client.callTool({ name: "search_inventory", arguments: args });
}

async function search(
  args: Record<string, unknown> = {},
  now = DEFAULT_NOW,
): Promise<SearchInventoryOutput> {
  const result = await callSearch(args, now);
  expect(result.isError, JSON.stringify(result.content)).toBeFalsy();
  return result.structuredContent as SearchInventoryOutput;
}

async function searchError(args: Record<string, unknown>, now = DEFAULT_NOW): Promise<string> {
  const result = await callSearch(args, now);
  expect(result.isError).toBe(true);
  const [content] = result.content;
  if (content?.type !== "text") throw new Error("Expected a text error");
  return content.text;
}

/** Books the car directly in the database, once per start time. */
function book(car: Car, ...starts: string[]): void {
  const repository = createRepository(db);
  for (const start of starts) {
    const slotStart = at(start);
    const booking = {
      id: `${car.vin}-${start}`,
      vin: car.vin,
      slotStart,
      customerName: "Anna Smith",
      customerEmail: "anna@example.com",
      customerPhone: null,
      createdAt: DEFAULT_NOW,
    };
    expect(repository.insertBooking(booking, slotRules.hoursOf(slotStart))).toBe("inserted");
  }
}

const vinsOf = ({ cars }: SearchInventoryOutput) => cars.map((car) => car.vin);

describe("filters", () => {
  test("UC-1: finds SUVs up to 30,000 USD", async () => {
    const cheapSuv = { ...CARS.rav4, vin: "JTMRWRFV700000008", price: 29_000 };
    insertCar(db, cheapSuv);

    expect(await search({ bodyType: "suv", priceMax: 30_000 })).toEqual({
      cars: [cheapSuv],
      total: 1,
    });
  });

  test("UC-3: no match is an empty list, not an error", async () => {
    expect(await search({ make: "Toyota", fuelType: "electric" })).toEqual({ cars: [], total: 0 });
  });

  test("B-1: without arguments returns the 5 cheapest cars and counts all", async () => {
    const { golf, corolla, mustang, rav4, model3 } = CARS;
    expect(await search()).toEqual({ cars: [golf, corolla, mustang, rav4, model3], total: 6 });
  });

  test.each([
    { limit: 1, returned: 1 },
    { limit: 25, returned: 6 },
  ])("B-2: limit $limit is accepted", async ({ limit, returned }) => {
    const result = await search({ limit });
    expect(result.cars).toHaveLength(returned);
    expect(result.total).toBe(6);
  });

  test("B-4: equal yearMin and yearMax match that year only", async () => {
    expect(await search({ yearMin: 2020, yearMax: 2020 })).toEqual({
      cars: [CARS.corolla],
      total: 1,
    });
  });

  test("B-7: priceMax includes a car at that price and excludes it at 1 USD less", async () => {
    const { golf, corolla } = CARS;
    expect(vinsOf(await search({ priceMax: corolla.price }))).toEqual([golf.vin, corolla.vin]);
    expect(vinsOf(await search({ priceMax: corolla.price - 1 }))).toEqual([golf.vin]);
  });

  test.each(["Toyota", "toyota", " Toyota "])("B-9: make %j finds all Toyotas", async (make) => {
    expect(await search({ make })).toEqual({ cars: [CARS.corolla, CARS.rav4], total: 2 });
  });

  test.each(["' OR 1=1 --", "%"])("B-11: make %j matches nothing", async (make) => {
    expect(await search({ make })).toEqual({ cars: [], total: 0 });
  });

  test("B-13: a sold car is never found", async () => {
    expect(await search({ make: SOLD_CAR.make })).toEqual({ cars: [], total: 0 });
  });
});

describe("availableAt", () => {
  test("UC-2: hides overlapping bookings and sold cars, keeps cars booked at other times", async () => {
    const { golf, corolla, mustang, rav4, model3, f150 } = CARS;
    book(golf, "2027-01-05T13:00:00Z");
    book(corolla, "2027-01-05T10:00:00Z", "2027-01-06T12:00:00Z");

    expect(await search({ availableAt: "2027-01-05T12:00:00Z" })).toEqual({
      cars: [corolla, mustang, rav4, model3, f150],
      total: 5,
    });
  });

  test.each([
    { availableAt: "2027-01-05T10:00:00Z", shown: false },
    { availableAt: "2027-01-05T11:00:00Z", shown: false },
    { availableAt: "2027-01-05T12:00:00Z", shown: false },
    { availableAt: "2027-01-05T13:00:00Z", shown: true },
    { availableAt: undefined, shown: true },
  ])(
    "B-14: car booked at 11:00, search at $availableAt: shown $shown",
    async ({ availableAt, shown }) => {
      book(CARS.golf, "2027-01-05T11:00:00Z");
      const result = await search({ availableAt });
      expect(vinsOf(result).includes(CARS.golf.vin)).toBe(shown);
      expect(result.total).toBe(shown ? 6 : 5);
    },
  );

  test("S-5: a slot that starts now is in the past, and the message gives the time", async () => {
    const now = at("2027-01-04T11:00:00Z");
    const error = await searchError({ availableAt: "2027-01-04T11:00:00Z" }, now);
    expect(error).toMatch(/^SLOT_IN_PAST: /);
    expect(error).toContain("2027-01-04T11:00:00Z");
  });

  test("S-6: a slot exactly 14 days ahead is accepted", async () => {
    const now = at("2027-01-04T11:00:00Z");
    expect((await search({ availableAt: "2027-01-18T11:00:00Z" }, now)).total).toBe(6);
  });

  test("S-7: a slot 1 second over 14 days is too far, and the message gives the latest", async () => {
    const now = at("2027-01-04T10:59:59Z");
    const error = await searchError({ availableAt: "2027-01-18T11:00:00Z" }, now);
    expect(error).toMatch(/^SLOT_TOO_FAR: /);
    expect(error).toContain("2027-01-18T10:00:00Z");
  });

  test.each([
    { id: "S-9", availableAt: "2027-01-05T16:00:00Z" },
    { id: "S-10", availableAt: "2027-01-05T09:30:00Z" },
    { id: "S-11", availableAt: "2027-01-09T09:00:00Z" },
  ])(
    "$id: $availableAt is invalid, and the message gives the allowed times",
    async ({ availableAt }) => {
      const error = await searchError({ availableAt });
      expect(error).toMatch(/^INVALID_SLOT: /);
      expect(error).toMatch(/whole hour.*09:00.*15:00 UTC.*Monday to Friday/);
    },
  );
});

describe("availableOn", () => {
  const TUESDAY = "2027-01-05";

  /** "2027-01-05" and hours 9, 10 give "2027-01-05T09:00:00Z", "2027-01-05T10:00:00Z". */
  const startsOn = (day: string, ...hours: number[]) =>
    hours.map((hour) => `${day}T${String(hour).padStart(2, "0")}:00:00Z`);

  test("UC-9: lists each car's own free start times", async () => {
    const { corolla, rav4 } = CARS;
    book(corolla, "2027-01-05T09:00:00Z", "2027-01-06T12:00:00Z");

    expect(await search({ make: "Toyota", availableOn: TUESDAY })).toEqual({
      cars: [
        { ...corolla, freeStartTimes: startsOn(TUESDAY, 11, 12, 13, 14, 15) },
        { ...rav4, freeStartTimes: startsOn(TUESDAY, 9, 10, 11, 12, 13, 14, 15) },
      ],
      total: 2,
    });
  });

  test("freeStartTimes is absent without availableOn", async () => {
    const { cars } = await search({ availableAt: "2027-01-05T12:00:00Z" });
    expect(cars).toHaveLength(5);
    for (const car of cars) expect(car).not.toHaveProperty("freeStartTimes");
  });

  test.each([
    { id: "O-5", booked: [], day: TUESDAY, free: [9, 10, 11, 12, 13, 14, 15] },
    { id: "O-6", booked: [12], day: TUESDAY, free: [9, 10, 14, 15] },
    { id: "O-8", booked: [], day: "2027-01-04", free: [11, 12, 13, 14, 15] },
    { id: "O-10", booked: [], day: "2027-01-18", free: [9, 10] },
  ])("$id: booked at $booked on $day, free at $free", async ({ booked, day, free }) => {
    book(CARS.golf, ...startsOn(day, ...booked));
    expect(await search({ model: "Golf", availableOn: day })).toEqual({
      cars: [{ ...CARS.golf, freeStartTimes: startsOn(day, ...free) }],
      total: 1,
    });
  });

  test("O-7: a car with no free start is hidden and not counted, also with a limit", async () => {
    book(CARS.golf, ...startsOn(TUESDAY, 10, 12, 14));
    const result = await search({ availableOn: TUESDAY, limit: 1 });
    expect(vinsOf(result)).toEqual([CARS.corolla.vin]);
    expect(result.total).toBe(5);
  });

  test("O-9: today after the last start is an empty result, not an error", async () => {
    const now = at("2027-01-04T15:00:00Z");
    expect(await search({ availableOn: "2027-01-04" }, now)).toEqual({ cars: [], total: 0 });
  });

  test.each([
    { availableOn: "2027-01-03", code: "SLOT_IN_PAST", fact: "2027-01-04T10:00:00Z" },
    { availableOn: "2027-01-19", code: "SLOT_TOO_FAR", fact: "2027-01-18T10:00:00Z" },
    { availableOn: "2027-01-09", code: "INVALID_SLOT", fact: "Monday to Friday" },
  ])("O-11: $availableOn gives $code", async ({ availableOn, code, fact }) => {
    const error = await searchError({ availableOn });
    expect(error.startsWith(`${code}: `)).toBe(true);
    expect(error).toContain(fact);
  });
});

describe("tool result", () => {
  test("the text content is the structured content as JSON", async () => {
    const { content, structuredContent } = await callSearch({
      make: "Toyota",
      availableOn: "2027-01-05",
    });
    expect(content).toEqual([{ type: "text", text: expect.any(String) }]);
    const [first] = content;
    expect(JSON.parse(first?.type === "text" ? first.text : "")).toEqual(structuredContent);
  });

  test("a schema error names the field", async () => {
    expect(await searchError({ limit: 0 })).toContain("limit");
  });

  test("an unexpected failure gives INTERNAL_ERROR without details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = await connectTestClient({ db });
    db.exec("DROP TABLE booking_hours");

    const result = await client.callTool({ name: "search_inventory", arguments: {} });
    expect(result).toMatchObject({
      isError: true,
      content: [
        {
          type: "text",
          text: "INTERNAL_ERROR: The request failed because of a problem in the server. Try again later.",
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("booking_hours");
    log.mockRestore();
  });
});
