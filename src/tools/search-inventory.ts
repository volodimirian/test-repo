import type { RegisterTool, ToolDeps } from "../contracts/tools.js";
import type { Car, Timestamp } from "../contracts/types.js";
import { formatUtc, toToolError } from "./errors.js";
import {
  SEARCH_INVENTORY_DESCRIPTION,
  SEARCH_INVENTORY_NAME,
  type SearchInventoryInput,
  type SearchInventoryOutput,
  searchInventoryInput,
  searchInventoryOutput,
} from "./search-inventory.schema.js";

export const registerSearchInventory: RegisterTool = (server, deps) => {
  server.registerTool(
    SEARCH_INVENTORY_NAME,
    {
      description: SEARCH_INVENTORY_DESCRIPTION,
      inputSchema: searchInventoryInput,
      outputSchema: searchInventoryOutput,
      annotations: { readOnlyHint: true },
    },
    async (input) => {
      try {
        const output = searchInventory(input, deps);
        return {
          content: [{ type: "text", text: JSON.stringify(output) }],
          structuredContent: output,
        };
      } catch (error) {
        return toToolError(error);
      }
    },
  );
};

function searchInventory(
  { limit, availableAt, availableOn, ...filters }: SearchInventoryInput,
  deps: ToolDeps,
): SearchInventoryOutput {
  const { repository, slots } = deps;
  const now = deps.clock();
  if (availableAt !== undefined) slots.assertBookable(availableAt, now);
  if (availableOn !== undefined) slots.assertBookableDay(availableOn, now);

  const freeDuring = availableAt === undefined ? [] : slots.hoursOf(availableAt);
  const found = repository.searchCars(filters, freeDuring);
  const cars =
    availableOn === undefined ? found : withFreeStartTimes(found, availableOn, now, deps);
  return { cars: cars.slice(0, limit), total: cars.length };
}

/** Adds each car's free start times on `day` and leaves out cars that have none. */
function withFreeStartTimes(
  cars: Car[],
  day: Timestamp,
  now: Timestamp,
  { repository, slots }: ToolDeps,
): SearchInventoryOutput["cars"] {
  const busyHours = repository.busyHoursOn(day);
  return cars
    .map((car) => {
      const free = slots.freeStartTimes(day, now, busyHours.get(car.vin) ?? new Set());
      return { ...car, freeStartTimes: free.map(formatUtc) };
    })
    .filter((car) => car.freeStartTimes.length > 0);
}
