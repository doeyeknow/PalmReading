// Stripe for the $5.99 full-reading unlock. Lazy client; returns null
// until a Stripe secret key is set on the project, so the app (and the
// paywall's "not turned on yet" state) behaves cleanly before then.

import Stripe from "stripe";

export const UNLOCK_PRICE_CENTS = 599;

/** Basic tier (restructure, 2026-11-05): top 5 findings in full
 *  plus the hand chart. Flat $3 — never affiliate-priced, never
 *  gift-discounted, mirroring eyeKnow. */
export const BASIC_PRICE_CENTS = 300;

/** Secret key: STRIPE_SECRET_KEY first, then STRIPE_API_KEY, which is
 *  the name the palm-reading project's Stripe integration uses. */
export function stripeSecretKey(): string {
  return process.env.STRIPE_SECRET_KEY || process.env.STRIPE_API_KEY || "";
}

let client: Stripe | null | undefined;

export function getStripe(): Stripe | null {
  if (client === undefined) {
    const key = stripeSecretKey();
    client = key ? new Stripe(key) : null;
  }
  return client;
}

export function stripeConfigured(): boolean {
  return Boolean(stripeSecretKey());
}
