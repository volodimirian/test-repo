import { once } from "node:events";
import { cpSync, existsSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { parseJSONRPCMessage } from "@modelcontextprotocol/client";
import { expect, test } from "vitest";
import { bookingArgs, SLOT } from "./booking-data.js";
import { createTempDir, PROJECT_DIR, spawnServer } from "./server-process.js";

const INITIALIZE = {
  jsonrpc: "2.0",
  id: 1,
  method: "initialize",
  params: {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "raw-client", version: "1.0.0" },
  },
};

function toolCall(id: number, name: string, args: object) {
  return { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } };
}

/** Sends messages as raw lines and waits until the server has printed `replies` lines. */
async function exchange(
  { child, output }: ReturnType<typeof spawnServer>,
  messages: object[],
  replies: number,
): Promise<void> {
  for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`);
  while (output.stdout.split("\n").length - 1 < replies) await once(child.stdout, "data");
}

test("stdout carries only valid MCP messages, also for errors", async () => {
  const server = spawnServer({ DEALER_DB_PATH: join(createTempDir(), "dealer.db") });
  const booking = bookingArgs("JTDEPMAE5MJ000001", SLOT);
  await exchange(
    server,
    [
      INITIALIZE,
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      toolCall(3, "search_inventory", { bodyType: "suv" }),
      toolCall(4, "book_test_drive", booking),
      toolCall(5, "book_test_drive", { ...booking, slotStart: "2020-01-06T10:00:00Z" }),
      toolCall(6, "search_inventory", { limit: 0 }),
      { jsonrpc: "2.0", id: 7, method: "no/such/method" },
    ],
    7,
  );
  server.child.stdin.end();

  const { stdout, exitCode } = await server.finished();
  const lines = stdout.trimEnd().split("\n");
  const ids = lines.map((line) => (parseJSONRPCMessage(JSON.parse(line)) as { id: number }).id);
  expect(ids.sort()).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(exitCode).toBe(0);
});

test.each(["disconnect", "SIGINT", "SIGTERM"] as const)(
  "exits cleanly on %s and closes the database",
  async (reason) => {
    const dbPath = join(createTempDir(), "dealer.db");
    const server = spawnServer({ DEALER_DB_PATH: dbPath });
    await exchange(server, [INITIALIZE], 1);
    if (reason === "disconnect") server.child.stdin.end();
    else server.child.kill(reason);

    expect(await server.finished()).toMatchObject({ exitCode: 0, stderr: "" });
    // SQLite removes this file when the last connection is closed properly.
    expect(existsSync(`${dbPath}-wal`)).toBe(false);
  },
);

test("a startup failure prints one line to stderr and exits with code 1", async () => {
  const folder = createTempDir();
  const { stdout, stderr, exitCode } = await spawnServer({ DEALER_DB_PATH: folder }).finished();

  expect(exitCode).toBe(1);
  expect(stdout).toBe("");
  expect(stderr).toBe(`Could not start with database ${folder}: unable to open database file\n`);
});

test("creates missing parent folders of DEALER_DB_PATH", async () => {
  const dbPath = join(createTempDir(), "new", "folder", "dealer.db");
  const server = spawnServer({ DEALER_DB_PATH: dbPath });
  server.child.stdin.end();

  expect((await server.finished()).exitCode).toBe(0);
  expect(existsSync(dbPath)).toBe(true);
});

test("without DEALER_DB_PATH, uses data/dealer.db in the project, not in the current folder", async () => {
  // A copy of the project, so that the test never touches the real database file.
  const project = createTempDir();
  const elsewhere = createTempDir();
  cpSync(join(PROJECT_DIR, "dist"), join(project, "dist"), { recursive: true });
  cpSync(join(PROJECT_DIR, "package.json"), join(project, "package.json"));
  symlinkSync(join(PROJECT_DIR, "node_modules"), join(project, "node_modules"), "junction");

  const serverFile = join(project, "dist/index.js");
  const server = spawnServer({}, { serverFile, cwd: elsewhere });
  server.child.stdin.end();

  expect(await server.finished()).toMatchObject({ exitCode: 0, stderr: "" });
  expect(existsSync(join(project, "data/dealer.db"))).toBe(true);
  expect(existsSync(join(elsewhere, "data"))).toBe(false);
});
