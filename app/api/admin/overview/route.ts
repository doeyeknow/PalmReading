import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { dbConfigured } from "@/lib/db";
import { getPalmAdminOverview, isPalmAdmin } from "@/lib/admin";

export const dynamic = "force-dynamic";

/** Site-owner overview: every affiliate, sales, payout requests.
 *  Fail-closed — unauthenticated → 401, signed-in non-owner → 403. */
export async function GET(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req).catch(() => null);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  if (!isPalmAdmin(user)) return NextResponse.json({ error: "owner only" }, { status: 403 });
  try {
    return NextResponse.json(await getPalmAdminOverview());
  } catch {
    return NextResponse.json({ error: "database unavailable" }, { status: 503 });
  }
}
