import { DatabaseSync } from "node:sqlite";
import { PRAGMAS, SCHEMA } from "./schema.js";

const SQLITE_BUSY = 5;
const RETRY_DELAY_MS = 50;
const MAX_RETRIES = 100;

/** Opens the database and creates missing tables. Use ":memory:" in tests. */
export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  retryWhileBusy(() => db.exec(PRAGMAS));
  db.exec(SCHEMA);
  return db;
}

/**
 * SQLite ignores `busy_timeout` while a new file is switched to WAL mode. Without a retry, one of
 * two servers that start together on a new file would crash with "database is locked".
 */
function retryWhileBusy(work: () => void): void {
  for (let retry = 0; ; retry++) {
    try {
      work();
      return;
    } catch (error) {
      if (!isBusy(error) || retry === MAX_RETRIES) throw error;
      sleep(RETRY_DELAY_MS);
    }
  }
}

/** The low byte of an SQLite error code is its main type; the rest is extra detail. */
function isBusy(error: unknown): boolean {
  const code = (error as { errcode?: unknown }).errcode;
  return typeof code === "number" && (code & 0xff) === SQLITE_BUSY;
}

function sleep(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}
