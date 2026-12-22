import type { Booking } from "../../../src/contracts/types.js";
import { CARS } from "../../helpers/cars.js";
import { at, DEFAULT_NOW } from "../../helpers/time.js";

export const NOON = at("2027-01-05T12:00:00Z");
export const ONE_PM = at("2027-01-05T13:00:00Z");
export const TWO_PM = at("2027-01-05T14:00:00Z");
export const THREE_PM = at("2027-01-05T15:00:00Z");

/** A 12:00 booking of the Corolla. */
export const booking: Booking = {
  id: "booking-1",
  vin: CARS.corolla.vin,
  slotStart: NOON,
  customerName: "Anna Smith",
  customerEmail: "anna@example.com",
  customerPhone: "+14155550123",
  createdAt: DEFAULT_NOW,
};
