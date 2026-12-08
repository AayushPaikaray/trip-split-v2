export interface CurrencyInfo {
  code: string;
  exponent: number;
  symbol: string;
  name: string;
}

export const CURRENCIES: CurrencyInfo[] = [
  { code: "INR", exponent: 2, symbol: "₹", name: "Indian Rupee" },
  { code: "USD", exponent: 2, symbol: "$", name: "US Dollar" },
  { code: "EUR", exponent: 2, symbol: "€", name: "Euro" },
  { code: "GBP", exponent: 2, symbol: "£", name: "British Pound" },
  { code: "AED", exponent: 2, symbol: "AED", name: "UAE Dirham" },
  { code: "SGD", exponent: 2, symbol: "S$", name: "Singapore Dollar" },
  { code: "THB", exponent: 2, symbol: "฿", name: "Thai Baht" },
  { code: "AUD", exponent: 2, symbol: "A$", name: "Australian Dollar" },
  { code: "JPY", exponent: 0, symbol: "¥", name: "Japanese Yen" },
];

export function currencyInfo(code: string): CurrencyInfo | undefined {
  return CURRENCIES.find((c) => c.code === code);
}

export function currencyExponent(code: string): number {
  return currencyInfo(code)?.exponent ?? 2;
}

/**
 * Parse a user-typed decimal string into minor units without any float
 * multiplication. Returns null for invalid input, negatives, or more decimal
 * places than the currency has.
 */
export function toMinor(input: string, currency: string): number | null {
  const exp = currencyExponent(currency);
  const raw = input.trim();
  if (raw.includes(",") && !/^\d{1,3}(,\d{2,3})+(\.\d*)?$/.test(raw)) return null;
  const s = raw.replace(/,/g, "");
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  if (frac.length > exp) return null;
  const n = Number((whole || "0") + frac.padEnd(exp, "0"));
  return Number.isSafeInteger(n) ? n : null;
}

/** Plain decimal string ("1234.50"), for form inputs and UPI links. */
export function fromMinor(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  const sign = minor < 0 ? "-" : "";
  const digits = String(Math.abs(Math.trunc(minor)));
  if (exp === 0) return sign + digits;
  const padded = digits.padStart(exp + 1, "0");
  return `${sign}${padded.slice(0, -exp)}.${padded.slice(-exp)}`;
}

function localeFor(currency: string): string {
  return currency === "INR" ? "en-IN" : "en-US";
}

/** Standard currency formatting, e.g. "₹1,234.50". Display only. */
export function formatMoney(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  return new Intl.NumberFormat(localeFor(currency), {
    style: "currency",
    currency,
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(minor / 10 ** exp);
}

/** Like formatMoney but without decimals when the value is whole. */
export function formatMoneyCompact(minor: number, currency: string): string {
  const exp = currencyExponent(currency);
  const whole = minor % 10 ** exp === 0;
  return new Intl.NumberFormat(localeFor(currency), {
    style: "currency",
    currency,
    minimumFractionDigits: whole ? 0 : exp,
    maximumFractionDigits: whole ? 0 : exp,
  }).format(minor / 10 ** exp);
}
