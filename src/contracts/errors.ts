import type { Timestamp } from "./types.js";

/** Expected failures, each with the facts its message needs. The text is written in `tools/errors.ts`. */
export type BusinessErrorDetails =
  | { code: "SLOT_IN_PAST"; now: Timestamp }
  | { code: "SLOT_TOO_FAR"; latest: Timestamp }
  | { code: "INVALID_SLOT" }
  | { code: "VIN_NOT_FOUND"; vin: string }
  | { code: "CAR_SOLD"; vin: string }
  | { code: "SLOT_TAKEN"; freeStartTimes: Timestamp[] }
  | { code: "IDEMPOTENCY_KEY_REUSED" };

/** Any other thrown error is reported to the client as `INTERNAL_ERROR`, without its message. */
export class BusinessError extends Error {
  readonly details: BusinessErrorDetails;

  constructor(details: BusinessErrorDetails) {
    super(details.code);
    this.name = "BusinessError";
    this.details = details;
  }
}
