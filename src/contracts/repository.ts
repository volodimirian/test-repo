import type { BodyType, Booking, Car, FuelType, Timestamp } from "./types.js";

export interface CarFilters {
  make?: string | undefined;
  model?: string | undefined;
  yearMin?: number | undefined;
  yearMax?: number | undefined;
  priceMax?: number | undefined;
  bodyType?: BodyType | undefined;
  fuelType?: FuelType | undefined;
}

/** All database access, implemented in `db/repository.ts`. Methods are synchronous, like `node:sqlite`. */
export interface Repository {
  /**
   * Every unsold car matching the filters, sorted by price, then VIN.
   * Cars booked during any of `freeDuring` are left out. The caller applies the limit.
   */
  searchCars(filters: CarFilters, freeDuring?: readonly Timestamp[]): Car[];

  /** Finds sold cars too, so the caller can tell CAR_SOLD from VIN_NOT_FOUND. */
  findCar(vin: string): { car: Car; sold: boolean } | null;

  /** Booked hours on one day, by VIN. Cars with no bookings that day are absent. */
  busyHoursOn(day: Timestamp): Map<string, Set<Timestamp>>;

  findBooking(id: string): Booking | null;

  /**
   * Stores a booking and its occupied hours. Returns "hour_taken" if the car is already booked
   * in one of them; the caller must then throw, so that the transaction rolls back.
   */
  insertBooking(booking: Booking, hours: readonly Timestamp[]): "inserted" | "hour_taken";

  /** Runs `work` in one write transaction (`BEGIN IMMEDIATE`). Rolls back if it throws. */
  transaction<T>(work: () => T): T;
}
