import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { dbConfigured } from "@/lib/db";
import { getAffiliateDashboard, getAffiliateForUser } from "@/lib/affiliates";

export const dynamic = "force-dynamic";

/** The signed-in user's affiliate state + dashboard numbers. */
export async function GET(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req).catch(() => null);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  const affiliate = await getAffiliateForUser(user.id);
  if (!affiliate) return NextResponse.json({ affiliate: null, dashboard: null });
  const dashboard = await getAffiliateDashboard(user.id);
  return NextResponse.json({
    affiliate: { code: affiliate.code, slug: affiliate.slug, price_cents: affiliate.price_cents },
    dashboard: dashboard
      ? {
          clicks: dashboard.clicks,
          earnedCents: dashboard.earnedCents,
          balanceCents: dashboard.balanceCents,
          sales: dashboard.sales,
          payouts: dashboard.payouts,
        }
      : null,
  });
}
