import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { openDatabase } from "./db/open.js";
import { createRepository } from "./db/repository.js";
import { slotRules } from "./domain/slots.js";
import { createServer } from "./server.js";

// Step 3 replaces ":memory:" with a database file and adds the seed data.
const db = openDatabase(":memory:");

const server = createServer({
  clock: Date.now,
  repository: createRepository(db),
  slots: slotRules,
});

await server.connect(new StdioServerTransport());
