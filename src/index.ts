import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { openDatabase } from "./db/open.js";
import { createRepository } from "./db/repository.js";
import { seedIfEmpty } from "./db/seed.js";
import { slotRules } from "./domain/slots.js";
import { createServer } from "./server.js";

// Relative to this module, because MCP clients start servers from any directory.
const DEFAULT_DB_PATH = fileURLToPath(new URL("../data/dealer.db", import.meta.url));

const dbPath = process.env.DEALER_DB_PATH || DEFAULT_DB_PATH;

try {
  const db = openSeededDatabase(dbPath);
  closeOnExit(db);
  const server = createServer({
    clock: Date.now,
    repository: createRepository(db),
    slots: slotRules,
  });
  // When the client disconnects, stdin ends, nothing keeps Node.js running and it exits by itself.
  await server.connect(new StdioServerTransport());
} catch (error) {
  console.error(`Could not start with database ${dbPath}: ${firstLine(error)}`);
  process.exit(1);
}

function openSeededDatabase(path: string): DatabaseSync {
  mkdirSync(dirname(path), { recursive: true });
  const db = openDatabase(path);
  seedIfEmpty(db);
  return db;
}

/** A booking runs without pauses, so a signal is only handled before or after it, never halfway. */
function closeOnExit(db: DatabaseSync): void {
  process.on("exit", () => db.close());
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(0));
}

function firstLine(error: unknown): string {
  return String(error instanceof Error ? error.message : error).split("\n", 1)[0] ?? "";
}
