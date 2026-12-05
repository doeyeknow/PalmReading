import { NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { PalmReadingRow, hashClaimToken, query } from "@/lib/db";
import { applyGiftDiscount, getUnlockPriceCents } from "@/lib/pricing";
import { REF_COOKIE, resolveAffiliate } from "@/lib/affiliates";

export const ROW_COLS = `user_id, reading_id, claim_token_hash, created_at, data, hand_side, pair_id, share_data, unlocked, unlocked_at, basic, gift_discount`;

/** Resolve the caller's reading row: signed-in owner, or a guest
 *  row via claim token. */
export async function resolveReadingRow(
  req: NextRequest,
  readingId: string,
  claimToken: string,
): Promise<{ row: PalmReadingRow | null; userId: string | null }> {
  const user = await getSessionUser(req).catch(() => null);
  let row: PalmReadingRow | null = null;
  if (user) {
    const owned = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS} FROM palm_readings WHERE user_id = $1 AND reading_id = $2`,
      [user.id, readingId],
    );
    row = owned[0] ?? null;
  }
  if (!row && claimToken) {
    const guest = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1 AND claim_token_hash = $2 AND user_id IS NULL`,
      [readingId, hashClaimToken(claimToken)],
    );
    row = guest[0] ?? null;
  }
  return { row, userId: user?.id ?? null };
}

/** The server-resolved full-unlock price for one reading: the
 *  referring affiliate's stored price when a valid palm_ref cookie
 *  is present, else the $5.99 base — then the 10% supporter-gift
 *  discount when the reading carries one. */
export async function resolveFullPrice(
  req: NextRequest,
  row: PalmReadingRow,
  fallbackRef?: string | null,
): Promise<{ priceCents: number; affiliateCode: string | null; baseCents: number; giftApplied: boolean }> {
  // Cookie first; the client's localStorage-stored code is the
  // fallback for cookie-blocking visitors. Either way the ref is
  // only a lookup key — the price always comes from the
  // affiliate's server-side record.
  const ref = req.cookies.get(REF_COOKIE)?.value || fallbackRef || "";
  const affiliate = ref ? await resolveAffiliate(ref).catch(() => null) : null;
  const baseCents = affiliate ? affiliate.price_cents : getUnlockPriceCents();
  const giftApplied = row.gift_discount === true;
  const priceCents = giftApplied ? applyGiftDiscount(baseCents) : baseCents;
  return { priceCents, affiliateCode: affiliate?.code ?? null, baseCents, giftApplied };
}
