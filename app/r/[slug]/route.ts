import { NextRequest, NextResponse } from "next/server";
import { dbConfigured } from "@/lib/db";
import { REF_COOKIE, recordClick, resolveAffiliate } from "@/lib/affiliates";

export const dynamic = "force-dynamic";

/** Referral link (restructure, 2026-11-05): palm.eyeknow.app/r/<slug>
 *  records the click, sets the 30-day palm_ref cookie with the
 *  affiliate's CODE (the stored price is resolved from the code at
 *  checkout), and lands on the homepage. Unknown names just go home. */
export async function GET(req: NextRequest, { params }: { params: { slug: string } }) {
  const home = new URL("/", req.nextUrl.origin);
  if (!dbConfigured()) return NextResponse.redirect(home);
  const affiliate = await resolveAffiliate(params.slug).catch(() => null);
  if (!affiliate) return NextResponse.redirect(home);
  await recordClick(affiliate.code).catch(() => {});
  const res = NextResponse.redirect(home);
  res.cookies.set(REF_COOKIE, affiliate.code, {
    maxAge: 30 * 24 * 60 * 60,
    path: "/",
    sameSite: "lax",
  });
  return res;
}
