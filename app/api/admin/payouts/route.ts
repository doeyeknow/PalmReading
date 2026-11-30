import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { dbConfigured } from "@/lib/db";
import { isPalmAdmin, setPayoutStatus } from "@/lib/admin";

export const dynamic = "force-dynamic";

/** Owner marks a payout request paid / denied / back to pending. */
export async function PATCH(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req).catch(() => null);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  if (!isPalmAdmin(user)) return NextResponse.json({ error: "owner only" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { id?: string; status?: string } | null;
  const id = body?.id ?? "";
  const status = body?.status ?? "";
  if (!id || !["paid", "denied", "pending"].includes(status)) {
    return NextResponse.json({ error: "invalid request" }, { status: 400 });
  }
  const ok = await setPayoutStatus(id, status);
  if (!ok) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
