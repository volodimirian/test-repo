import type { McpServer } from "@modelcontextprotocol/server";
import type { Repository } from "./repository.js";
import type { SlotRules } from "./slots.js";
import type { Clock } from "./types.js";

export interface ToolDeps {
  clock: Clock;
  repository: Repository;
  slots: SlotRules;
}

/** Each tool file exports one of these; `server.ts` only calls them. */
export type RegisterTool = (server: McpServer, deps: ToolDeps) => void;
