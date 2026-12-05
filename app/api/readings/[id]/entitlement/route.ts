import { NextRequest, NextResponse } from "next/server";
import { resolveReadingRow } from "@/lib/checkoutResolve";
import { PalmReadingRow, dbConfigured, ensureSchema, handSideOfRow, hashClaimToken, query } from "@/lib/db";
import { signEntitlementCert } from "@/lib/entitlementCertServer";

export const dynamic = "force-dynamic";
const ROW_COLS = `user_id, reading_id, claim_token_hash, created_at, data, hand_side, pair_id, share_data, unlocked, unlocked_at, basic, gift_discount`;

async function resolvePair(
  req: NextRequest,
  row: PalmReadingRow,
  userId: string | null,
): Promise<PalmReadingRow | null> {
  const side = handSideOfRow(row);
  if (!side) return null;
  const pairId = req.nextUrl.searchParams.get("pair") || row.pair_id || "";
  if (!pairId || pairId === row.reading_id) return null;
  let pair: PalmReadingRow | null = null;
  if (userId) {
    const owned = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS} FROM palm_readings WHERE user_id = $1 AND reading_id = $2`,
      [userId, pairId],
    );
    pair = owned[0] ?? null;
  }
  if (!pair) {
    const pairClaim = req.nextUrl.searchParams.get("pairClaim") ?? "";
    if (pairClaim) {
      const guest = await query<PalmReadingRow>(
        `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1 AND claim_token_hash = $2 AND user_id IS NULL`,
        [pairId, hashClaimToken(pairClaim)],
      );
      pair = guest[0] ?? null;
    } else if (row.pair_id === pairId) {
      const guest = await query<PalmReadingRow>(
        `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1 AND user_id IS NULL`,
        [pairId],
      );
      pair = guest[0] ?? null;
    }
  }
  if (!pair || handSideOfRow(pair) === side || !handSideOfRow(pair)) return null;
  return pair;
}

async function entitlementSessionId(readingId: string, pairId: string): Promise<string> {
  const purchases = await query<{ stripe_session_id: string }>(
    `SELECT stripe_session_id FROM palm_purchases WHERE reading_id = $1 OR reading_id = $2 ORDER BY created_at DESC LIMIT 1`,
    [readingId, pairId || readingId],
  ).catch(() => []);
  if (purchases[0]?.stripe_session_id) return purchases[0].stripe_session_id;
  const promo = await query<{ reading_id: string }>(
    `SELECT reading_id FROM palm_promo_unlocks WHERE reading_id = $1 OR reading_id = $2 LIMIT 1`,
    [readingId, pairId || readingId],
  ).catch(() => []);
  if (promo[0]) return `promo:${promo[0].reading_id}`;
  const gift = await query<{ token: string }>(
    `SELECT token FROM palm_gift_links WHERE claimed_reading_id = $1 OR claimed_reading_id = $2 LIMIT 1`,
    [readingId, pairId || readingId],
  ).catch(() => []);
  if (gift[0]?.token) return `gift:${gift[0].token}`;
  return `entitlement:${readingId}`;
}

/** Issue a signed entitlement certificate for a reading whose
 *  server-side entitlement flags are already set by verified
 *  payment, promo or gift settlement. No scan payload is read
 *  or returned here. */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  await ensureSchema();
  const claim = req.nextUrl.searchParams.get("claim") ?? "";
  const { row, userId } = await resolveReadingRow(req, params.id, claim);
  if (!row) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  const pair = await resolvePair(req, row, userId).catch(() => null);
  const unlocked = row.unlocked === true || pair?.unlocked === true;
  const basic = row.basic === true || pair?.basic === true;
  if (!unlocked && !basic) return NextResponse.json({ error: "no entitlement" }, { status: 403 });
  const tier = unlocked ? "full" : "basic";
  const cert = await signEntitlementCert({
    readingId: row.reading_id,
    pairId: pair?.reading_id || "",
    tier,
    sessionId: await entitlementSessionId(row.reading_id, pair?.reading_id || ""),
  });
  if (!cert) return NextResponse.json({ error: "signing not configured" }, { status: 503 });
  return NextResponse.json({
    cert,
    tier,
    readingId: row.reading_id,
    pairId: pair?.reading_id || undefined,
    unlocked,
    basic,
  });
}
