import { describe, expect, test } from "vitest";
import { BusinessError, type BusinessErrorDetails } from "../../../src/contracts/errors.js";
import { slotRules } from "../../../src/domain/slots.js";
import { at, DEFAULT_NOW } from "../../helpers/time.js";

/** The details of the business error thrown by `check`, or null if it passes. */
function errorFrom(check: () => void): BusinessErrorDetails | null {
  try {
    check();
    return null;
  } catch (error) {
    if (error instanceof BusinessError) return error.details;
    throw error;
  }
}

function bookingError(slotStart: string, now = DEFAULT_NOW) {
  return errorFrom(() => slotRules.assertBookable(at(slotStart), now));
}

describe("assertBookable", () => {
  test.each([
    ["S-1", "later today", "2027-01-04T10:00:00Z", "2027-01-04T11:00:00Z"],
    ["S-4", "1 second before the start", "2027-01-04T10:59:59Z", "2027-01-04T11:00:00Z"],
    ["S-6", "exactly 14 days ahead", "2027-01-04T11:00:00Z", "2027-01-18T11:00:00Z"],
    ["S-8", "last start of the day", "2027-01-04T10:00:00Z", "2027-01-05T15:00:00Z"],
    ["S-15", "leap day", "2028-02-20T10:00:00Z", "2028-02-29T09:00:00Z"],
    ["S-16", "first start of the day", "2027-01-04T10:00:00Z", "2027-01-05T09:00:00Z"],
    ["S-16", "any whole hour", "2027-01-04T10:00:00Z", "2027-01-05T10:00:00Z"],
    ["S-16", "any whole hour", "2027-01-04T10:00:00Z", "2027-01-05T14:00:00Z"],
  ])("%s accepts %s (now %s, slot %s)", (_id, _reason, now, slotStart) => {
    expect(bookingError(slotStart, at(now))).toBeNull();
  });

  test.each([
    ["S-2", "already started", "2027-01-04T10:00:00Z", "2027-01-04T09:00:00Z"],
    ["S-3", "yesterday, although also a Sunday", "2027-01-04T10:00:00Z", "2027-01-03T15:00:00Z"],
    ["S-5", "starts now", "2027-01-04T11:00:00Z", "2027-01-04T11:00:00Z"],
  ])("%s rejects a past slot: %s (now %s, slot %s)", (_id, _reason, now, slotStart) => {
    expect(bookingError(slotStart, at(now))).toEqual({ code: "SLOT_IN_PAST", now: at(now) });
  });

  test("S-7 rejects a slot 1 second over 14 days", () => {
    expect(bookingError("2027-01-18T11:00:00Z", at("2027-01-04T10:59:59Z"))).toEqual({
      code: "SLOT_TOO_FAR",
      latest: at("2027-01-18T10:00:00Z"),
    });
  });

  test("reports SLOT_TOO_FAR before INVALID_SLOT", () => {
    expect(bookingError("2027-01-23T08:30:00Z")?.code).toBe("SLOT_TOO_FAR");
  });

  test.each([
    ["S-9", "before opening", "2027-01-05T08:00:00Z"],
    ["S-9", "after the last start", "2027-01-05T16:00:00Z"],
    ["S-10", "half past", "2027-01-05T09:30:00Z"],
    ["S-10", "1 second past the hour", "2027-01-05T09:00:01Z"],
    ["S-11", "Saturday", "2027-01-09T09:00:00Z"],
    ["S-11", "Sunday", "2027-01-10T09:00:00Z"],
  ])("%s rejects an invalid slot: %s (%s)", (_id, _reason, slotStart) => {
    expect(bookingError(slotStart)).toEqual({ code: "INVALID_SLOT" });
  });
});

describe("latest bookable time in SLOT_TOO_FAR", () => {
  test.each([
    ["on a valid start", "2027-01-04T10:00:00Z", "2027-01-18T10:00:00Z"],
    ["off the hour", "2027-01-04T10:30:00Z", "2027-01-18T10:00:00Z"],
    ["in the evening", "2027-01-04T20:00:00Z", "2027-01-18T15:00:00Z"],
    ["before opening", "2027-01-05T03:00:00Z", "2027-01-18T15:00:00Z"],
    ["on a Saturday", "2027-01-09T12:00:00Z", "2027-01-22T15:00:00Z"],
    ["before opening on a Monday", "2027-01-11T08:00:00Z", "2027-01-22T15:00:00Z"],
  ])("is a bookable start when the limit falls %s (now %s)", (_case, now, latest) => {
    expect(bookingError("2027-02-10T10:00:00Z", at(now))).toEqual({
      code: "SLOT_TOO_FAR",
      latest: at(latest),
    });
    expect(bookingError(latest, at(now))).toBeNull();
  });
});
