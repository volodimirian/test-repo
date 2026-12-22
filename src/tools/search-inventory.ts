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
  { limit, ...filters }: SearchInventoryInput,
  { repository }: ToolDeps,
): SearchInventoryOutput {
  const cars = repository.searchCars(filters);
  return { cars: cars.slice(0, limit), total: cars.length };
}
