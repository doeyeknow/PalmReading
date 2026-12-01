// Shared checkout settlement (restructure, 2026-11-05): the
// verify route and the Stripe webhook both settle through here,
// so a payment lands exactly the same way by either path.
// Settlement is idempotent — the purchase row's UNIQUE session
// constraint is the lock; a replay changes nothing twice.
//   kind "basic": settles ONLY at exactly 300¢; sets basic. No
//     affiliate credit, no gift grants (mirrors eyeKnow).
//   kind "full": settles at the exact price recorded in the
//     session metadata at checkout creation; sets unlocked,
//     records the affiliate sale (50/50; none on self-purchase),
//     and grants 10 gift links when the buyer was signed in.
import { ensureSchema, query } from "./db";
import { BASIC_PRICE_CENTS } from "./stripe";
import { recordAffiliateSale } from "./affiliates";
import { grantGiftsForPurchase } from "./gifts";

export interface SettleSession {
  id: string;
  payment_status?: string | null;
  amount_total?: number | null;
  metadata?: Record<string, string | undefined> | null;
}

export interface SettleOutcome {
  settled: boolean;
  unlocked: boolean;
  basic: boolean;
}

/** One reading for both palms: the paired hand (validated
 *  at checkout creation and carried in the session
 *  metadata) settles with the purchased hand. */
async function markPair(session: SettleSession, kind: "basic" | "full"): Promise<void> {
  const pairId = session.metadata?.pairId ?? "";
  if (!pairId) return;
  await query(
    kind === "basic"
      ? `UPDATE palm_readings SET basic = true, basic_at = now() WHERE reading_id = $1`
      : `UPDATE palm_readings SET unlocked = true, unlocked_at = now() WHERE reading_id = $1`,
    [pairId],
  ).catch(() => {});
}

async function readingFlags(readingId: string): Promise<{ unlocked: boolean; basic: boolean }> {
  const rows = await query<{ unlocked: boolean; basic: boolean }>(
    `SELECT unlocked, basic FROM palm_readings WHERE reading_id = $1`,
    [readingId],
  );
  return { unlocked: rows[0]?.unlocked === true, basic: rows[0]?.basic === true };
}

export async function settleCheckoutSession(session: SettleSession): Promise<SettleOutcome> {
  const readingId = session.metadata?.readingId ?? "";
  if (!readingId) return { settled: false, unlocked: false, basic: false };
  await ensureSchema();
  const flags = await readingFlags(readingId);
  if (session.payment_status !== "paid") {
    return { settled: false, ...flags };
  }
  const kind = session.metadata?.kind === "basic" ? "basic" : "full";
  const amount = session.amount_total ?? -1;

  if (kind === "basic") {
    if (amount !== BASIC_PRICE_CENTS) return { settled: false, ...flags };
    const inserted = await query<{ id: string }>(
      `INSERT INTO palm_purchases (user_id, reading_id, stripe_session_id, amount_cents, kind)
       VALUES ($1, $2, $3, $4, 'basic') ON CONFLICT (stripe_session_id) DO NOTHING RETURNING id`,
      [session.metadata?.userId ? session.metadata.userId : null, readingId, session.id, amount],
    );
    if (inserted.length > 0) {
      await query(
        `UPDATE palm_readings SET basic = true, basic_at = now() WHERE reading_id = $1`,
        [readingId],
      );
      await markPair(session, "basic");
    }
    return { settled: true, ...(await readingFlags(readingId)) };
  }

  // Full unlock: the amount must equal the price the server itself
  // recorded when the session was created.
  const expected = Number(session.metadata?.priceCents ?? "");
  if (!Number.isFinite(expected) || expected <= 0 || amount !== expected) {
    return { settled: false, ...flags };
  }
  const affiliateCode = session.metadata?.affiliateCode || null;
  const buyerUserId = session.metadata?.userId ? session.metadata.userId : null;
  const inserted = await query<{ id: string }>(
    `INSERT INTO palm_purchases (user_id, reading_id, stripe_session_id, amount_cents, kind, affiliate_code)
     VALUES ($1, $2, $3, $4, 'full', $5) ON CONFLICT (stripe_session_id) DO NOTHING RETURNING id`,
    [buyerUserId, readingId, session.id, amount, affiliateCode],
  );
  if (inserted.length === 0) {
    // Already settled by the other path — nothing twice.
    return { settled: true, ...(await readingFlags(readingId)) };
  }
  await query(
    `UPDATE palm_readings SET unlocked = true, unlocked_at = now() WHERE reading_id = $1`,
    [readingId],
  );
  await markPair(session, "full");
  if (affiliateCode) {
    await recordAffiliateSale({
      code: affiliateCode,
      readingId,
      sessionId: session.id,
      chargedCents: amount,
      buyerUserId,
    }).catch(() => {});
    await query(
      `UPDATE palm_purchases SET affiliate_share_cents = (
         SELECT share_cents FROM palm_affiliate_sales WHERE stripe_session_id = $1
       ) WHERE stripe_session_id = $1`,
      [session.id],
    ).catch(() => {});
  }
  if (buyerUserId) {
    await grantGiftsForPurchase(buyerUserId, session.id).catch(() => {});
  }
  return { settled: true, ...(await readingFlags(readingId)) };
}
