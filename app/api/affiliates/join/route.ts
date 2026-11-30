import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { dbConfigured } from "@/lib/db";
import { joinAffiliate, validSlug } from "@/lib/affiliates";

export const dynamic = "force-dynamic";

/** Join the affiliate program with a PERMANENT link name. */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req).catch(() => null);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { slug?: string } | null;
  const slug = (body?.slug ?? "").trim().toLowerCase();
  if (!validSlug(slug)) {
    return NextResponse.json({ error: "invalid link name" }, { status: 400 });
  }
  const result = await joinAffiliate(user.id, slug);
  if ("conflict" in result) {
    return NextResponse.json({ error: result.conflict }, { status: 409 });
  }
  return NextResponse.json({ ok: true, code: result.affiliate.code, slug: result.affiliate.slug });
}
