import { BusinessError } from "../contracts/errors.js";
import type { RegisterTool, ToolDeps } from "../contracts/tools.js";
import type { Booking, BookingRequest, Car, Timestamp } from "../contracts/types.js";
import {
  BOOK_TEST_DRIVE_DESCRIPTION,
  BOOK_TEST_DRIVE_NAME,
  type BookTestDriveInput,
  type BookTestDriveOutput,
  bookTestDriveInput,
  bookTestDriveOutput,
} from "./book-test-drive.schema.js";
import { formatUtc, toToolError } from "./errors.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export const registerBookTestDrive: RegisterTool = (server, deps) => {
  server.registerTool(
    BOOK_TEST_DRIVE_NAME,
    {
      description: BOOK_TEST_DRIVE_DESCRIPTION,
      inputSchema: bookTestDriveInput,
      outputSchema: bookTestDriveOutput,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (input) => {
      try {
        const output = bookTestDrive(toRequest(input), deps);
        return {
          structuredContent: output,
          content: [{ type: "text", text: JSON.stringify(output) }],
        };
      } catch (error) {
        return toToolError(error);
      }
    },
  );
};

function toRequest(input: BookTestDriveInput): BookingRequest {
  return {
    id: input.idempotencyKey,
    vin: input.vin,
    slotStart: input.slotStart,
    customerName: input.customerName,
    customerEmail: input.customerEmail ?? null,
    customerPhone: input.customerPhone ?? null,
  };
}

/** Runs the checks in the order of spec section 4, in one write transaction. */
function bookTestDrive(request: BookingRequest, deps: ToolDeps): BookTestDriveOutput {
  const { clock, repository, slots } = deps;
  return repository.transaction(() => {
    const original = repository.findBooking(request.id);
    if (original) return replay(original, request, deps);

    // Read here, not earlier: waiting for the write lock takes time, and the slot may start meanwhile.
    const now = clock();
    slots.assertBookable(request.slotStart, now);
    const car = findCarForSale(request.vin, deps);
    const booking = { ...request, createdAt: now };
    insertOrThrow(booking, deps);
    return toOutput(booking, car, deps, false);
  });
}

/** Returns the original booking, even if its slot has started or its car has been sold since. */
function replay(original: Booking, request: BookingRequest, deps: ToolDeps): BookTestDriveOutput {
  if (!isSameRequest(original, request)) {
    throw new BusinessError({ code: "IDEMPOTENCY_KEY_REUSED" });
  }
  const found = deps.repository.findCar(original.vin);
  if (!found) throw new Error("The car of a stored booking is missing");
  return toOutput(original, found.car, deps, true);
}

function isSameRequest(a: BookingRequest, b: BookingRequest): boolean {
  return (
    a.vin === b.vin &&
    a.slotStart === b.slotStart &&
    a.customerName === b.customerName &&
    a.customerEmail === b.customerEmail &&
    a.customerPhone === b.customerPhone
  );
}

function findCarForSale(vin: string, { repository }: ToolDeps): Car {
  const found = repository.findCar(vin);
  if (!found) throw new BusinessError({ code: "VIN_NOT_FOUND", vin });
  if (found.sold) throw new BusinessError({ code: "CAR_SOLD", vin });
  return found.car;
}

function insertOrThrow(booking: Booking, { repository, slots }: ToolDeps): void {
  const day = startOfDay(booking.slotStart);
  // Read before the insert: a failed insert may leave one of its own hours in the open transaction.
  const busyHours = repository.busyHoursOn(day).get(booking.vin) ?? new Set();
  if (repository.insertBooking(booking, slots.hoursOf(booking.slotStart)) === "hour_taken") {
    const freeStartTimes = slots.freeStartTimes(day, booking.createdAt, busyHours);
    throw new BusinessError({ code: "SLOT_TAKEN", freeStartTimes });
  }
}

function startOfDay(time: Timestamp): Timestamp {
  return time - (time % DAY_MS);
}

/** Leaves out the customer's name and contact details on purpose. */
function toOutput(
  booking: Booking,
  car: Car,
  { slots }: ToolDeps,
  replayed: boolean,
): BookTestDriveOutput {
  return {
    bookingId: booking.id,
    vin: car.vin,
    make: car.make,
    model: car.model,
    year: car.year,
    slotStart: formatUtc(booking.slotStart),
    slotEnd: formatUtc(slots.slotEnd(booking.slotStart)),
    createdAt: formatUtc(booking.createdAt),
    replayed,
  };
}
