import { McpServer } from "@modelcontextprotocol/server";
import type { ToolDeps } from "./contracts/tools.js";
import { registerBookTestDrive } from "./tools/book-test-drive.js";
import { registerSearchInventory } from "./tools/search-inventory.js";

export function createServer(deps: ToolDeps): McpServer {
  const server = new McpServer({ name: "car-dealer", version: "0.1.0" });
  registerSearchInventory(server, deps);
  registerBookTestDrive(server, deps);
  return server;
}
