// Server-side pricing. The full unlock has a base price of $5.99;
// an affiliate's stored price (their $5.99–$19.99 slider) replaces
// it when a valid referral cookie is present, and a supporter-gift
// discount takes 10% off. The basic tier is a flat $3 everywhere.
// No client-supplied price is read anywhere — every checkout path
// takes its amount from here or from the affiliate's stored row.

import { BASIC_PRICE_CENTS, UNLOCK_PRICE_CENTS } from "./stripe";

/** Base price in cents to unlock any one reading in full. */
export function getUnlockPriceCents(): number {
  return UNLOCK_PRICE_CENTS;
}

/** Basic tier price in cents (flat, always). */
export function getBasicPriceCents(): number {
  return BASIC_PRICE_CENTS;
}

/** 10% supporter-gift discount, rounded to the nearest cent. */
export function applyGiftDiscount(cents: number): number {
  return Math.round(cents * 0.9);
}
