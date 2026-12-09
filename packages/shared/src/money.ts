/** Digits after the decimal point per currency. JOD uses fils (1/1000). */
const MINOR_DIGITS: Record<string, number> = { JOD: 3, USD: 2, SAR: 2, AED: 2, KWD: 3 };

export function minorDigits(currency: string): number {
  return MINOR_DIGITS[currency.toUpperCase()] ?? 2;
}

/** 25000 JOD minor → "25.000". */
export function formatMinor(amountMinor: number, currency: string): string {
  const digits = minorDigits(currency);
  return (amountMinor / 10 ** digits).toFixed(digits);
}

/** "25.5" JOD → 25500. Returns null for anything that is not a plain positive amount. */
export function parseToMinor(text: string, currency: string): number | null {
  const digits = minorDigits(currency);
  const m = text.trim().match(new RegExp(`^(\\d{1,9})(?:[.,](\\d{1,${digits}}))?$`));
  if (!m) return null;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? "").padEnd(digits, "0") || "0");
  return whole * 10 ** digits + frac;
}
