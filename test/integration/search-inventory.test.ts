import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { SearchInventoryOutput } from "../../src/tools/search-inventory.schema.js";
import { CARS, SOLD_CAR } from "../helpers/cars.js";
import { connectTestClient } from "../helpers/client.js";
import { createTestDatabase, insertCar } from "../helpers/db.js";
import { DEFAULT_NOW, fixedClock } from "../helpers/time.js";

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

describe("tool result", () => {
  test("the text content is the structured content as JSON", async () => {
    const { content, structuredContent } = await callSearch({ make: "Toyota" });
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
