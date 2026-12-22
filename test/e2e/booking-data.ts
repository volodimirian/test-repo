import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Three weekdays, 3 to 7 days from today. The server uses the real clock here, so these dates stay
 * well inside the 14-day limit even if midnight passes during the test.
 */
export const DAYS = [3, 4, 5, 6, 7]
  .map((days) => new Date(Date.now() + days * DAY_MS))
  .filter((date) => date.getUTCDay() !== 0 && date.getUTCDay() !== 6)
  .map((date) => date.toISOString().slice(0, 10))
  .slice(0, 3);

export const SLOT = `${DAYS[0]}T10:00:00Z`;

/** Arguments for one booking, with a new key. */
export function bookingArgs(vin: string, slotStart: string) {
  return {
    vin,
    slotStart,
    customerName: "Anna Smith",
    customerEmail: "anna@example.com",
    idempotencyKey: randomUUID(),
  };
}

/** Reads the server's database file directly, to check what was really stored. */
export function queryDatabase<Row>(dbPath: string, sql: string): Row[] {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare(sql).all() as Row[];
  } finally {
    db.close();
  }
}

export function countRows(dbPath: string): { bookings: number; hours: number } | undefined {
  const [counts] = queryDatabase<{ bookings: number; hours: number }>(
    dbPath,
    `SELECT (SELECT COUNT(*) FROM bookings) AS bookings,
            (SELECT COUNT(*) FROM booking_hours) AS hours`,
  );
  return counts && { ...counts };
}

/** VINs of the seeded cars that can be booked. */
export function carsForSale(dbPath: string): string[] {
  const rows = queryDatabase<{ vin: string }>(dbPath, "SELECT vin FROM cars WHERE sold = 0");
  return rows.map((row) => row.vin);
}
