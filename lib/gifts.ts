// Supporter gift links (restructure, 2026-11-05), mirroring
// eyeKnow: a full-reading purchase by a SIGNED-IN user grants 10
// single-use gift links. A recipient who opens one scans free;
// applying the link to their reading grants the basic tier in
// full (top 5 findings + hand chart) and flags the reading for a
// 10% discount on the full unlock. Basic purchases, promo
// unlocks, and guest purchases grant no links.
import { randomBytes } from "crypto";
import { ensureSchema, query } from "./db";
import { getAffiliateForUser } from "./affiliates";

export const GIFTS_PER_PURCHASE = 10;

export interface PalmGiftLink {
  token: string;
  grantor_user_id: string;
  purchase_session_id: string;
  ref_code: string | null;
  claimed_reading_id: string | null;
}

/** Grant the 10 links for one settled full purchase. Idempotent
 *  per purchase session: a settle replay grants nothing twice. */
export async function grantGiftsForPurchase(userId: string, sessionId: string): Promise<void> {
  await ensureSchema();
  const existing = await query<{ n: string }>(
    `SELECT COUNT(*)::text AS n FROM palm_gift_links WHERE purchase_session_id = $1`,
    [sessionId],
  );
  if (Number(existing[0]?.n ?? 0) > 0) return;
  // Gift links carry the grantor's affiliate ref when they have one.
  const affiliate = await getAffiliateForUser(userId).catch(() => null);
  for (let i = 0; i < GIFTS_PER_PURCHASE; i++) {
    const token = randomBytes(18).toString("hex");
    await query(
      `INSERT INTO palm_gift_links (token, grantor_user_id, purchase_session_id, ref_code)
       VALUES ($1, $2, $3, $4) ON CONFLICT (token) DO NOTHING`,
      [token, userId, sessionId, affiliate?.code ?? null],
    );
  }
}

export async function getGiftByToken(token: string): Promise<PalmGiftLink | null> {
  if (!token) return null;
  await ensureSchema();
  const rows = await query<PalmGiftLink>(
    `SELECT token, grantor_user_id, purchase_session_id, ref_code, claimed_reading_id
       FROM palm_gift_links WHERE token = $1`,
    [token],
  );
  return rows[0] ?? null;
}

export async function listGiftsForUser(userId: string): Promise<PalmGiftLink[]> {
  await ensureSchema();
  return query<PalmGiftLink>(
    `SELECT token, grantor_user_id, purchase_session_id, ref_code, claimed_reading_id
       FROM palm_gift_links WHERE grantor_user_id = $1 ORDER BY created_at DESC LIMIT 50`,
    [userId],
  );
}

/** Apply a gift link to a reading: the reading gains basic + the
 *  10% full-unlock discount, and the link is spent. One link, one
 *  reading — a claimed link can never be applied again. */
export async function attachGiftToReading(token: string, readingId: string): Promise<boolean> {
  await ensureSchema();
  const gift = await getGiftByToken(token);
  if (!gift || gift.claimed_reading_id) return false;
  const claimed = await query<{ token: string }>(
    `UPDATE palm_gift_links SET claimed_reading_id = $2, claimed_at = now()
      WHERE token = $1 AND claimed_reading_id IS NULL RETURNING token`,
    [token, readingId],
  );
  if (claimed.length === 0) return false;
  await query(
    `UPDATE palm_readings SET basic = true, basic_at = COALESCE(basic_at, now()), gift_discount = true
      WHERE reading_id = $1`,
    [readingId],
  );
  return true;
}
