import { join } from "node:path";
import type { Client } from "@modelcontextprotocol/client";
import { expect, test } from "vitest";
import { bookingArgs, carsForSale, countRows, DAYS, queryDatabase } from "./booking-data.js";
import { callTool, createTempDir, startServer, type ToolReply } from "./server-process.js";

type BookingArgs = ReturnType<typeof bookingArgs>;
type Pair = [BookingArgs, BookingArgs];

/** Two server processes, started at the same moment on one new database file. */
async function startTwoServers() {
  const dbPath = join(createTempDir(), "dealer.db");
  const servers = await Promise.all([startServer(dbPath), startServer(dbPath)]);
  return { dbPath, servers, vins: carsForSale(dbPath) };
}

/**
 * Sends the two requests of a pair to different servers before awaiting either reply. The next pair
 * waits for both replies: when all pairs are sent at once, one server gets ahead of the other and
 * they rarely handle the same car at the same moment. The servers take turns in being first.
 */
async function compete(
  [a, b]: [Client, Client],
  vins: string[],
  makePair: (vin: string, day: string, index: number) => Pair,
) {
  const results: { pair: Pair; replies: [ToolReply, ToolReply] }[] = [];
  for (const day of DAYS) {
    for (const [index, vin] of vins.entries()) {
      const pair = makePair(vin, day, index);
      const [first, second] = index % 2 === 0 ? [a, b] : [b, a];
      const replies = await Promise.all([
        callTool(first, "book_test_drive", pair[0]),
        callTool(second, "book_test_drive", pair[1]),
      ]);
      results.push({ pair, replies });
    }
  }
  return results;
}

/** In every pair one request is booked and the other gets SLOT_TAKEN, in the replies and on disk. */
function expectOneWinnerPerPair(
  dbPath: string,
  results: Awaited<ReturnType<typeof compete>>,
): void {
  const winners = results.map(({ pair, replies }) => {
    const winner = replies[0].isError ? 1 : 0;
    const loser = winner === 0 ? 1 : 0;
    expect(replies[winner].structuredContent).toMatchObject({
      bookingId: pair[winner].idempotencyKey,
      slotStart: pair[winner].slotStart,
      replayed: false,
    });
    expect(replies[loser]).toMatchObject({
      isError: true,
      content: [{ text: expect.stringMatching(/^SLOT_TAKEN: /) }],
    });
    return pair[winner].idempotencyKey;
  });
  const stored = queryDatabase<{ id: string }>(dbPath, "SELECT id FROM bookings");
  expect(stored.map((row) => row.id).sort()).toEqual(winners.sort());
  expect(countRows(dbPath)).toEqual({ bookings: results.length, hours: results.length * 2 });
}

function expectAllBooked(dbPath: string, results: Awaited<ReturnType<typeof compete>>): void {
  for (const { pair, replies } of results) {
    for (const i of [0, 1] as const) {
      expect(replies[i].structuredContent).toMatchObject({
        bookingId: pair[i].idempotencyKey,
        replayed: false,
      });
    }
  }
  expect(countRows(dbPath)).toEqual({ bookings: results.length * 2, hours: results.length * 4 });
}

test("C-1: two servers, same car and same start: one booking, one SLOT_TAKEN", async () => {
  const { dbPath, servers, vins } = await startTwoServers();
  const results = await compete(servers, vins, (vin, day) => [
    bookingArgs(vin, `${day}T10:00:00Z`),
    bookingArgs(vin, `${day}T10:00:00Z`),
  ]);
  expectOneWinnerPerPair(dbPath, results);
});

test("C-5: two servers, same car, starts 1 hour apart: one booking, one SLOT_TAKEN", async () => {
  const { dbPath, servers, vins } = await startTwoServers();
  const results = await compete(servers, vins, (vin, day) => [
    bookingArgs(vin, `${day}T10:00:00Z`),
    bookingArgs(vin, `${day}T11:00:00Z`),
  ]);
  expectOneWinnerPerPair(dbPath, results);
});

test("C-2: two servers, same key and data: one booking, one of the replies is a replay", async () => {
  const { dbPath, servers, vins } = await startTwoServers();
  const results = await compete(servers, vins, (vin, day) => {
    const args = bookingArgs(vin, `${day}T10:00:00Z`);
    return [args, args];
  });

  for (const { pair, replies } of results) {
    const outputs = replies.map((reply) => reply.structuredContent);
    const [original, replay] = outputs[0]?.replayed ? outputs.reverse() : outputs;
    expect(original).toMatchObject({ bookingId: pair[0].idempotencyKey, replayed: false });
    expect(replay).toEqual({ ...original, replayed: true });
  }
  expect(countRows(dbPath)).toEqual({ bookings: results.length, hours: results.length * 2 });
});

test("C-3: two servers, different cars, same slot: both are booked", async () => {
  const { dbPath, servers, vins } = await startTwoServers();
  const half = vins.length / 2;
  const results = await compete(servers, vins.slice(0, half), (vin, day, index) => [
    bookingArgs(vin, `${day}T10:00:00Z`),
    bookingArgs(vins[half + index] ?? "", `${day}T10:00:00Z`),
  ]);
  expectAllBooked(dbPath, results);
});

test("C-4: two servers, same car, slots that only touch: both are booked", async () => {
  const { dbPath, servers, vins } = await startTwoServers();
  const results = await compete(servers, vins, (vin, day) => [
    bookingArgs(vin, `${day}T10:00:00Z`),
    bookingArgs(vin, `${day}T12:00:00Z`),
  ]);
  expectAllBooked(dbPath, results);
});
