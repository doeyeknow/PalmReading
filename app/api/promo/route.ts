import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  PalmReadingRow,
  dbConfigured,
  ensureSchema,
  hashClaimToken,
  query,
} from "@/lib/db";
import { matchesPromoCode, normalizePromoCode } from "@/lib/promo";

export const dynamic = "force-dynamic";

/** Unlock one locked reading for free with the promo code.
 *  Resolves the reading exactly like checkout: the caller's own row
 *  or, with a claim token, a guest row — otherwise 404. The unlock
 *  flag is set server-side only, never from client input, and the
 *  unlock is recorded per reading (reading id, code used,
 *  timestamp) in palm_promo_unlocks. Re-submitting on an
 *  already-unlocked reading is an idempotent success with no second
 *  record. Wrong or empty code → 400 and the reading stays locked.
 *  No DATABASE_URL → 503 with no unlock, never a client fallback. */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as {
    readingId?: string;
    code?: string;
    claimToken?: string;
  } | null;
  const readingId = body?.readingId ?? "";
  const claimToken = body?.claimToken ?? "";
  if (!readingId) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  await ensureSchema();
  const user = await getSessionUser(req).catch(() => null);

  let row: PalmReadingRow | null = null;
  if (user) {
    const owned = await query<PalmReadingRow>(
      `SELECT user_id, reading_id, claim_token_hash, created_at, data, hand_side, pair_id, share_data, unlocked, unlocked_at, basic, gift_discount
       FROM palm_readings WHERE user_id = $1 AND reading_id = $2`,
      [user.id, readingId],
    );
    row = owned[0] ?? null;
  }
  if (!row && claimToken) {
    const guest = await query<PalmReadingRow>(
      `SELECT user_id, reading_id, claim_token_hash, created_at, data, hand_side, pair_id, share_data, unlocked, unlocked_at, basic, gift_discount
       FROM palm_readings WHERE reading_id = $1 AND claim_token_hash = $2 AND user_id IS NULL`,
      [readingId, hashClaimToken(claimToken)],
    );
    row = guest[0] ?? null;
  }
  if (!row) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  if (row.unlocked === true) {
    return NextResponse.json({ ok: true, alreadyUnlocked: true });
  }

  const code = normalizePromoCode(body?.code);
  if (!code) {
    return NextResponse.json({ error: "Enter a promo code." }, { status: 400 });
  }
  if (!matchesPromoCode(body?.code)) {
    return NextResponse.json({ error: "That code isn't valid — the report stays locked." }, { status: 400 });
  }

  // Flip the server-side unlock flag only if still locked (the guard
  // makes concurrent submits safe), then record the promo unlock for
  // audit — at most one record per reading, enforced by the UNIQUE
  // constraint plus ON CONFLICT DO NOTHING.
  const flipped = await query(
    `UPDATE palm_readings SET unlocked = true, unlocked_at = now()
     WHERE reading_id = $1 AND unlocked = false RETURNING reading_id`,
    [readingId],
  );
  if (flipped[0]) {
    await query(
      `INSERT INTO palm_promo_unlocks (reading_id, code_used) VALUES ($1, $2)
       ON CONFLICT (reading_id) DO NOTHING`,
      [readingId, code],
    );
  }
  return NextResponse.json({ ok: true, unlocked: true });
}
