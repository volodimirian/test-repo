import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";

const ROUNDS = 20;

/** Opens a new file in each round, at the same moments as the other process. Uses the build. */
function startOpenProcess(directory: string, startAt: number) {
  const open = new URL("../../../dist/db/open.js", import.meta.url).href;
  const script = `
    import { openDatabase } from ${JSON.stringify(open)};
    for (let round = 0; round < ${ROUNDS}; round++) {
      while (Date.now() < ${startAt} + round * 50);
      openDatabase(${JSON.stringify(directory)} + "/" + round + ".db").close();
    }
  `;
  return spawn(process.execPath, ["--input-type=module", "--eval", script], { stdio: "ignore" });
}

test("two processes can open the same new file at the same moment", async () => {
  const directory = mkdtempSync(join(tmpdir(), "car-dealer-"));
  try {
    const startAt = Date.now() + 500;
    const processes = [1, 2].map(() => startOpenProcess(directory, startAt));
    const exits = await Promise.all(processes.map((process) => once(process, "exit")));
    expect(exits.map(([code]) => code)).toEqual([0, 0]);
  } finally {
    rmSync(directory, { recursive: true });
  }
}, 15_000);
