import type { Clock, Timestamp } from "../../src/contracts/types.js";

/** Reads a UTC time such as "2027-01-05T12:00:00Z" as a timestamp. */
export function at(isoTime: string): Timestamp {
  const timestamp = Date.parse(isoTime);
  if (Number.isNaN(timestamp)) throw new Error(`Invalid time in test: ${isoTime}`);
  return timestamp;
}

/** The spec's default "now": Monday 2027-01-04, 10:00 UTC. */
export const DEFAULT_NOW = at("2027-01-04T10:00:00Z");

/** A clock that stands still until the test moves it. */
export function fixedClock(now: Timestamp = DEFAULT_NOW): Clock & { set(now: Timestamp): void } {
  let current = now;
  return Object.assign(() => current, {
    set(next: Timestamp) {
      current = next;
    },
  });
}
