import type { DatabaseSync } from "node:sqlite";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { Clock } from "../../src/contracts/types.js";
import { createRepository } from "../../src/db/repository.js";
import { slotRules } from "../../src/domain/slots.js";
import { createServer } from "../../src/server.js";
import { createTestDatabase } from "./db.js";
import { fixedClock } from "./time.js";

/** Connects an MCP client to a server using the fixture cars and a fixed clock. */
export async function connectTestClient(
  options: { db?: DatabaseSync; clock?: Clock } = {},
): Promise<Client> {
  const server = createServer({
    clock: options.clock ?? fixedClock(),
    repository: createRepository(options.db ?? createTestDatabase()),
    slots: slotRules,
  });
  const client = new Client({ name: "test-client", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}
