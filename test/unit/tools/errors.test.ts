import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { BusinessError, type BusinessErrorDetails } from "../../../src/contracts/errors.js";
import { formatUtc, toToolError } from "../../../src/tools/errors.js";
import { UNKNOWN_VIN } from "../../helpers/cars.js";
import { at } from "../../helpers/time.js";

/** The text of an error result, after checking that it is one. */
function errorText(error: unknown): string {
  const result = toToolError(error);
  expect(result).toEqual({
    isError: true,
    content: [{ type: "text", text: expect.any(String) }],
  });
  const [block] = result.content;
  return block?.type === "text" ? block.text : "";
}

const businessText = (details: BusinessErrorDetails) => errorText(new BusinessError(details));

test("formatUtc writes UTC text without milliseconds", () => {
  expect(formatUtc(at("2027-01-05T14:00:00Z"))).toBe("2027-01-05T14:00:00Z");
  expect(formatUtc(at("2027-01-05T14:00:00.789Z"))).toBe("2027-01-05T14:00:00Z");
});

describe("business error messages", () => {
  test("SLOT_IN_PAST gives the current time and asks for a later slot", () => {
    const text = businessText({ code: "SLOT_IN_PAST", now: at("2027-01-04T10:00:00.123Z") });
    expect(text).toMatch(/^SLOT_IN_PAST: /);
    expect(text).toContain("2027-01-04T10:00:00Z");
    expect(text).toContain("later slot");
  });

  test("SLOT_TOO_FAR gives the latest time that can be booked", () => {
    const text = businessText({ code: "SLOT_TOO_FAR", latest: at("2027-01-18T10:00:00Z") });
    expect(text).toMatch(/^SLOT_TOO_FAR: /);
    expect(text).toContain("latest time that can be booked is 2027-01-18T10:00:00Z");
  });

  test("INVALID_SLOT gives the allowed start times", () => {
    const text = businessText({ code: "INVALID_SLOT" });
    expect(text).toMatch(/^INVALID_SLOT: /);
    expect(text).toContain("whole hour from 09:00 to 15:00 UTC, Monday to Friday");
  });

  test("VIN_NOT_FOUND points to search_inventory", () => {
    const text = businessText({ code: "VIN_NOT_FOUND", vin: UNKNOWN_VIN });
    expect(text).toMatch(/^VIN_NOT_FOUND: /);
    expect(text).toContain(UNKNOWN_VIN);
    expect(text).toContain("search_inventory");
  });

  test("CAR_SOLD asks to search for another car", () => {
    const text = businessText({ code: "CAR_SOLD", vin: UNKNOWN_VIN });
    expect(text).toMatch(/^CAR_SOLD: /);
    expect(text).toContain("search_inventory to find another car");
  });

  test("SLOT_TAKEN lists the free start times", () => {
    const freeStartTimes = [at("2027-01-05T09:00:00Z"), at("2027-01-05T14:00:00Z")];
    const text = businessText({ code: "SLOT_TAKEN", freeStartTimes });
    expect(text).toMatch(/^SLOT_TAKEN: /);
    expect(text).toContain("2027-01-05T09:00:00Z, 2027-01-05T14:00:00Z");
  });

  test("SLOT_TAKEN says when no start time is left that day", () => {
    const text = businessText({ code: "SLOT_TAKEN", freeStartTimes: [] });
    expect(text).toMatch(/^SLOT_TAKEN: /);
    expect(text).toContain("no free start times left that day");
  });

  test("IDEMPOTENCY_KEY_REUSED asks for a new key", () => {
    const text = businessText({ code: "IDEMPOTENCY_KEY_REUSED" });
    expect(text).toMatch(/^IDEMPOTENCY_KEY_REUSED: /);
    expect(text).toContain("new key for a new booking");
  });
});

describe("INTERNAL_ERROR", () => {
  const SAFE_TEXT =
    "INTERNAL_ERROR: The request failed because of a problem in the server. Try again later.";
  const log = vi.spyOn(console, "error");
  const stdout = vi.spyOn(process.stdout, "write");

  beforeEach(() => {
    log.mockReset();
    stdout.mockClear();
  });
  afterEach(() => {
    expect(stdout).not.toHaveBeenCalled();
  });

  test("leaks no message, stack or SQL, and logs only the name and location", () => {
    const error = new TypeError("INSERT INTO bookings VALUES ('Anna', 'anna@example.com')");

    expect(errorText(error)).toBe(SAFE_TEXT);
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]).toEqual([
      expect.stringMatching(/^Unexpected TypeError at .*errors\.test\.ts:\d+:\d+\)?$/),
    ]);
  });

  test("logs no part of a message that looks like a stack frame", () => {
    errorText(new Error("failed\n    at anna@example.com:1:2"));
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0]).toEqual([
      expect.stringMatching(/^Unexpected Error at .*errors\.test\.ts:\d+:\d+\)?$/),
    ]);
  });

  test("logs no location when the stack does not contain the current message", () => {
    const error = new Error("changed");
    error.stack = "Error: failed\n    at anna@example.com:1:2\n    at book (/app/book.js:1:2)";
    errorText(error);
    expect(log.mock.calls).toEqual([["Unexpected Error at unknown location"]]);
  });

  test.each(["anna@example.com", undefined, null, { email: "anna@example.com" }])(
    "handles a thrown value that is not an Error: %j",
    (thrown) => {
      expect(errorText(thrown)).toBe(SAFE_TEXT);
      expect(log.mock.calls).toEqual([[`Unexpected thrown value of type ${typeof thrown}`]]);
    },
  );
});
