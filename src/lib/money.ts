// Money travels as decimal strings ("1234.50"). The database does the real arithmetic;
// the BigInt helpers here only drive on-screen hints.

const AMOUNT = /^\d{1,10}(\.\d{1,2})?$/;
// Commas only where Indian (1,23,456) or Western (123,456) grouping puts them, so "1,5" is refused, not read as 15.
const TYPED = /^₹?\s*(\d+|\d{1,3}(,\d{3})+|\d{1,2}(,\d{2})*,\d{3})(\.\d{1,2})?$/;
export const MAX_AMOUNT_PAISE = BigInt(1_000_000_000);

/** Accepts what people type or paste ("₹1,23,456.5") and returns "123456.5", or null. */
export function parseAmount(input: string): string | null {
  const typed = input.trim();
  if (!TYPED.test(typed)) return null;
  const cleaned = typed.replace(/[₹,\s]/g, "");
  return AMOUNT.test(cleaned) ? cleaned : null;
}

export function toPaise(amount: string): bigint {
  const [rupees, paise = ""] = amount.split(".");
  return BigInt(rupees) * BigInt(100) + BigInt(paise.padEnd(2, "0"));
}

export function fromPaise(paise: bigint): string {
  const s = paise.toString().padStart(3, "0");
  return `${s.slice(0, -2)}.${s.slice(-2)}`;
}

/** "123456.5" -> "₹1,23,456.50" (Indian digit grouping, no floats). */
export function formatINR(amount: string): string {
  const [rupees, paise = ""] = amount.split(".");
  const last3 = rupees.slice(-3);
  const rest = rupees.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `₹${rest ? `${rest},` : ""}${last3}.${paise.padEnd(2, "0")}`;
}

export function formatSigned(entryType: "CREDIT" | "DEBIT", amount: string): string {
  return `${entryType === "CREDIT" ? "+" : "−"} ${formatINR(amount)}`;
}

export function cleanAccountNumber(input: string): string | null {
  const cleaned = input.replace(/[\s-]/g, "");
  return /^\d{12}$/.test(cleaned) ? cleaned : null;
}

export function formatAccountNumber(n: string): string {
  return n.replace(/(\d{4})(?=\d)/g, "$1 ");
}
