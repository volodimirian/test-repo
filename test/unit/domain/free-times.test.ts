import { describe, expect, test } from "vitest";
import { BusinessError, type BusinessErrorDetails } from "../../../src/contracts/errors.js";
import { slotRules } from "../../../src/domain/slots.js";
import { at, DEFAULT_NOW } from "../../helpers/time.js";

const TUESDAY = "2027-01-05";

/** "12:00" on `date` as a timestamp. */
function timeOn(date: string, time: string) {
  return at(`${date}T${time}:00Z`);
}

/** Free starts on `date` as "HH:MM", for a car booked at the given starts that day. */
function freeStarts(date: string, bookedStarts: string[] = [], now = DEFAULT_NOW): string[] {
  const busyHours = new Set(
    bookedStarts.flatMap((start) => slotRules.hoursOf(timeOn(date, start))),
  );
  return slotRules.freeStartTimes(timeOn(date, "00:00"), now, busyHours).map((start) => {
    const text = new Date(start).toISOString();
    expect(text.slice(0, 10)).toBe(date);
    return text.slice(11, 16);
  });
}

function dayError(date: string, now = DEFAULT_NOW): BusinessErrorDetails | null {
  try {
    slotRules.assertBookableDay(timeOn(date, "00:00"), now);
    return null;
  } catch (error) {
    if (error instanceof BusinessError) return error.details;
    throw error;
  }
}

describe("slot length", () => {
  test("a slot occupies its two hours and ends 2 hours after its start", () => {
    const noon = timeOn(TUESDAY, "12:00");
    expect(slotRules.hoursOf(noon)).toEqual([noon, timeOn(TUESDAY, "13:00")]);
    expect(slotRules.slotEnd(noon)).toBe(timeOn(TUESDAY, "14:00"));
  });
});

describe("freeStartTimes", () => {
  test("O-1 a booking at 12:00 blocks 11:00, 12:00 and 13:00", () => {
    expect(freeStarts(TUESDAY, ["12:00"])).toEqual(["09:00", "10:00", "14:00", "15:00"]);
  });

  test("O-2 slots that only touch a booking stay free", () => {
    expect(freeStarts(TUESDAY, ["12:00"])).toEqual(expect.arrayContaining(["10:00", "14:00"]));
  });

  test("O-3 14:00 is not free when only one hour is left before the next booking", () => {
    expect(freeStarts(TUESDAY, ["12:00", "15:00"])).toEqual(["09:00", "10:00"]);
  });

  test("O-5 a car without bookings has all 7 starts", () => {
    expect(freeStarts(TUESDAY)).toEqual([
      "09:00",
      "10:00",
      "11:00",
      "12:00",
      "13:00",
      "14:00",
      "15:00",
    ]);
  });

  test("O-6 a day with a booking at 12:00 lists the remaining starts in time order", () => {
    expect(freeStarts(TUESDAY, ["12:00"])).toEqual(["09:00", "10:00", "14:00", "15:00"]);
  });

  test("O-7 bookings at 10:00, 12:00 and 14:00 leave no free start", () => {
    expect(freeStarts(TUESDAY, ["10:00", "12:00", "14:00"])).toEqual([]);
  });

  test("O-8 today lists only starts after now", () => {
    expect(freeStarts("2027-01-04")).toEqual(["11:00", "12:00", "13:00", "14:00", "15:00"]);
  });

  test("O-9 today at 15:00 has no free start, but is not an error", () => {
    const now = at("2027-01-04T15:00:00Z");
    expect(dayError("2027-01-04", now)).toBeNull();
    expect(freeStarts("2027-01-04", [], now)).toEqual([]);
  });

  test("O-10 the last day lists only starts within 14 days", () => {
    expect(dayError("2027-01-18")).toBeNull();
    expect(freeStarts("2027-01-18")).toEqual(["09:00", "10:00"]);
  });

  test("a booking on another day does not block the same hours", () => {
    const wednesdayNoon = slotRules.hoursOf(timeOn("2027-01-06", "12:00"));
    const starts = slotRules.freeStartTimes(
      timeOn(TUESDAY, "00:00"),
      DEFAULT_NOW,
      new Set(wednesdayNoon),
    );
    expect(starts).toHaveLength(7);
  });
});

describe("assertBookableDay", () => {
  test("O-11 rejects a day before today, although it is also a Sunday", () => {
    expect(dayError("2027-01-03")).toEqual({ code: "SLOT_IN_PAST", now: DEFAULT_NOW });
  });

  test("O-11 rejects a day after the 14-day limit", () => {
    expect(dayError("2027-01-19")).toEqual({
      code: "SLOT_TOO_FAR",
      latest: at("2027-01-18T10:00:00Z"),
    });
  });

  test("O-11 rejects a weekend", () => {
    expect(dayError("2027-01-09")).toEqual({ code: "INVALID_SLOT" });
    expect(dayError("2027-01-10")).toEqual({ code: "INVALID_SLOT" });
  });

  test("reports SLOT_TOO_FAR before INVALID_SLOT", () => {
    expect(dayError("2027-01-23")?.code).toBe("SLOT_TOO_FAR");
  });
});
