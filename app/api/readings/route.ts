import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  PalmReadingRow,
  dbConfigured,
  derivePreview,
  ensureSchema,
  hashClaimToken,
  query,
} from "@/lib/db";

export const dynamic = "force-dynamic";
const MAX_READINGS = 100;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Signed in only: the caller's readings, newest first, preview-shaped.
 *  Full `data` is never included here — the list is preview-only. */
export async function GET(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  await ensureSchema();
  const rows = await query<PalmReadingRow>(
    `SELECT user_id, reading_id, claim_token_hash, created_at, data, unlocked, unlocked_at, basic, gift_discount
     FROM palm_readings WHERE user_id = $1 ORDER BY created_at DESC`,
    [user.id],
  );
  return NextResponse.json({
    readings: rows.map((r) => ({
      id: r.reading_id,
      createdAt: r.created_at,
      unlocked: r.unlocked === true,
      basic: r.basic === true,
      preview: derivePreview(r.data),
    })),
  });
}

/** Save a reading. Auth is optional.
 *  - Signed in: stored under the caller (upsert on their row; an
 *    existing unlock is preserved on re-save).
 *  - Guest: stored with user_id NULL, keyed by reading_id, with a
 *    random claim token whose SHA-256 hash only is stored. The raw
 *    token is returned exactly once so the guest can later claim the
 *    reading into an account or check out against it.
 *  A client payload must never carry an unlock into the store: any
 *  `unlocked` field inside `data` is stripped, and the `unlocked`
 *  column is never set from client input. */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as {
    id?: unknown;
    createdAt?: unknown;
    data?: unknown;
  } | null;
  const id = body?.id;
  const createdAt = body?.createdAt;
  if (
    typeof id !== "string" ||
    !id ||
    typeof createdAt !== "number" ||
    !Number.isFinite(createdAt) ||
    !isPlainObject(body?.data)
  ) {
    return NextResponse.json({ error: "invalid reading" }, { status: 400 });
  }
  const { unlocked: _ignored, ...cleanData } = body.data;
  void _ignored;
  await ensureSchema();
  const user = await getSessionUser(req).catch(() => null);

  const existing = await query<PalmReadingRow>(
    `SELECT user_id, reading_id, claim_token_hash, created_at, data, unlocked, unlocked_at, basic, gift_discount
     FROM palm_readings WHERE reading_id = $1`,
    [id],
  );
  const row = existing[0] ?? null;

  if (user) {
    if (row && row.user_id !== null && row.user_id !== user.id) {
      return NextResponse.json({ error: "reading already exists" }, { status: 409 });
    }
    if (row && row.user_id === null) {
      // A guest row with this id: the caller must claim it with its
      // token (POST /api/readings/claim) rather than overwrite it.
      return NextResponse.json(
        { error: "reading is held as a guest reading — claim it first" },
        { status: 409 },
      );
    }
    if (row) {
      await query(
        `UPDATE palm_readings SET data = $1, created_at = $2
         WHERE user_id = $3 AND reading_id = $4`,
        [JSON.stringify(cleanData), createdAt, user.id, id],
      );
      return NextResponse.json(
        { ok: true, id, unlocked: row.unlocked === true },
        { status: 200 },
      );
    }
    await query(
      `INSERT INTO palm_readings (user_id, reading_id, claim_token_hash, created_at, data)
       VALUES ($1, $2, NULL, $3, $4)`,
      [user.id, id, createdAt, JSON.stringify(cleanData)],
    );
    // Keep the newest MAX_READINGS per user.
    await query(
      `DELETE FROM palm_readings WHERE user_id = $1 AND reading_id NOT IN (
         SELECT reading_id FROM palm_readings WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2
       )`,
      [user.id, MAX_READINGS],
    );
    return NextResponse.json({ ok: true, id, unlocked: false }, { status: 201 });
  }

  // Guest path.
  if (row && row.user_id !== null) {
    return NextResponse.json({ error: "reading already exists" }, { status: 409 });
  }
  if (row) {
    // Re-saving an existing guest row: no new token is minted and
    // the stored hash is never revealed.
    return NextResponse.json(
      { ok: true, id, unlocked: row.unlocked === true },
      { status: 200 },
    );
  }
  const claimToken = randomBytes(32).toString("hex");
  await query(
    `INSERT INTO palm_readings (user_id, reading_id, claim_token_hash, created_at, data)
     VALUES (NULL, $1, $2, $3, $4)`,
    [id, hashClaimToken(claimToken), createdAt, JSON.stringify(cleanData)],
  );
  return NextResponse.json({ ok: true, id, unlocked: false, claimToken }, { status: 201 });
}
