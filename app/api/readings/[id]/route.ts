import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { FINGER_NAMES } from "@/lib/palm/analysis";
import { fingertipNoteFromRidges } from "@/lib/palm/reading";
import {
  PalmReadingRow,
  dbConfigured,
  ensureSchema,
  handSideOfRow,
  hashClaimToken,
  query,
  toReadingResponse,
} from "@/lib/db";

const ROW_COLS = `user_id, reading_id, claim_token_hash, created_at, data, hand_side, pair_id, share_data, unlocked, unlocked_at, basic, gift_discount`;

/** The other palm of this one reading (Adam, 2026-12-01:
 *  one reading for both palms). The pair must be named
 *  explicitly by the caller (the device's own hand pairing)
 *  and ownership proven the same way as the main row: the
 *  signed-in owner's row, or a guest pair whose claim token
 *  the caller supplies. Never inferred from other readings
 *  in the account — that leaked one hand's unlock onto
 *  unrelated readings. */
async function resolvePair(
  req: NextRequest,
  row: PalmReadingRow,
  userId: string | null,
): Promise<{ unlocked: boolean; basic: boolean; pairId: string } | null> {
  const side = handSideOfRow(row);
  if (!side) return null;
  const pairId = req.nextUrl.searchParams.get("pair") || row.pair_id || "";
  if (!pairId || pairId === row.reading_id) return null;
  const flags = (r: PalmReadingRow) => ({ unlocked: r.unlocked === true, basic: r.basic === true, pairId: r.reading_id });
  if (userId) {
    const owned = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS} FROM palm_readings WHERE user_id = $1 AND reading_id = $2`,
      [userId, pairId],
    );
    const pair = owned[0];
    if (!pair || handSideOfRow(pair) === side || !handSideOfRow(pair)) return null;
    return flags(pair);
  }
  const pairClaim = req.nextUrl.searchParams.get("pairClaim") ?? "";
  const guest = pairClaim
    ? await query<PalmReadingRow>(
        `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1 AND claim_token_hash = $2 AND user_id IS NULL`,
        [pairId, hashClaimToken(pairClaim)],
      )
    : row.pair_id === pairId
      ? await query<PalmReadingRow>(
          `SELECT ${ROW_COLS} FROM palm_readings WHERE reading_id = $1 AND user_id IS NULL`,
          [pairId],
        )
      : [];
  const pair = guest[0];
  if (!pair || handSideOfRow(pair) === side || !handSideOfRow(pair)) return null;
  return flags(pair);
}

export const dynamic = "force-dynamic";

/** Fetch one reading. Resolved in order:
 *  (a) the signed-in caller's own row;
 *  (b) a guest row whose claim_token_hash matches ?claim=<token>.
 *  Unknown id/claim → 404. The response is always server-shaped:
 *  full `data` is included ONLY when the row's `unlocked` column is
 *  true (enforced inside toReadingResponse). */
export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  await ensureSchema();
  const user = await getSessionUser(req).catch(() => null);
  if (user) {
    const owned = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS}
       FROM palm_readings WHERE user_id = $1 AND reading_id = $2`,
      [user.id, params.id],
    );
    if (owned[0]) {
      const pair = await resolvePair(req, owned[0], user.id).catch(() => null);
      return NextResponse.json(toReadingResponse(owned[0], pair));
    }
  }
  const claim = req.nextUrl.searchParams.get("claim") ?? "";
  if (claim) {
    const guest = await query<PalmReadingRow>(
      `SELECT ${ROW_COLS}
       FROM palm_readings WHERE reading_id = $1 AND claim_token_hash = $2 AND user_id IS NULL`,
      [params.id, hashClaimToken(claim)],
    );
    if (guest[0]) {
      const pair = await resolvePair(req, guest[0], null).catch(() => null);
      return NextResponse.json(toReadingResponse(guest[0], pair));
    }
  }
  return NextResponse.json({ error: "reading not found" }, { status: 404 });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const RIDGE_PATTERN_NAMES = ["loop", "whorl", "arch", "tented arch", "composite"];

/** One close-up ridge entry, strictly validated. Anything outside
 *  this shape is rejected — the server never stores free-form
 *  client report text through this route. */
function validRidgeEntry(v: unknown): boolean {
  if (!isPlainObject(v)) return false;
  if (typeof v.finger !== "string" || !FINGER_NAMES.includes(v.finger)) return false;
  if (!(v.pattern === null || (typeof v.pattern === "string" && RIDGE_PATTERN_NAMES.includes(v.pattern)))) return false;
  if (!(v.confidence === null || (typeof v.confidence === "number" && Number.isFinite(v.confidence) && v.confidence >= 0 && v.confidence <= 100))) return false;
  if (typeof v.resolvable !== "boolean") return false;
  if (v.resolvable && v.pattern === null) return false;
  if (typeof v.note !== "string" || v.note.length > 300) return false;
  return true;
}

/** Merge finger close-up analysis and self-reported photo-gap
 *  answers into a stored reading.
 *  Auth mirrors GET: the signed-in owner's row, or a guest row
 *  whose claim token matches (body.claimToken, hash-compared,
 *  user_id IS NULL). Unknown id / wrong owner / wrong claim → 404
 *  (never distinguished). The `unlocked` column is never touched,
 *  and no unlock flag or price is ever accepted from the client:
 *  only ridge patterns, close-up flags, the back-close-up
 *  confirmation note, and the three strict-enum photo-gap answers
 *  are merged. `fingersFront: []` records the close-up as provided
 *  without changing any pattern. */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as {
    fingersFront?: unknown;
    fingersBack?: unknown;
    backCloseupNote?: unknown;
    dominantHand?: unknown;
    thumbFlexibility?: unknown;
    palmFirmness?: unknown;
    claimToken?: unknown;
  } | null;
  const hasFront = body?.fingersFront !== undefined;
  const hasBack = body?.fingersBack !== undefined;
  const hasNote = body?.backCloseupNote !== undefined;
  /* Photo-gap answers: strict enums only. An invalid value is
     ignored outright (never stored, never an error); only valid
     values count toward the merge gate. */
  const validDominant = typeof body?.dominantHand === "string" && ["left", "right"].includes(body.dominantHand);
  const validFlex = typeof body?.thumbFlexibility === "string" && ["flexible", "some", "stiff"].includes(body.thumbFlexibility);
  const validFirm = typeof body?.palmFirmness === "string" && ["firm", "medium", "soft"].includes(body.palmFirmness);
  if (!hasFront && !hasBack && !hasNote && !validDominant && !validFlex && !validFirm) {
    return NextResponse.json({ error: "nothing to merge" }, { status: 400 });
  }
  if (hasFront) {
    if (!Array.isArray(body!.fingersFront) || body!.fingersFront.length > 4) {
      return NextResponse.json({ error: "invalid close-up patterns" }, { status: 400 });
    }
    const seen = new Set<string>();
    for (const e of body!.fingersFront as unknown[]) {
      if (!validRidgeEntry(e)) return NextResponse.json({ error: "invalid close-up patterns" }, { status: 400 });
      const finger = (e as { finger: string }).finger;
      if (seen.has(finger)) return NextResponse.json({ error: "duplicate finger" }, { status: 400 });
      seen.add(finger);
    }
  }
  if (hasBack && body!.fingersBack !== true) {
    return NextResponse.json({ error: "invalid close-up flag" }, { status: 400 });
  }
  if (hasNote && (typeof body!.backCloseupNote !== "string" || body!.backCloseupNote.length > 300)) {
    return NextResponse.json({ error: "invalid confirmation note" }, { status: 400 });
  }
  await ensureSchema();
  const user = await getSessionUser(req).catch(() => null);
  let row: PalmReadingRow | null = null;
  if (user) {
    const owned = await query<PalmReadingRow>(
      `SELECT user_id, reading_id, claim_token_hash, created_at, data, hand_side, pair_id, share_data, unlocked, unlocked_at, basic, gift_discount
       FROM palm_readings WHERE user_id = $1 AND reading_id = $2`,
      [user.id, params.id],
    );
    row = owned[0] ?? null;
  }
  if (!row) {
    const claim = typeof body?.claimToken === "string" ? body.claimToken : "";
    if (claim) {
      const guest = await query<PalmReadingRow>(
        `SELECT user_id, reading_id, claim_token_hash, created_at, data, hand_side, pair_id, share_data, unlocked, unlocked_at, basic, gift_discount
         FROM palm_readings WHERE reading_id = $1 AND claim_token_hash = $2 AND user_id IS NULL`,
        [params.id, hashClaimToken(claim)],
      );
      row = guest[0] ?? null;
    }
  }
  if (!row) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  if (!row.data) {
    /* Local-scan reading: close-up/detail facts live on the
       device. The server validates ownership and leaves the
       entitlement record untouched. */
    return NextResponse.json({ ok: true, id: params.id, unlocked: row.unlocked === true, localOnly: true });
  }

  let data: Record<string, unknown>;
  try {
    data = (typeof row.data === "string" ? JSON.parse(row.data) : row.data) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "stored reading unreadable" }, { status: 500 });
  }
  if (!isPlainObject(data)) return NextResponse.json({ error: "stored reading unreadable" }, { status: 500 });
  delete data.unlocked;

  const photos = (isPlainObject(data.photos) ? data.photos : {}) as Record<string, unknown>;
  photos.front = true;
  if (hasFront) photos.fingersFront = true;
  if (hasBack) photos.fingersBack = true;
  data.photos = photos;

  if (hasFront) {
    const ridges = (Array.isArray(data.ridgePatterns) ? [...data.ridgePatterns] : []) as Array<Record<string, unknown>>;
    let replaced = 0;
    for (const e of body!.fingersFront as Array<{ finger: string; pattern: string | null; confidence: number | null; resolvable: boolean; note: string }>) {
      if (!e.resolvable || !e.pattern) continue;
      const entry = { finger: e.finger, pattern: e.pattern, confidence: e.confidence, resolvable: true, note: e.note, source: "close-up" };
      const idx = ridges.findIndex((r) => r.finger === e.finger);
      if (idx >= 0) ridges[idx] = entry;
      else ridges.push(entry);
      replaced++;
    }
    data.ridgePatterns = ridges;
    if (replaced > 0) {
      const note = fingertipNoteFromRidges(ridges as unknown as Parameters<typeof fingertipNoteFromRidges>[0]);
      data.fingertipNote = note;
      data.ridgeSource = ridges.every((r) => r.source === "close-up") ? "close-up" : "mixed";
      if (Array.isArray(data.findings)) {
        for (const f of data.findings as Array<Record<string, unknown>>) {
          /* Old readings carry the "(Jaquin)" title variant. */
          if (f.title === "Fingertip ridge patterns" || f.title === "Fingertip ridge patterns (Jaquin)") f.detail = note;
          if (f.title === "What was passed over") f.detail = note;
        }
      }
      if (Array.isArray(data.passedOver)) {
        data.passedOver = (data.passedOver as unknown[]).filter(
          (p) => !(typeof p === "string" && ridges.some((r) => r.resolvable && p.startsWith(`${r.finger} fingertip ridge`))),
        );
      }
    }
  }
  if (hasNote && typeof body!.backCloseupNote === "string" && body!.backCloseupNote) {
    /* A stored confirmation note implies its back close-up was provided. */
    photos.fingersBack = true;
    data.backCloseupNote = body!.backCloseupNote;
    if (Array.isArray(data.findings)) {
      for (const f of data.findings as Array<Record<string, unknown>>) {
        if (f.title === "Fingertips, tip by tip" && typeof f.detail === "string") {
          f.detail = `${f.detail} ${body!.backCloseupNote as string}`;
        }
      }
    }
  }

  /* Self-reported photo-gap answers: stored as fields; the display
     sentences are derived at render time by buildSections, so
     nothing else is re-derived here. Answering firmness drops the
     firmness passed-over item, same prefix-match pattern as the
     ridge filter above. */
  if (validDominant) data.dominantHand = body!.dominantHand as string;
  if (validFlex) data.thumbFlexibility = body!.thumbFlexibility as string;
  if (validFirm) {
    data.palmFirmness = body!.palmFirmness as string;
    if (Array.isArray(data.passedOver)) {
      data.passedOver = (data.passedOver as unknown[]).filter(
        (p) => !(typeof p === "string" && p.startsWith("How firm or soft your palm feels")),
      );
    }
  }

  if (user) {
    await query(
      `UPDATE palm_readings SET data = $1 WHERE user_id = $2 AND reading_id = $3`,
      [JSON.stringify(data), user.id, params.id],
    );
  } else {
    await query(
      `UPDATE palm_readings SET data = $1 WHERE reading_id = $2 AND user_id IS NULL`,
      [JSON.stringify(data), params.id],
    );
  }
  return NextResponse.json({ ok: true, id: params.id, unlocked: row.unlocked === true });
}
