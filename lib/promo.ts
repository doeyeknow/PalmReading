// Server-side promo code for free reading unlocks.
//
// The code is a server constant, never accepted from the client as
// anything but the input to compare: matching is case-insensitive
// after trimming, so "JEWLZ", "Jewlz" and " jewlz " all match. The
// code is reusable across readings (no usage cap was set): each
// locked reading needs the code entered on it, and the unlock is
// recorded per reading for audit in palm_promo_unlocks.

/** The one promo code that unlocks a reading for free. */
export const PROMO_CODE = "jewlz";

/** Normalize a submitted code for comparison: trim + lowercase. */
export function normalizePromoCode(input: unknown): string {
  return typeof input === "string" ? input.trim().toLowerCase() : "";
}

/** True only when the submitted code matches the promo code. */
export function matchesPromoCode(input: unknown): boolean {
  return normalizePromoCode(input) === PROMO_CODE;
}
