import { z } from "zod";
import type { Timestamp } from "../contracts/types.js";

export const vinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NPR-Z0-9]{17}$/, "VIN must be 17 letters and digits, without I, O or Q");

/** Format only. Opening hours, weekends and the 14-day limit are business rules, not schema rules. */
export const slotStartSchema = z.iso
  .datetime({
    precision: 0,
    error: "Must be a real UTC date and time like 2027-01-05T14:00:00Z",
  })
  .transform((text): Timestamp => Date.parse(text));
