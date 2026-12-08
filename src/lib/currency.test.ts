import { describe, expect, it } from "vitest";
import { CURRENCIES, formatMoney, formatMoneyCompact, fromMinor, toMinor } from "./currency";

describe("toMinor", () => {
  it("parses decimal strings without float maths", () => {
    expect(toMinor("0.1", "INR")).toBe(10);
    expect(toMinor("1234.5", "INR")).toBe(123450);
    expect(toMinor("1,234.50", "INR")).toBe(123450);
    expect(toMinor("1,23,456", "INR")).toBe(12345600);
    expect(toMinor(" 350 ", "INR")).toBe(35000);
    expect(toMinor(".5", "USD")).toBe(50);
    expect(toMinor("5.", "USD")).toBe(500);
    expect(toMinor("0.29", "USD")).toBe(29); // 0.29 * 100 = 28.999… in floats
    expect(toMinor("1.15", "USD")).toBe(115);
  });
  it("handles JPY (no minor unit)", () => {
    expect(toMinor("1234", "JPY")).toBe(1234);
    expect(toMinor("1,234", "JPY")).toBe(1234);
    expect(toMinor("12.5", "JPY")).toBeNull();
  });
  it("rejects invalid input", () => {
    expect(toMinor("1.234", "INR")).toBeNull();
    for (const bad of ["", " ", "abc", "-5", "1.2.3", "1e3", "₹100", ".", "1,,2", "12,34,5"]) {
      expect(toMinor(bad, "INR")).toBeNull();
    }
  });
});

describe("fromMinor / formatMoney", () => {
  it("round-trips", () => {
    expect(fromMinor(123450, "INR")).toBe("1234.50");
    expect(fromMinor(5, "INR")).toBe("0.05");
    expect(fromMinor(-33334, "INR")).toBe("-333.34");
    expect(fromMinor(1234, "JPY")).toBe("1234");
    for (const m of [0, 1, 99, 100, 123456789]) {
      expect(toMinor(fromMinor(m, "EUR"), "EUR")).toBe(m);
    }
  });
  it("formats with Intl", () => {
    expect(formatMoney(123450, "INR")).toBe("₹1,234.50");
    expect(formatMoney(12345600, "INR")).toBe("₹1,23,456.00");
    expect(formatMoney(123450, "USD")).toBe("$1,234.50");
    expect(formatMoney(1234, "JPY")).toBe("¥1,234");
    expect(formatMoneyCompact(300000, "INR")).toBe("₹3,000");
    expect(formatMoneyCompact(33334, "INR")).toBe("₹333.34");
  });
  it("lists the nine supported currencies", () => {
    expect(CURRENCIES.map((c) => c.code)).toEqual([
      "INR", "USD", "EUR", "GBP", "AED", "SGD", "THB", "AUD", "JPY",
    ]);
    expect(CURRENCIES.filter((c) => c.exponent !== 2).map((c) => c.code)).toEqual(["JPY"]);
  });
});
