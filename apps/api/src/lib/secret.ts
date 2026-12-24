import { timingSafeEqual } from "node:crypto";

/** Constant-time comparison of a secret someone sent with the one we hold. */
export function secretMatches(got: string, want: string): boolean {
  const a = Buffer.from(got);
  const b = Buffer.from(want);
  return want.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
