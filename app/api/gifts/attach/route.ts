import { NextRequest, NextResponse } from "next/server";
import { dbConfigured, ensureSchema } from "@/lib/db";
import { attachGiftToReading, getGiftByToken } from "@/lib/gifts";
import { resolveReadingRow } from "@/lib/checkoutResolve";

export const dynamic = "force-dynamic";

/** Gift link status for the /gift/<token> page and the reading's
 *  gift banner. Reveals nothing about the grantor. */
export async function GET(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ valid: false, claimed: false, refCode: null });
  const token = req.nextUrl.searchParams.get("token") ?? "";
  const gift = await getGiftByToken(token).catch(() => null);
  if (!gift) return NextResponse.json({ valid: false, claimed: false, refCode: null });
  return NextResponse.json({
    valid: true,
    claimed: Boolean(gift.claimed_reading_id),
    refCode: gift.ref_code,
  });
}

/** Apply a gift link to a reading the caller owns (or holds the
 *  claim token for): the reading gains basic + 10% off the full
 *  unlock, and the link is spent. */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as {
    token?: string;
    readingId?: string;
    claimToken?: string;
  } | null;
  const token = body?.token ?? "";
  const readingId = body?.readingId ?? "";
  if (!token || !readingId) return NextResponse.json({ error: "invalid request" }, { status: 400 });
  await ensureSchema();
  const { row } = await resolveReadingRow(req, readingId, body?.claimToken ?? "");
  if (!row) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  const gift = await getGiftByToken(token);
  if (!gift) return NextResponse.json({ error: "gift not found" }, { status: 404 });
  if (gift.claimed_reading_id && gift.claimed_reading_id !== readingId) {
    return NextResponse.json({ error: "gift already used" }, { status: 409 });
  }
  if (gift.claimed_reading_id === readingId) {
    return NextResponse.json({ ok: true, refCode: gift.ref_code });
  }
  const ok = await attachGiftToReading(token, readingId);
  if (!ok) return NextResponse.json({ error: "gift already used" }, { status: 409 });
  return NextResponse.json({ ok: true, refCode: gift.ref_code });
}
