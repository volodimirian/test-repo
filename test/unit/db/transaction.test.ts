import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, test } from "vitest";
import type { Repository } from "../../../src/contracts/repository.js";
import { openDatabase } from "../../../src/db/open.js";
import { createRepository } from "../../../src/db/repository.js";
import { createTestDatabase } from "../../helpers/db.js";
import { booking, NOON, ONE_PM } from "./booking-fixture.js";

let db: ReturnType<typeof createTestDatabase>;
let repository: Repository;

function countRows(table: "bookings" | "booking_hours"): unknown {
  return db.prepare(`SELECT count(*) AS count FROM ${table}`).get()?.count;
}

beforeEach(() => {
  db = createTestDatabase();
  repository = createRepository(db);
});

describe("transaction", () => {
  test("returns the result and keeps the changes", () => {
    const result = repository.transaction(() => repository.insertBooking(booking, [NOON, ONE_PM]));
    expect(result).toBe("inserted");
    expect(db.isTransaction).toBe(false);
    expect(repository.findBooking(booking.id)).toEqual(booking);
  });

  test("rolls back, rethrows the same error and can be used again", () => {
    const failure = new Error("failure");
    expect(() =>
      repository.transaction(() => {
        repository.insertBooking(booking, [NOON, ONE_PM]);
        throw failure;
      }),
    ).toThrow(failure);
    expect(countRows("bookings")).toBe(0);
    expect(countRows("booking_hours")).toBe(0);
    expect(repository.transaction(() => "next")).toBe("next");
  });

  test("rethrows the original error when the transaction has already ended", () => {
    const failure = new Error("disk full");
    expect(() =>
      repository.transaction(() => {
        db.exec("ROLLBACK");
        throw failure;
      }),
    ).toThrow(failure);
  });

  test("takes the write lock at the start, so other connections cannot write", () => {
    const directory = mkdtempSync(join(tmpdir(), "car-dealer-"));
    const path = join(directory, "test.db");
    const first = openDatabase(path);
    const second = openDatabase(path);
    try {
      second.exec("PRAGMA busy_timeout = 0");
      createRepository(first).transaction(() => {
        expect(() => createRepository(second).transaction(() => {})).toThrow(/locked/);
      });
      expect(() => createRepository(second).transaction(() => {})).not.toThrow();
    } finally {
      first.close();
      second.close();
      rmSync(directory, { recursive: true });
    }
  });
});
