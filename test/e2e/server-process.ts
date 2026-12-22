import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type CallToolResult, Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { onTestFinished } from "vitest";

export const PROJECT_DIR = fileURLToPath(new URL("../../", import.meta.url));
const SERVER_FILE = join(PROJECT_DIR, "dist/index.js");

/** A new folder, deleted after the test. Create it before the servers, so that they stop first. */
export function createTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "car-dealer-e2e-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Starts the built server in its own process and connects a client. Stopped after the test. */
export async function startServer(dbPath: string): Promise<Client> {
  const client = new Client({ name: "e2e-client", version: "1.0.0" });
  onTestFinished(() => client.close());
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [SERVER_FILE],
      env: { DEALER_DB_PATH: dbPath },
    }),
  );
  return client;
}

/** Starts the server without a client, for tests of its raw output and exit code. */
export function spawnServer(
  env: Record<string, string>,
  { serverFile = SERVER_FILE, cwd = PROJECT_DIR } = {},
) {
  const child: ChildProcessWithoutNullStreams = spawn(process.execPath, [serverFile], { cwd, env });
  const output = { stdout: "", stderr: "" };
  child.stdout.setEncoding("utf8").on("data", (text: string) => {
    output.stdout += text;
  });
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    output.stderr += text;
  });
  const closed = once(child, "close");
  onTestFinished(async () => {
    child.kill("SIGKILL");
    await closed;
  });
  return {
    child,
    output,
    /** Everything the server printed, once it has exited by itself. */
    async finished() {
      const [exitCode] = await closed;
      return { ...output, exitCode };
    },
  };
}

export type ToolReply = Omit<CallToolResult, "structuredContent"> & {
  structuredContent?: Record<string, unknown>;
};

export async function callTool(
  client: Client,
  name: string,
  args: Record<string, unknown>,
): Promise<ToolReply> {
  return (await client.callTool({ name, arguments: args })) as ToolReply;
}
