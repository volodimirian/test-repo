import type { DatabaseSync } from "node:sqlite";
import type { Repository } from "../contracts/repository.js";

function notImplemented(): never {
  throw new Error("Not implemented: step 1, agent B");
}

export function createRepository(_db: DatabaseSync): Repository {
  return {
    searchCars: notImplemented,
    findCar: notImplemented,
    busyHoursOn: notImplemented,
    findBooking: notImplemented,
    insertBooking: notImplemented,
    transaction: notImplemented,
  };
}
