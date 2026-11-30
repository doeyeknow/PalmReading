import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { dbConfigured } from "@/lib/db";
import { MAX_PRICE_CENTS, MIN_PRICE_CENTS, getAffiliateForUser, setAffiliatePrice } from "@/lib/affiliates";

export const dynamic = "force-dynamic";

/** Set the affiliate's reading price ($5.99–$19.99). */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req).catch(() => null);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  const affiliate = await getAffiliateForUser(user.id);
  if (!affiliate) return NextResponse.json({ error: "not an affiliate" }, { status: 400 });
  const body = (await req.json().catch(() => null)) as { priceCents?: number } | null;
  const cents = typeof body?.priceCents === "number" ? body.priceCents : NaN;
  if (!Number.isFinite(cents) || cents < MIN_PRICE_CENTS || cents > MAX_PRICE_CENTS) {
    return NextResponse.json({ error: "price out of range" }, { status: 400 });
  }
  await setAffiliatePrice(user.id, cents);
  return NextResponse.json({ ok: true });
}
