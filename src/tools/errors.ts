import type { CallToolResult } from "@modelcontextprotocol/server";
import { BusinessError, type BusinessErrorDetails } from "../contracts/errors.js";
import { FIRST_START_HOUR, LAST_START_HOUR } from "../contracts/slots.js";
import type { Timestamp } from "../contracts/types.js";

/** Turns any thrown error into the tool result the LLM reads: `CODE: message`. */
export function toToolError(error: unknown): CallToolResult {
  if (error instanceof BusinessError) {
    return errorResult(error.details.code, messageFor(error.details));
  }
  logUnexpected(error);
  return errorResult(
    "INTERNAL_ERROR",
    "The request failed because of a problem in the server. Try again later.",
  );
}

/** Writes a timestamp the way tools show times: `2027-01-05T14:00:00Z`, without milliseconds. */
export function formatUtc(timestamp: Timestamp): string {
  return new Date(timestamp).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function errorResult(code: string, message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: `${code}: ${message}` }] };
}

/** The switch has no default, so a new error code does not compile until it has a message. */
function messageFor(details: BusinessErrorDetails): string {
  switch (details.code) {
    case "SLOT_IN_PAST":
      return `This time has already passed. It is now ${formatUtc(details.now)}. Choose a later slot.`;
    case "SLOT_TOO_FAR":
      return `This time is too far ahead. The latest time that can be booked is ${formatUtc(details.latest)}. Choose an earlier slot.`;
    case "INVALID_SLOT":
      return `Test drives start on a whole hour from ${formatHour(FIRST_START_HOUR)} to ${formatHour(LAST_START_HOUR)} UTC, Monday to Friday. Choose one of these times.`;
    case "VIN_NOT_FOUND":
      return `There is no car with VIN ${details.vin}. Use search_inventory to get a valid VIN.`;
    case "CAR_SOLD":
      return `The car with VIN ${details.vin} has been sold. Use search_inventory to find another car.`;
    case "SLOT_TAKEN":
      return slotTakenMessage(details.freeStartTimes);
    case "IDEMPOTENCY_KEY_REUSED":
      return "This idempotencyKey already belongs to a booking with different details. Use a new key for a new booking.";
  }
}

function slotTakenMessage(freeStartTimes: Timestamp[]): string {
  if (freeStartTimes.length === 0) {
    return "This car is already booked at that time and has no free start times left that day. Offer another day or another car.";
  }
  const times = freeStartTimes.map(formatUtc).join(", ");
  return `This car is already booked at that time. Free start times that day: ${times}. Offer one of these or another car.`;
}

function formatHour(hour: number): string {
  return `${String(hour).padStart(2, "0")}:00`;
}

/** Logs the error's name and location only: its message may contain SQL or customer data. */
function logUnexpected(error: unknown): void {
  if (error instanceof Error) {
    console.error(`Unexpected ${error.name} ${firstStackFrame(error)}`);
  } else {
    console.error(`Unexpected thrown value of type ${typeof error}`);
  }
}

/** The stack starts with the message, so skip past it before looking for the first `at file:1:2`. */
function firstStackFrame({ stack = "", message }: Error): string {
  const messageStart = stack.indexOf(message);
  if (messageStart === -1) return "at unknown location";
  const frames = stack.slice(messageStart + message.length);
  return frames.match(/^\s+(at .+:\d+:\d+\)?)$/m)?.[1] ?? "at unknown location";
}
