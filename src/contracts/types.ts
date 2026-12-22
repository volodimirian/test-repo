/**
 * Unix time in milliseconds, the same number as `Date.now()`. Always UTC, so it needs no time zone.
 * It holds the full date and time: 1799157600000 is 2027-01-05 14:00 UTC.
 */
export type Timestamp = number;

/** Source of "now". Domain and tool code must use this instead of `Date.now()`. */
export type Clock = () => Timestamp;

export const BODY_TYPES = [
  "sedan",
  "hatchback",
  "wagon",
  "suv",
  "coupe",
  "convertible",
  "van",
  "pickup",
] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export const FUEL_TYPES = ["petrol", "diesel", "hybrid", "electric"] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

export interface Car {
  vin: string;
  make: string;
  model: string;
  year: number;
  price: number;
  bodyType: BodyType;
  fuelType: FuelType;
}

/** What the customer asked for, after normalisation. Used to detect a reused id. */
export interface BookingRequest {
  /** Sent by the client. The same id never creates a second booking. */
  id: string;
  vin: string;
  slotStart: Timestamp;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string | null;
}

export interface Booking extends BookingRequest {
  createdAt: Timestamp;
}
