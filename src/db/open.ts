import { DatabaseSync } from "node:sqlite";
import { PRAGMAS, SCHEMA } from "./schema.js";

/** Opens the database and creates missing tables. Use ":memory:" in tests. */
export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(PRAGMAS);
  db.exec(SCHEMA);
  return db;
}
