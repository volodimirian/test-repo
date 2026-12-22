import { BusinessError } from "../contracts/errors.js";
import {
  FIRST_START_HOUR,
  LAST_START_HOUR,
  MAX_DAYS_AHEAD,
  SLOT_HOURS,
  type SlotRules,
} from "../contracts/slots.js";
import type { Timestamp } from "../contracts/types.js";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function bookingLimit(now: Timestamp): Timestamp {
  return now + MAX_DAYS_AHEAD * DAY_MS;
}

function startOfDay(time: Timestamp): Timestamp {
  return time - (time % DAY_MS);
}

function isWeekend(time: Timestamp): boolean {
  const weekday = new Date(time).getUTCDay();
  return weekday === 0 || weekday === 6;
}

/** A whole hour within the dealer's start times, Monday to Friday. */
function isValidStart(time: Timestamp): boolean {
  const hour = new Date(time).getUTCHours();
  return (
    time % HOUR_MS === 0 && hour >= FIRST_START_HOUR && hour <= LAST_START_HOUR && !isWeekend(time)
  );
}

function isBookable(start: Timestamp, now: Timestamp): boolean {
  return start > now && start <= bookingLimit(now) && isValidStart(start);
}

/** The last valid start within the limit, which itself may fall at night or on a weekend. */
function latestBookableStart(now: Timestamp): Timestamp {
  const limit = bookingLimit(now);
  let start = limit - (limit % HOUR_MS);
  while (!isValidStart(start)) start -= HOUR_MS;
  return start;
}

function assertBookable(slotStart: Timestamp, now: Timestamp): void {
  if (slotStart <= now) throw new BusinessError({ code: "SLOT_IN_PAST", now });
  if (slotStart > bookingLimit(now)) {
    throw new BusinessError({ code: "SLOT_TOO_FAR", latest: latestBookableStart(now) });
  }
  if (!isValidStart(slotStart)) throw new BusinessError({ code: "INVALID_SLOT" });
}

function assertBookableDay(day: Timestamp, now: Timestamp): void {
  if (day < startOfDay(now)) throw new BusinessError({ code: "SLOT_IN_PAST", now });
  if (day > startOfDay(bookingLimit(now))) {
    throw new BusinessError({ code: "SLOT_TOO_FAR", latest: latestBookableStart(now) });
  }
  if (isWeekend(day)) throw new BusinessError({ code: "INVALID_SLOT" });
}

function slotEnd(slotStart: Timestamp): Timestamp {
  return slotStart + SLOT_HOURS * HOUR_MS;
}

function hoursOf(slotStart: Timestamp): Timestamp[] {
  return Array.from({ length: SLOT_HOURS }, (_, index) => slotStart + index * HOUR_MS);
}

function freeStartTimes(
  day: Timestamp,
  now: Timestamp,
  busyHours: ReadonlySet<Timestamp>,
): Timestamp[] {
  const free: Timestamp[] = [];
  for (let hour = FIRST_START_HOUR; hour <= LAST_START_HOUR; hour++) {
    const start = day + hour * HOUR_MS;
    const overlaps = hoursOf(start).some((occupied) => busyHours.has(occupied));
    if (isBookable(start, now) && !overlaps) free.push(start);
  }
  return free;
}

export const slotRules: SlotRules = {
  assertBookable,
  assertBookableDay,
  slotEnd,
  hoursOf,
  freeStartTimes,
};
