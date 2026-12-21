import type { RegisterTool } from "../contracts/tools.js";
import { toToolError } from "./errors.js";
import {
  SEARCH_INVENTORY_DESCRIPTION,
  SEARCH_INVENTORY_NAME,
  searchInventoryInput,
  searchInventoryOutput,
} from "./search-inventory.schema.js";

export const registerSearchInventory: RegisterTool = (server, _deps) => {
  server.registerTool(
    SEARCH_INVENTORY_NAME,
    {
      description: SEARCH_INVENTORY_DESCRIPTION,
      inputSchema: searchInventoryInput,
      outputSchema: searchInventoryOutput,
      annotations: { readOnlyHint: true },
    },
    // Step 2, agent D.
    async () => toToolError(new Error("Not implemented")),
  );
};
