import { NextRequest, NextResponse } from "next/server";
import { resolveReadingRow } from "@/lib/checkoutResolve";
import { dbConfigured, ensureSchema } from "@/lib/db";
import { videoShareToken } from "@/lib/videoShare";

export const dynamic = "force-dynamic";

/** Mint the full-video share link for one reading. Only
 *  the reading's owner (signed-in session or guest claim
 *  token) can mint it, and only once the full reading is
 *  unlocked — the token is what lets the public /v page
 *  play the full video instead of the preview. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { claimToken?: unknown } | null;
  const claimToken = typeof body?.claimToken === "string" ? body.claimToken : "";
  await ensureSchema();
  const { row } = await resolveReadingRow(req, params.id, claimToken);
  if (!row) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  if (row.unlocked !== true) {
    return NextResponse.json({ error: "full reading required" }, { status: 403 });
  }
  const token = videoShareToken(params.id);
  if (!token) return NextResponse.json({ error: "not configured" }, { status: 503 });
  return NextResponse.json({ url: `/v/${encodeURIComponent(params.id)}?s=${token}` });
}
