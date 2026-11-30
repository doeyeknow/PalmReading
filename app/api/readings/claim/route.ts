import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  PalmReadingRow,
  dbConfigured,
  ensureSchema,
  hashClaimToken,
  query,
} from "@/lib/db";

export const dynamic = "force-dynamic";

/** Claim a guest reading into the signed-in account: the guest row
 *  (found by readingId + claim hash) has its user_id set to the
 *  caller and its claim_token_hash cleared. Its unlock state is
 *  preserved — this is how a guest purchase becomes an account
 *  reading. Wrong token or missing row → 404. If the caller already
 *  owns a row with that readingId, the claim is a no-op success. */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as {
    readingId?: string;
    claimToken?: string;
  } | null;
  const readingId = body?.readingId ?? "";
  const claimToken = body?.claimToken ?? "";
  if (!readingId || !claimToken) {
    return NextResponse.json({ error: "reading not found" }, { status: 404 });
  }
  await ensureSchema();
  const owned = await query<PalmReadingRow>(
    `SELECT reading_id FROM palm_readings WHERE user_id = $1 AND reading_id = $2`,
    [user.id, readingId],
  );
  if (owned[0]) return NextResponse.json({ ok: true });
  const claimed = await query(
    `UPDATE palm_readings SET user_id = $1, claim_token_hash = NULL
     WHERE reading_id = $2 AND claim_token_hash = $3 AND user_id IS NULL
     RETURNING reading_id`,
    [user.id, readingId, hashClaimToken(claimToken)],
  );
  if (!claimed[0]) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  // Keep the newest 100 per user; never evict the just-claimed row.
  await query(
    `DELETE FROM palm_readings WHERE user_id = $1 AND reading_id <> $2 AND reading_id NOT IN (
       SELECT reading_id FROM palm_readings WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100
     )`,
    [user.id, readingId],
  );
  return NextResponse.json({ ok: true });
}
