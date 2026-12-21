import { z } from "zod";
import { slotStartSchema, vinSchema } from "./common.schema.js";

export const BOOK_TEST_DRIVE_NAME = "book_test_drive";

export const BOOK_TEST_DRIVE_DESCRIPTION =
  "Book a 2-hour test drive for one car. Get the `vin` from `search_inventory`; never guess " +
  "it. It can start at any whole hour from 09:00 to 15:00 UTC, Monday to Friday, up to 14 " +
  "days ahead; use `search_inventory` with `availableOn` to see free times. Ask the customer " +
  "for their name and an email or phone number; do not invent them. Create a new UUID as " +
  "`idempotencyKey` for each new booking, and reuse the same key only when retrying the same " +
  "request. If the slot is taken, offer one of the free times in the error message or another " +
  "car.";

export const bookTestDriveInput = z
  .strictObject({
    vin: vinSchema.describe("VIN of the car, from search_inventory. Example: WVWZZZ1JZXW000001"),
    slotStart: slotStartSchema.describe(
      "Start of the test drive in UTC, on a whole hour. Example: 2027-01-05T14:00:00Z",
    ),
    customerName: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe("Customer's name as they gave it. Example: Anna Smith"),
    customerEmail: z
      .email()
      .max(254)
      .toLowerCase()
      .optional()
      .describe("Customer's email. Required if there is no phone. Example: anna@example.com"),
    customerPhone: z
      .string()
      .regex(/^\+[1-9]\d{7,14}$/, "Must be + and 8 to 15 digits, like +14155550123")
      .optional()
      .describe(
        "Customer's phone in international format, no spaces. Required if there is no email. " +
          "Example: +14155550123",
      ),
    idempotencyKey: z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,64}$/, "Must be 8 to 64 letters, digits, - or _")
      .describe(
        "New UUID for each new booking; the same value only when retrying the same request. " +
          "Example: 3f2b8c1e-6d4a-4f7b-9a55-0c1d2e3f4a5b",
      ),
  })
  .refine((v) => v.customerEmail !== undefined || v.customerPhone !== undefined, {
    path: ["customerEmail"],
    error: "Provide customerEmail or customerPhone",
  });

export const bookTestDriveOutput = z.object({
  bookingId: z.string(),
  vin: z.string(),
  make: z.string(),
  model: z.string(),
  year: z.number().int(),
  slotStart: z.string(),
  slotEnd: z.string(),
  createdAt: z.string(),
  replayed: z
    .boolean()
    .describe("True if this key was already used and the original booking is returned"),
});

export type BookTestDriveInput = z.output<typeof bookTestDriveInput>;
export type BookTestDriveOutput = z.output<typeof bookTestDriveOutput>;
