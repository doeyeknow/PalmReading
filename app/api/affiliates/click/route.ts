import { NextRequest, NextResponse } from "next/server";
import { dbConfigured } from "@/lib/db";
import { REF_COOKIE, recordClick, resolveAffiliate } from "@/lib/affiliates";

export const dynamic = "force-dynamic";

/** ?ref= capture (restructure, 2026-11-05): validates the ref,
 *  records the click, and sets the palm_ref cookie. Invalid refs
 *  are a quiet no-op — the visitor's flow never breaks. */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ ok: false });
  const body = (await req.json().catch(() => null)) as { ref?: string } | null;
  const ref = (body?.ref ?? "").trim();
  if (!ref) return NextResponse.json({ ok: false });
  const affiliate = await resolveAffiliate(ref).catch(() => null);
  if (!affiliate) return NextResponse.json({ ok: false });
  await recordClick(affiliate.code).catch(() => {});
  const res = NextResponse.json({ ok: true });
  res.cookies.set(REF_COOKIE, affiliate.code, {
    maxAge: 30 * 24 * 60 * 60,
    path: "/",
    sameSite: "lax",
  });
  return res;
}
