import { fromMinor } from "./currency";

const UPI_RE = /^[\w.\-]{2,}@[a-zA-Z]{2,}$/;

export function isValidUpi(id: string): boolean {
  return UPI_RE.test(id.trim());
}

/** UPI deep link for a payment in INR. */
export function buildUpiUri(a: {
  vpa: string;
  payeeName: string;
  amountMinor: number;
  note: string;
}): string {
  const params = new URLSearchParams({
    pa: a.vpa.trim(),
    pn: a.payeeName,
    am: fromMinor(a.amountMinor, "INR"),
    cu: "INR",
    tn: a.note.slice(0, 60),
  });
  return `upi://pay?${params.toString().replace(/\+/g, "%20")}`;
}
