import { z } from "zod";
import { BODY_TYPES, FUEL_TYPES, type Timestamp } from "../contracts/types.js";
import { slotStartSchema } from "./common.schema.js";

export const SEARCH_INVENTORY_NAME = "search_inventory";

export const SEARCH_INVENTORY_DESCRIPTION =
  "Search cars the dealer currently has for sale. All filters are optional and combine with " +
  "AND. Results are sorted by price, cheapest first; `total` shows how many cars match, so " +
  "narrow the filters if it is larger than the number returned. Prices are in USD. If the " +
  "customer wants a test drive at a known time, pass `availableAt` to hide cars that are busy " +
  "then. To see which times are free on a day, pass `availableOn`; each car then lists its " +
  "`freeStartTimes`. Use the returned `vin` with `book_test_drive`.";

const nameFilter = z.string().trim().min(1).max(50);
const yearFilter = z.number().int().min(1980).max(2100);

export const searchInventoryInput = z
  .strictObject({
    make: nameFilter.optional().describe("Exact brand name, any case. Example: Toyota"),
    model: nameFilter.optional().describe("Exact model name, any case. Example: Corolla"),
    yearMin: yearFilter.optional().describe("Earliest model year, inclusive. Example: 2020"),
    yearMax: yearFilter.optional().describe("Latest model year, inclusive. Example: 2024"),
    priceMax: z
      .number()
      .int()
      .min(1)
      .max(10_000_000)
      .optional()
      .describe("Highest price in whole USD, inclusive. Example: 30000"),
    bodyType: z.enum(BODY_TYPES).optional().describe("Body type. Example: suv"),
    fuelType: z.enum(FUEL_TYPES).optional().describe("Fuel type. Example: hybrid"),
    availableAt: slotStartSchema
      .optional()
      .describe(
        "Only cars free for a 2-hour test drive starting at this UTC time: a whole hour from " +
          "09:00 to 15:00, Monday to Friday, within 14 days. Example: 2027-01-05T14:00:00Z. " +
          "Do not combine with availableOn.",
      ),
    availableOn: z.iso
      .date({ error: "Must be a real date like 2027-01-05" })
      .transform((text): Timestamp => Date.parse(text))
      .optional()
      .describe(
        "List free test drive start times on this UTC day, Monday to Friday, within 14 days. " +
          "Example: 2027-01-05. Do not combine with availableAt.",
      ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(25)
      .default(5)
      .describe("Most cars to return, 1 to 25. Default 5."),
  })
  .refine((v) => v.yearMin === undefined || v.yearMax === undefined || v.yearMin <= v.yearMax, {
    path: ["yearMin"],
    error: "yearMin must not be later than yearMax",
  })
  .refine((v) => v.availableAt === undefined || v.availableOn === undefined, {
    path: ["availableOn"],
    error: "Use either availableAt or availableOn, not both",
  });

export const searchInventoryOutput = z.object({
  cars: z.array(
    z.object({
      vin: z.string(),
      make: z.string(),
      model: z.string(),
      year: z.number().int(),
      price: z.number().int(),
      bodyType: z.enum(BODY_TYPES),
      fuelType: z.enum(FUEL_TYPES),
      freeStartTimes: z
        .array(z.string())
        .optional()
        .describe("Free UTC start times on the requested day. Only present with availableOn."),
    }),
  ),
  total: z.number().int().describe("Number of matching cars before the limit was applied"),
});

export type SearchInventoryInput = z.output<typeof searchInventoryInput>;
export type SearchInventoryOutput = z.output<typeof searchInventoryOutput>;
