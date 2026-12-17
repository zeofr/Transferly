import { describe, expect, it } from "vitest";
import { toErrorCode } from "@/lib/errors";
import { cleanAccountNumber, formatINR, formatSigned, fromPaise, parseAmount, toPaise } from "@/lib/money";
import { accountSchema, registerSchema, transferSchema } from "@/lib/validations";

describe("money", () => {
  it.each([
    ["0", "₹0.00"], ["5.5", "₹5.50"], ["999.99", "₹999.99"], ["1000", "₹1,000.00"],
    ["123456.7", "₹1,23,456.70"], ["10000000.00", "₹1,00,00,000.00"],
    ["99999999999999999.99", "₹99,99,99,99,99,99,99,999.99"],
  ])("formats %s as %s", (input, out) => expect(formatINR(input)).toBe(out));

  it.each([["₹1,23,456.50", "123456.50"], [" 500 ", "500"], ["0.1", "0.1"], ["123,456.50", "123456.50"], ["12,500", "12500"], ["1,00,00,000", "10000000"], ["₹ 99", "99"]])("parses %s", (i, o) =>
    expect(parseAmount(i)).toBe(o));

  it.each(["", "-5", "abc", "1.999", "1e3", "NaN", "12.3.4", "1,5", "12,50", "1 50", "5,0,0", "1,2345", ",500", "500,"])("refuses %j", (i) => expect(parseAmount(i)).toBeNull());

  it("converts to and from paise exactly", () => {
    expect(fromPaise(toPaise("0.1") + toPaise("0.2"))).toBe("0.30");
    expect(fromPaise(toPaise("0.05"))).toBe("0.05");
  });

  it("signs transactions", () => {
    expect(formatSigned("CREDIT", "500")).toBe("+ ₹500.00");
    expect(formatSigned("DEBIT", "500")).toBe("− ₹500.00");
  });
});

describe("validation", () => {
  it("cleans account numbers", () => {
    expect(cleanAccountNumber("1234 5678-9012")).toBe("123456789012");
    expect(cleanAccountNumber("12345")).toBeNull();
  });

  it("validates transfers", () => {
    const base = { sourceId: crypto.randomUUID(), recipient: "123456789012", amount: "10", note: "" };
    expect(transferSchema.safeParse(base).success).toBe(true);
    for (const patch of [{ amount: "0" }, { amount: "0.00" }, { amount: "-1" }, { recipient: "1" }, { sourceId: "" }, { note: "x".repeat(141) }]) {
      expect(transferSchema.safeParse({ ...base, ...patch }).success).toBe(false);
    }
  });

  it("allows a zero or blank opening balance", () => {
    const key = crypto.randomUUID();
    expect(accountSchema.parse({ name: "Rent", opening: "", key }).opening).toBe("0");
    expect(accountSchema.safeParse({ name: "Rent", opening: "-1", key }).success).toBe(false);
  });

  it("requires matching passwords", () => {
    expect(registerSchema.safeParse({ fullName: "A", email: "a@b.co", password: "longenough", confirmPassword: "different" }).success).toBe(false);
  });
});

describe("errors", () => {
  it("passes through known database codes only", () => {
    expect(toErrorCode({ code: "P0001", message: "INSUFFICIENT_FUNDS" })).toBe("INSUFFICIENT_FUNDS");
    expect(toErrorCode({ code: "P0001", message: "something else" })).toBe("UNKNOWN");
    expect(toErrorCode({ code: "23505", message: "duplicate key value" })).toBe("UNKNOWN");
    expect(toErrorCode({ message: "fetch failed" })).toBe("UNKNOWN");
  });
});
