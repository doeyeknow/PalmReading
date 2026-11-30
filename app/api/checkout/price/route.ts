import { NextRequest, NextResponse } from "next/server";
import { dbConfigured, ensureSchema } from "@/lib/db";
import { getBasicPriceCents, getUnlockPriceCents } from "@/lib/pricing";
import { REF_COOKIE, resolveAffiliate } from "@/lib/affiliates";
import { resolveFullPrice, resolveReadingRow } from "@/lib/checkoutResolve";

export const dynamic = "force-dynamic";

/** Price labels for the lock panel (restructure, 2026-11-05): the
 *  prices the server would actually charge this visitor for this
 *  reading — affiliate price when referred, 10% off when the
 *  reading carries a supporter-gift discount, basic always $3.
 *  Without a resolvable reading it reports the visitor-level
 *  prices (affiliate/base, no gift discount). */
export async function GET(req: NextRequest) {
  const basicCents = getBasicPriceCents();
  if (!dbConfigured()) {
    return NextResponse.json({ fullCents: getUnlockPriceCents(), basicCents, giftApplied: false, affiliate: false });
  }
  await ensureSchema();
  const readingId = req.nextUrl.searchParams.get("readingId") ?? "";
  const claimToken = req.nextUrl.searchParams.get("claim") ?? "";
  if (readingId) {
    const { row } = await resolveReadingRow(req, readingId, claimToken);
    if (row) {
      const r = await resolveFullPrice(req, row, req.nextUrl.searchParams.get("ref"));
      return NextResponse.json({
        fullCents: r.priceCents,
        baseCents: r.baseCents,
        basicCents,
        giftApplied: r.giftApplied,
        affiliate: Boolean(r.affiliateCode),
      });
    }
  }
  const ref = req.cookies.get(REF_COOKIE)?.value || req.nextUrl.searchParams.get("ref") || "";
  const affiliate = ref ? await resolveAffiliate(ref).catch(() => null) : null;
  return NextResponse.json({
    fullCents: affiliate ? affiliate.price_cents : getUnlockPriceCents(),
    basicCents,
    giftApplied: false,
    affiliate: Boolean(affiliate),
  });
}
