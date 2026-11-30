import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { dbConfigured } from "@/lib/db";
import { requestPayout } from "@/lib/affiliates";

export const dynamic = "force-dynamic";

/** Request a payout of the full balance (fulfilled manually by
 *  the owner from /admin). */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req).catch(() => null);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  const result = await requestPayout(user.id);
  if (!result.ok) return NextResponse.json({ error: "nothing to pay out" }, { status: 400 });
  return NextResponse.json({ ok: true, amountCents: result.amountCents });
}
