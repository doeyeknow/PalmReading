import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { dbConfigured } from "@/lib/db";
import { listGiftsForUser } from "@/lib/gifts";

export const dynamic = "force-dynamic";

/** The signed-in user's gift links (from their full purchases):
 *  10 per purchase, each single-use. */
export async function GET(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req).catch(() => null);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  const gifts = await listGiftsForUser(user.id);
  return NextResponse.json({
    gifts: gifts.map((g) => ({ token: g.token, claimed: Boolean(g.claimed_reading_id) })),
  });
}
