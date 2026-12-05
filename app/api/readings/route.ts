import { randomBytes } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import {
  PalmReadingRow,
  dbConfigured,
  derivePreview,
  ensureSchema,
  handSideOfRow,
  hashClaimToken,
  query,
} from "@/lib/db";

export const dynamic = "force-dynamic";
const MAX_READINGS = 100;
const ROW_COLS = `user_id, reading_id, claim_token_hash, created_at, data, hand_side, pair_id, share_data, unlocked, unlocked_at, basic, gift_discount`;

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function validSide(v: unknown): "left" | "right" | null {
  const s = String(v || "").toLowerCase();
  return s === "left" || s === "right" ? s : null;
}

async function resolvePairRow(
  req: NextRequest,
  pairId: string,
  pairClaimToken: string,
  userId: string | null,
): Promise<PalmReadingRow | null> {
  if (!pairId) return null;
  if (userId) {
    const owned = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS} FROM palm_readings WHERE user_id = $1 AND reading_id = $2`,
      [userId, pairId],
    );
    if (owned[0]) return owned[0];
  }
  if (pairClaimToken) {
    const guest = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1 AND claim_token_hash = $2 AND user_id IS NULL`,
      [pairId, hashClaimToken(pairClaimToken)],
    );
    return guest[0] ?? null;
  }
  return null;
}

async function linkPair(id: string, side: "left" | "right" | null, pair: PalmReadingRow | null): Promise<string> {
  if (!side || !pair || pair.reading_id === id) return "";
  const pairSide = handSideOfRow(pair);
  if (!pairSide || pairSide === side) return "";
  await query(`UPDATE palm_readings SET pair_id = $1 WHERE reading_id = $2`, [pair.reading_id, id]);
  await query(`UPDATE palm_readings SET pair_id = $1 WHERE reading_id = $2`, [id, pair.reading_id]);
  return pair.reading_id;
}

/** Signed in only: entitlement summaries, newest first. Legacy
 *  rows still carry a server preview; local-scan rows carry only
 *  flags and hand side, and the client merges its on-device
 *  preview. Full legacy `data` is never included here. */
export async function GET(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const user = await getSessionUser(req);
  if (!user) return NextResponse.json({ error: "sign in required" }, { status: 401 });
  await ensureSchema();
  const rows = await query<PalmReadingRow>(
    `SELECT ${ROW_COLS}
     FROM palm_readings WHERE user_id = $1 ORDER BY created_at DESC`,
    [user.id],
  );
  return NextResponse.json({
    readings: rows.map((r) => ({
      id: r.reading_id,
      createdAt: r.created_at,
      unlocked: r.unlocked === true,
      basic: r.basic === true,
      giftDiscount: r.gift_discount === true,
      pairId: r.pair_id || undefined,
      handSide: handSideOfRow(r),
      localOnly: !r.data,
      preview: r.data ? derivePreview(r.data) : {
        handType: null,
        element: null,
        handSide: handSideOfRow(r),
        summary: null,
        topFindings: null,
        findingCount: 0,
        lockedTitles: [],
        traceNorm: null,
        skinTone: null,
        photoOverlay: null,
      },
    })),
  });
}

/** Register a reading's entitlement record. New scans stay on
 *  the device: the client sends only id, createdAt, handSide and
 *  an explicit pair link. A legacy `data` payload is accepted
 *  only to derive handSide for old clients and is not stored.
 *  - Signed in: stored under the caller.
 *  - Guest: stored with user_id NULL and a random claim token
 *    whose SHA-256 hash only is stored. The raw token is returned
 *    exactly once.
 *  Unlock columns are never set from client input. */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as {
    id?: unknown;
    createdAt?: unknown;
    handSide?: unknown;
    pairId?: unknown;
    pairClaimToken?: unknown;
    data?: unknown;
  } | null;
  const id = body?.id;
  const createdAt = body?.createdAt;
  const legacySide = isPlainObject(body?.data) ? validSide(body.data.handSide) : null;
  const side = validSide(body?.handSide) || legacySide;
  if (typeof id !== "string" || !id || typeof createdAt !== "number" || !Number.isFinite(createdAt) || !side) {
    return NextResponse.json({ error: "invalid reading" }, { status: 400 });
  }
  await ensureSchema();
  const user = await getSessionUser(req).catch(() => null);
  const pairIdInput = typeof body?.pairId === "string" ? body.pairId : "";
  const pairClaimToken = typeof body?.pairClaimToken === "string" ? body.pairClaimToken : "";

  const existing = await query<PalmReadingRow>(
    `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1`,
    [id],
  );
  const row = existing[0] ?? null;

  if (user) {
    if (row && row.user_id !== null && row.user_id !== user.id) {
      return NextResponse.json({ error: "reading already exists" }, { status: 409 });
    }
    if (row && row.user_id === null) {
      return NextResponse.json(
        { error: "reading is held as a guest reading — claim it first" },
        { status: 409 },
      );
    }
    if (row) {
      await query(
        `UPDATE palm_readings SET created_at = $1, hand_side = COALESCE(hand_side, $2)
         WHERE user_id = $3 AND reading_id = $4`,
        [createdAt, side, user.id, id],
      );
      const pair = await resolvePairRow(req, pairIdInput, pairClaimToken, user.id).catch(() => null);
      const pairId = await linkPair(id, side, pair).catch(() => "");
      return NextResponse.json(
        { ok: true, id, unlocked: row.unlocked === true, basic: row.basic === true, ...(pairId ? { pairId } : {}) },
        { status: 200 },
      );
    }
    await query(
      `INSERT INTO palm_readings (user_id, reading_id, claim_token_hash, created_at, data, hand_side)
       VALUES ($1, $2, NULL, $3, NULL, $4)`,
      [user.id, id, createdAt, side],
    );
    const pair = await resolvePairRow(req, pairIdInput, pairClaimToken, user.id).catch(() => null);
    const pairId = await linkPair(id, side, pair).catch(() => "");
    await query(
      `DELETE FROM palm_readings WHERE user_id = $1 AND reading_id NOT IN (
         SELECT reading_id FROM palm_readings WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2
       )`,
      [user.id, MAX_READINGS],
    );
    return NextResponse.json({ ok: true, id, unlocked: false, basic: false, ...(pairId ? { pairId } : {}) }, { status: 201 });
  }

  if (row && row.user_id !== null) {
    return NextResponse.json({ error: "reading already exists" }, { status: 409 });
  }
  if (row) {
    const pair = await resolvePairRow(req, pairIdInput, pairClaimToken, null).catch(() => null);
    const pairId = await linkPair(id, side, pair).catch(() => "");
    return NextResponse.json(
      { ok: true, id, unlocked: row.unlocked === true, basic: row.basic === true, ...(pairId ? { pairId } : {}) },
      { status: 200 },
    );
  }
  const claimToken = randomBytes(32).toString("hex");
  await query(
    `INSERT INTO palm_readings (user_id, reading_id, claim_token_hash, created_at, data, hand_side)
     VALUES (NULL, $1, $2, $3, NULL, $4)`,
    [id, hashClaimToken(claimToken), createdAt, side],
  );
  const pair = await resolvePairRow(req, pairIdInput, pairClaimToken, null).catch(() => null);
  const pairId = await linkPair(id, side, pair).catch(() => "");
  return NextResponse.json({ ok: true, id, unlocked: false, basic: false, claimToken, ...(pairId ? { pairId } : {}) }, { status: 201 });
}
