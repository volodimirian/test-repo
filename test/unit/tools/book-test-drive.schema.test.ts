import { describe, expect, test } from "vitest";
import { bookTestDriveInput } from "../../../src/tools/book-test-drive.schema.js";
import { CARS } from "../../helpers/cars.js";
import { invalidFields } from "./schema-helpers.js";

const { vin } = CARS.corolla;
const required = {
  vin,
  slotStart: "2027-01-05T14:00:00Z",
  customerName: "Anna Smith",
  idempotencyKey: "key-0001",
};
const customerEmail = "anna@example.com";
const customerPhone = "+14155550123";
const valid = { ...required, customerEmail };

const parse = (input: unknown) => bookTestDriveInput.parse(input);
const fieldsRejectedIn = (input: unknown) => invalidFields(bookTestDriveInput, input);

/** Builds a valid email of the given length, which must be 200 or more. */
function emailOfLength(length: number): string {
  const start = `${"a".repeat(60)}@${"b".repeat(60)}.${"c".repeat(60)}.`;
  const end = ".com";
  return start + "d".repeat(length - start.length - end.length) + end;
}

describe("slotStart", () => {
  test("is converted to a timestamp", () => {
    expect(parse(valid).slotStart).toBe(1_799_157_600_000);
  });

  test.each([
    ["S-12", "2027-01-05T11:00:00+02:00"],
    ["S-13", "2027-01-05"],
    ["S-13", "2027-01-05T09:00:00"],
    ["S-14", "2027-02-29T09:00:00Z"],
    ["milliseconds", "2027-01-05T14:00:00.000Z"],
  ])("%s: rejects %s", (_id, slotStart) => {
    expect(fieldsRejectedIn({ ...valid, slotStart })).toEqual(["slotStart"]);
  });
});

describe("vin", () => {
  test.each([vin.slice(0, 16), `${vin}0`])("B-20: rejects the wrong length, %s", (value) => {
    expect(fieldsRejectedIn({ ...valid, vin: value })).toEqual(["vin"]);
  });

  test.each(["I", "O", "Q"])("B-21: rejects the letter %s", (letter) => {
    expect(fieldsRejectedIn({ ...valid, vin: letter + vin.slice(1) })).toEqual(["vin"]);
  });

  test("B-22: is trimmed and upper-cased", () => {
    expect(parse({ ...valid, vin: vin.toLowerCase() }).vin).toBe(vin);
    expect(parse({ ...valid, vin: `  ${vin} ` }).vin).toBe(vin);
  });
});

describe("customerName", () => {
  test.each([1, 100])("B-25: accepts %i characters", (length) => {
    const customerName = "a".repeat(length);
    expect(parse({ ...valid, customerName }).customerName).toBe(customerName);
  });

  test.each([
    ["empty", ""],
    ["only spaces", "   "],
    ["101 characters", "a".repeat(101)],
  ])("B-25: rejects %s", (_case, customerName) => {
    expect(fieldsRejectedIn({ ...valid, customerName })).toEqual(["customerName"]);
  });

  test("is trimmed", () => {
    expect(parse({ ...valid, customerName: "  Anna Smith " }).customerName).toBe("Anna Smith");
  });
});

describe("customer contact", () => {
  test.each([
    ["email only", { customerEmail }],
    ["phone only", { customerPhone }],
    ["both", { customerEmail, customerPhone }],
  ])("B-26: accepts %s", (_case, contact) => {
    expect(parse({ ...required, ...contact })).toMatchObject(contact);
  });

  test("B-27: rejects neither, with a message naming both fields", () => {
    const message = bookTestDriveInput.safeParse(required).error?.issues[0]?.message;
    expect(message).toContain("customerEmail");
    expect(message).toContain("customerPhone");
  });

  test.each(["+12345678", "+123456789012345"])("B-28: accepts phone %s", (phone) => {
    expect(parse({ ...required, customerPhone: phone }).customerPhone).toBe(phone);
  });

  test.each([
    ["7 digits", "+1234567"],
    ["16 digits", "+1234567890123456"],
    ["no +", "14155550123"],
    ["a leading 0", "+04155550123"],
  ])("B-28: rejects a phone with %s", (_case, phone) => {
    expect(fieldsRejectedIn({ ...required, customerPhone: phone })).toEqual(["customerPhone"]);
  });

  test.each(["anna", "anna@", "@example.com", "anna smith@example.com"])(
    "B-29: rejects email %s",
    (email) => {
      expect(fieldsRejectedIn({ ...required, customerEmail: email })).toEqual(["customerEmail"]);
    },
  );

  test("email has at most 254 characters", () => {
    expect(fieldsRejectedIn({ ...required, customerEmail: emailOfLength(254) })).toEqual([]);
    expect(fieldsRejectedIn({ ...required, customerEmail: emailOfLength(255) })).toEqual([
      "customerEmail",
    ]);
  });

  test("email is lower-cased", () => {
    const input = { ...required, customerEmail: "Anna@Example.COM" };
    expect(parse(input).customerEmail).toBe("anna@example.com");
  });
});

describe("idempotencyKey", () => {
  test.each(["Key_-123", "k".repeat(64)])("B-30: accepts %s unchanged", (idempotencyKey) => {
    expect(parse({ ...valid, idempotencyKey }).idempotencyKey).toBe(idempotencyKey);
  });

  test.each([
    ["7 characters", "k".repeat(7)],
    ["65 characters", "k".repeat(65)],
    ["a space", "key 0001"],
  ])("B-30: rejects %s", (_case, idempotencyKey) => {
    expect(fieldsRejectedIn({ ...valid, idempotencyKey })).toEqual(["idempotencyKey"]);
  });
});

test.each(Object.keys(required))("B-31: names %s when it is missing", (field) => {
  expect(fieldsRejectedIn({ ...valid, [field]: undefined })).toEqual([field]);
});

test("rejects an unknown field and names it", () => {
  expect(fieldsRejectedIn({ ...valid, notes: "call me" })).toEqual(["notes"]);
});
