import type { RegisterTool, ToolDeps } from "../contracts/tools.js";
import { toToolError } from "./errors.js";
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
  { limit, availableAt, ...filters }: SearchInventoryInput,
  { clock, repository, slots }: ToolDeps,
): SearchInventoryOutput {
  const now = clock();
  if (availableAt !== undefined) slots.assertBookable(availableAt, now);

  const freeDuring = availableAt === undefined ? [] : slots.hoursOf(availableAt);
  const cars = repository.searchCars(filters, freeDuring);
  return { cars: cars.slice(0, limit), total: cars.length };
}
