import type { SlotRules } from "../contracts/slots.js";

function notImplemented(): never {
  throw new Error("Not implemented: step 1, agent A");
}

export const slotRules: SlotRules = {
  assertBookable: notImplemented,
  assertBookableDay: notImplemented,
  slotEnd: notImplemented,
  hoursOf: notImplemented,
  freeStartTimes: notImplemented,
};
