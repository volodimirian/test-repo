import type { Timestamp } from "./types.js";

export const FIRST_START_HOUR = 9;
export const LAST_START_HOUR = 15;
export const SLOT_HOURS = 2;
export const MAX_DAYS_AHEAD = 14;

/** Pure slot rules, implemented in `domain/slots.ts`. See spec section 2, "Time slots". */
export interface SlotRules {
  /** Throws SLOT_IN_PAST, SLOT_TOO_FAR or INVALID_SLOT, checked in that order. */
  assertBookable(slotStart: Timestamp, now: Timestamp): void;

  /** The same three errors for a whole day (`availableOn`). A `day` is the timestamp of 00:00 UTC. */
  assertBookableDay(day: Timestamp, now: Timestamp): void;

  slotEnd(slotStart: Timestamp): Timestamp;

  /** The hours a slot occupies: 12:00 gives 12:00 and 13:00. */
  hoursOf(slotStart: Timestamp): Timestamp[];

  /** Bookable starts on `day` that do not overlap `busyHours`, in time order. */
  freeStartTimes(day: Timestamp, now: Timestamp, busyHours: ReadonlySet<Timestamp>): Timestamp[];
}
