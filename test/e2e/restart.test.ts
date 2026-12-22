import { join } from "node:path";
import { expect, test } from "vitest";
import { bookingArgs, carsForSale, countRows, SLOT } from "./booking-data.js";
import { callTool, createTempDir, startServer } from "./server-process.js";

const VIN = "JTDEPMAE5MJ000001";

test("K-8: a key sent again after a server restart replays the booking", async () => {
  const dbPath = join(createTempDir(), "dealer.db");
  const args = bookingArgs(VIN, SLOT);

  const before = await startServer(dbPath);
  const first = await callTool(before, "book_test_drive", args);
  expect(first.structuredContent).toMatchObject({ vin: VIN, slotStart: SLOT, replayed: false });
  await before.close();

  const after = await startServer(dbPath);
  const second = await callTool(after, "book_test_drive", args);
  expect(second.structuredContent).toEqual({ ...first.structuredContent, replayed: true });
  expect(countRows(dbPath)).toEqual({ bookings: 1, hours: 2 });
});

test("UC-10: bookings and cars are unchanged after a restart", async () => {
  const dbPath = join(createTempDir(), "dealer.db");
  const search = { availableAt: SLOT, limit: 25 };

  const before = await startServer(dbPath);
  const allFree = await callTool(before, "search_inventory", search);
  expect(allFree.structuredContent?.total).toBe(carsForSale(dbPath).length);
  await callTool(before, "book_test_drive", bookingArgs(VIN, SLOT));
  const cars = carsForSale(dbPath);
  await before.close();

  const after = await startServer(dbPath);
  expect(carsForSale(dbPath)).toEqual(cars);
  const found = await callTool(after, "search_inventory", search);
  expect(found.structuredContent).toMatchObject({ total: cars.length - 1 });
  expect(JSON.stringify(found.structuredContent)).not.toContain(VIN);

  const sameSlot = await callTool(after, "book_test_drive", bookingArgs(VIN, SLOT));
  expect(sameSlot).toMatchObject({
    isError: true,
    content: [{ text: expect.stringMatching(/^SLOT_TAKEN: /) }],
  });
  expect(countRows(dbPath)).toEqual({ bookings: 1, hours: 2 });
});
