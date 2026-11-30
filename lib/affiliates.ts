// Affiliate program (restructure, 2026-11-05), mirroring eyeKnow:
// a signed-in user joins at /affiliates, picks a PERMANENT link
// name, sets a reading price on a $5.99–$19.99 slider, and shares
// palm.eyeknow.app/r/<slug> (or ?ref=<code>). The server charges
// the affiliate's stored price; reading sales split 50/50; no
// credit on self-purchases. Payouts are requested in the app and
// fulfilled manually by the owner (no Stripe Issuing here).
import { randomBytes } from "crypto";
import { ensureSchema, query } from "./db";

export const AFFILIATE_TERMS_VERSION = "2026-11-05";
export const REF_COOKIE = "palm_ref";
export const MIN_PRICE_CENTS = 599;
export const MAX_PRICE_CENTS = 1999;

export interface PalmAffiliate {
  user_id: string;
  code: string;
  slug: string | null;
  price_cents: number;
  terms_agreed_at: string | null;
  terms_version: string | null;
  created_at: string;
}

const CODE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

export function newAffiliateCode(): string {
  const bytes = randomBytes(8);
  let out = "";
  for (let i = 0; i < 8; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

export function validSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9-]{2,31}$/.test(slug);
}

export async function getAffiliateForUser(userId: string): Promise<PalmAffiliate | null> {
  await ensureSchema();
  const rows = await query<PalmAffiliate>(
    `SELECT user_id, code, slug, price_cents, terms_agreed_at::text AS terms_agreed_at, terms_version, created_at::text AS created_at
       FROM palm_affiliates WHERE user_id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

export async function getAffiliateByCode(code: string): Promise<PalmAffiliate | null> {
  if (!code) return null;
  await ensureSchema();
  const rows = await query<PalmAffiliate>(
    `SELECT user_id, code, slug, price_cents, terms_agreed_at::text AS terms_agreed_at, terms_version, created_at::text AS created_at
       FROM palm_affiliates WHERE code = $1`,
    [code],
  );
  return rows[0] ?? null;
}

export async function getAffiliateBySlug(slug: string): Promise<PalmAffiliate | null> {
  if (!slug) return null;
  await ensureSchema();
  const rows = await query<PalmAffiliate>(
    `SELECT user_id, code, slug, price_cents, terms_agreed_at::text AS terms_agreed_at, terms_version, created_at::text AS created_at
       FROM palm_affiliates WHERE slug = $1`,
    [slug],
  );
  return rows[0] ?? null;
}

/** Resolve a referral identifier (code or slug) to an affiliate. */
export async function resolveAffiliate(ref: string): Promise<PalmAffiliate | null> {
  if (!ref) return null;
  return (await getAffiliateByCode(ref)) ?? (await getAffiliateBySlug(ref));
}

export async function recordClick(code: string): Promise<void> {
  await ensureSchema();
  await query(`INSERT INTO palm_affiliate_clicks (code) VALUES ($1)`, [code]);
}

/** Join the program. The link name is PERMANENT: re-joining with a
 *  different slug is a conflict (the caller surfaces a 409). The
 *  auto code is minted once and never changes. */
export async function joinAffiliate(
  userId: string,
  slug: string,
): Promise<{ affiliate: PalmAffiliate } | { conflict: "slug-taken" | "slug-permanent" }> {
  await ensureSchema();
  const existing = await getAffiliateForUser(userId);
  if (existing) {
    if (existing.slug && existing.slug !== slug) return { conflict: "slug-permanent" };
    if (!existing.slug) {
      const taken = await getAffiliateBySlug(slug);
      if (taken && taken.user_id !== userId) return { conflict: "slug-taken" };
      await query(`UPDATE palm_affiliates SET slug = $2 WHERE user_id = $1`, [userId, slug]);
      const updated = await getAffiliateForUser(userId);
      return { affiliate: updated! };
    }
    return { affiliate: existing };
  }
  const taken = await getAffiliateBySlug(slug);
  if (taken) return { conflict: "slug-taken" };
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newAffiliateCode();
    try {
      const rows = await query<PalmAffiliate>(
        `INSERT INTO palm_affiliates (user_id, code, slug, price_cents, terms_agreed_at, terms_version)
         VALUES ($1, $2, $3, 599, now(), $4)
         RETURNING user_id, code, slug, price_cents, terms_agreed_at::text AS terms_agreed_at, terms_version, created_at::text AS created_at`,
        [userId, code, slug, AFFILIATE_TERMS_VERSION],
      );
      return { affiliate: rows[0] };
    } catch {
      // code collision — mint another
    }
  }
  throw new Error("could not mint affiliate code");
}

export async function setAffiliatePrice(userId: string, cents: number): Promise<void> {
  const clamped = Math.min(MAX_PRICE_CENTS, Math.max(MIN_PRICE_CENTS, Math.round(cents)));
  await ensureSchema();
  await query(`UPDATE palm_affiliates SET price_cents = $2 WHERE user_id = $1`, [userId, clamped]);
}

/** Record a referred full-reading sale. 50/50 split, rounded half
 *  up to the affiliate. NO credit when the buyer is the affiliate
 *  themself, and none without a valid affiliate. Idempotent on
 *  the Stripe session via the UNIQUE constraint + ON CONFLICT. */
export async function recordAffiliateSale(input: {
  code: string;
  readingId: string;
  sessionId: string;
  chargedCents: number;
  buyerUserId: string | null;
}): Promise<void> {
  if (!input.code) return;
  const affiliate = await getAffiliateByCode(input.code);
  if (!affiliate) return;
  if (input.buyerUserId && input.buyerUserId === affiliate.user_id) return;
  const share = Math.floor((input.chargedCents + 1) / 2);
  await ensureSchema();
  await query(
    `INSERT INTO palm_affiliate_sales (code, reading_id, stripe_session_id, charged_cents, share_cents, buyer_user_id)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (stripe_session_id) DO NOTHING`,
    [input.code, input.readingId, input.sessionId, input.chargedCents, share, input.buyerUserId],
  );
}

export interface AffiliateDashboard {
  affiliate: PalmAffiliate;
  clicks: number;
  sales: Array<{ charged_cents: number; share_cents: number; created_at: string }>;
  earnedCents: number;
  requestedCents: number;
  balanceCents: number;
  payouts: Array<{ id: string; amount_cents: number; status: string; created_at: string }>;
}

export async function getAffiliateDashboard(userId: string): Promise<AffiliateDashboard | null> {
  const affiliate = await getAffiliateForUser(userId);
  if (!affiliate) return null;
  await ensureSchema();
  const clicks = await query<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM palm_affiliate_clicks WHERE code = $1`,
    [affiliate.code],
  );
  const sales = await query<{ charged_cents: number; share_cents: number; created_at: string }>(
    `SELECT charged_cents, share_cents, created_at::text AS created_at
       FROM palm_affiliate_sales WHERE code = $1 ORDER BY created_at DESC LIMIT 50`,
    [affiliate.code],
  );
  const payouts = await query<{ id: string; amount_cents: number; status: string; created_at: string }>(
    `SELECT id, amount_cents, status, created_at::text AS created_at
       FROM palm_payout_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
    [userId],
  );
  const earned = sales.reduce((a, s) => a + s.share_cents, 0);
  const requested = payouts
    .filter((p) => p.status === "pending" || p.status === "paid")
    .reduce((a, p) => a + p.amount_cents, 0);
  return {
    affiliate,
    clicks: Number(clicks[0]?.n ?? 0),
    sales,
    earnedCents: earned,
    requestedCents: requested,
    balanceCents: Math.max(0, earned - requested),
    payouts,
  };
}

/** Request a payout of the full current balance. Fulfilled
 *  manually by the owner from the admin dashboard. */
export async function requestPayout(userId: string): Promise<{ ok: boolean; amountCents?: number }> {
  const dash = await getAffiliateDashboard(userId);
  if (!dash || dash.balanceCents <= 0) return { ok: false };
  await ensureSchema();
  await query(
    `INSERT INTO palm_payout_requests (user_id, amount_cents) VALUES ($1, $2)`,
    [userId, dash.balanceCents],
  );
  return { ok: true, amountCents: dash.balanceCents };
}
