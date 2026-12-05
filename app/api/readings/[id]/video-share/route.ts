import { NextRequest, NextResponse } from "next/server";
import { resolveReadingRow } from "@/lib/checkoutResolve";
import { PalmReadingRow, dbConfigured, ensureSchema, handSideOfRow, hashClaimToken, query } from "@/lib/db";
import { verifyVideoShareToken, videoShareToken } from "@/lib/videoShare";
import { derivePreview } from "@/lib/db";
import { previewFromInputs } from "@/lib/palm/reportGen";
import type { PalmAnalysis, PalmScanInputs, ServerPreview } from "@/lib/palm/types";

export const dynamic = "force-dynamic";
const ROW_COLS = `user_id, reading_id, claim_token_hash, created_at, data, hand_side, pair_id, share_data, unlocked, unlocked_at, basic, gift_discount`;

const INPUT_KEYS = [
  "handSide", "handType", "element", "fingerLengthRatio", "palmRatio", "thumbSize", "thumbConfidence",
  "dominantMountName", "mounts", "lines", "markingFacts", "heartFork", "ridgePatterns", "ridgeSource",
  "passedOverKeys", "photos", "thumbSegments", "dominantHand", "thumbFlexibility", "palmFirmness",
  "backCloseupAgrees", "palmCloseupRegistered", "palmCloseupFoundNew", "geometry", "traceNorm",
  "skinTone", "photoOverlay", "findingSeeds",
] as const;

function sanitizeInputs(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of INPUT_KEYS) if (k in src) out[k] = src[k];
  return out.handSide === "left" || out.handSide === "right" ? out : null;
}

async function resolvePair(
  row: PalmReadingRow,
  userId: string | null,
  pairId: string,
  pairClaim: string,
): Promise<PalmReadingRow | null> {
  const side = handSideOfRow(row);
  const pid = pairId || row.pair_id || "";
  if (!side || !pid || pid === row.reading_id) return null;
  let pair: PalmReadingRow | null = null;
  if (userId) {
    const owned = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS} FROM palm_readings WHERE user_id = $1 AND reading_id = $2`,
      [userId, pid],
    );
    pair = owned[0] ?? null;
  }
  if (!pair && pairClaim) {
    const guest = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1 AND claim_token_hash = $2 AND user_id IS NULL`,
      [pid, hashClaimToken(pairClaim)],
    );
    pair = guest[0] ?? null;
  } else if (!pair && row.pair_id === pid) {
    const guest = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1 AND user_id IS NULL`,
      [pid],
    );
    pair = guest[0] ?? null;
  }
  if (!pair || !handSideOfRow(pair) || handSideOfRow(pair) === side) return null;
  return pair;
}

/** Explicit share only. The owner taps Share; the client may
 *  upload a scan-fact snapshot (never report text) so the
 *  public video page can play. Saving or opening a reading
 *  never uploads scan payloads. Full-video links still
 *  require server-confirmed full entitlement. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  await ensureSchema();
  let body: { full?: boolean; claimToken?: string; pairId?: string; pairClaimToken?: string; inputs?: unknown } = {};
  try { body = await req.json(); } catch { /* empty body = legacy full mint */ }
  const claim = typeof body.claimToken === "string" ? body.claimToken : "";
  const { row, userId } = await resolveReadingRow(req, params.id, claim);
  if (!row) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  const pair = await resolvePair(row, userId, body.pairId || "", body.pairClaimToken || "").catch(() => null);
  const unlocked = row.unlocked === true || pair?.unlocked === true;
  const inputs = sanitizeInputs(body.inputs);
  if (inputs) {
    await query(`UPDATE palm_readings SET share_data = $2::jsonb WHERE reading_id = $1`, [row.reading_id, JSON.stringify(inputs)]);
  }
  if (body.full === true || body.full === undefined) {
    if (!unlocked) return NextResponse.json({ error: "full reading required" }, { status: 403 });
    const token = videoShareToken(row.reading_id);
    if (!token) return NextResponse.json({ error: "not configured" }, { status: 503 });
    return NextResponse.json({ url: `/v/${encodeURIComponent(row.reading_id)}?s=${token}` });
  }
  if (!inputs && !row.data && !row.share_data) {
    return NextResponse.json({ error: "share snapshot required" }, { status: 409 });
  }
  return NextResponse.json({ url: `/v/${encodeURIComponent(row.reading_id)}` });
}

/** Public share payload for the static /v page: preview data
 *  from the explicit share snapshot (or legacy stored data),
 *  plus full-video inputs only when the minted token is valid
 *  and the server row is full-unlocked. The recipient's
 *  browser generates the full video client-side. */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  await ensureSchema();
  const rows = await query<PalmReadingRow>(
    `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1`,
    [params.id],
  ).catch(() => []);
  const row = rows[0];
  if (!row) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  const token = req.nextUrl.searchParams.get("s") || "";
  const full = row.unlocked === true && verifyVideoShareToken(params.id, token);
  const shareInputs = row.share_data && typeof row.share_data === "object" ? (row.share_data as PalmScanInputs) : null;
  if (shareInputs && shareInputs.element) {
    return NextResponse.json({
      id: row.reading_id,
      createdAt: row.created_at,
      unlocked: full,
      preview: previewFromInputs(shareInputs),
      localInputs: shareInputs,
      localOnly: true,
    });
  }
  const p = derivePreview(row.data);
  if (!p.element) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  const preview: ServerPreview = {
    handType: typeof p.handType === "string" ? p.handType : "",
    element: String(p.element),
    handSide: typeof p.handSide === "string" ? p.handSide : "left",
    summary: typeof p.summary === "string" ? p.summary : "",
    topFindings: (p.topFindings ?? []) as ServerPreview["topFindings"],
    findingCount: p.findingCount,
    lockedTitles: p.lockedTitles,
    traceNorm: p.traceNorm as ServerPreview["traceNorm"],
    skinTone: p.skinTone as ServerPreview["skinTone"],
    photoOverlay: p.photoOverlay as ServerPreview["photoOverlay"],
  };
  return NextResponse.json({
    id: row.reading_id,
    createdAt: row.created_at,
    unlocked: full,
    preview,
    ...(full ? { data: row.data as PalmAnalysis } : {}),
  });
}
