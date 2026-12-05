// Postgres access for palm accounts + readings.
// Tables are palm_-prefixed so the database can be shared safely.
// Everything degrades gracefully: when DATABASE_URL is not set the
// APIs report "not configured" (503) and the build never crashes
// (lazy clients, same pattern as eyeKnow).

import { createHash } from "crypto";
import { Pool } from "pg";

/** Guest claim tokens are stored only as SHA-256 hashes, like
 *  session tokens. The raw token is returned to the client exactly
 *  once, at save time, and never stored or logged. */
export function hashClaimToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

declare global {
  // eslint-disable-next-line no-var
  var __palmPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __palmSchemaReady: Promise<void> | undefined;
}

/** Connection string: plain DATABASE_URL first, then the Vercel Neon
 *  integration variables (palm_-prefixed) that the palm-reading project
 *  carries, so the app works in whichever project it is deployed to. */
export function dbConnectionString(): string {
  return (
    process.env.DATABASE_URL ||
    process.env.palm_DATABASE_URL ||
    process.env.palm_POSTGRES_URL ||
    process.env.palm_POSTGRES_URL_NON_POOLING ||
    ""
  );
}

export function dbConfigured(): boolean {
  return Boolean(dbConnectionString());
}

export function getPool(): Pool {
  const connectionString = dbConnectionString();
  if (!connectionString) throw new Error("database is not configured");
  if (!globalThis.__palmPool) {
    globalThis.__palmPool = new Pool({
      connectionString,
      ssl: connectionString.includes("localhost")
        ? undefined
        : { rejectUnauthorized: false },
      max: 5,
    });
  }
  return globalThis.__palmPool;
}

export async function query<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await getPool().query(text, params as never[]);
  return res.rows as T[];
}

export function ensureSchema(): Promise<void> {
  if (!globalThis.__palmSchemaReady) {
    globalThis.__palmSchemaReady = (async () => {
      await query(`CREATE TABLE IF NOT EXISTS palm_users (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      await query(`CREATE TABLE IF NOT EXISTS palm_sessions (
        token_hash TEXT PRIMARY KEY,
        user_id UUID NOT NULL REFERENCES palm_users(id) ON DELETE CASCADE,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      // KEYING (read this before changing it): Postgres forbids NULL
      // in a PRIMARY KEY, so (user_id, reading_id) cannot literally
      // be the primary key while guest rows carry user_id NULL.
      // Instead palm_readings has NO primary key and two UNIQUE
      // indexes that together enforce the same invariant:
      //  - palm_readings_reading_id_uidx: UNIQUE on reading_id alone,
      //    so a reading exists at most once, owned or guest.
      //  - palm_readings_user_reading_uidx: UNIQUE on
      //    (user_id, reading_id) WHERE user_id IS NOT NULL, so one
      //    owner holds at most one row per reading.
      // Owned rows are addressed by (user_id, reading_id); guest rows
      // are addressed by reading_id + claim_token_hash. Claiming a
      // guest reading is an UPDATE of that single row (user_id set,
      // claim_token_hash cleared) — never a second row — so an unlock
      // recorded on the guest row survives the claim.
      await query(`CREATE TABLE IF NOT EXISTS palm_readings (
        user_id UUID REFERENCES palm_users(id) ON DELETE CASCADE,
        reading_id TEXT NOT NULL,
        claim_token_hash TEXT,
        created_at BIGINT NOT NULL,
        data JSONB,
        unlocked BOOLEAN NOT NULL DEFAULT false,
        unlocked_at TIMESTAMPTZ
      )`);
      await query(
        `CREATE UNIQUE INDEX IF NOT EXISTS palm_readings_reading_id_uidx ON palm_readings (reading_id)`,
      );
      await query(
        `CREATE UNIQUE INDEX IF NOT EXISTS palm_readings_user_reading_uidx ON palm_readings (user_id, reading_id) WHERE user_id IS NOT NULL`,
      );
      await query(`ALTER TABLE palm_readings ADD COLUMN IF NOT EXISTS claim_token_hash TEXT`);
      await query(`ALTER TABLE palm_readings ALTER COLUMN data DROP NOT NULL`);
      await query(`ALTER TABLE palm_readings ADD COLUMN IF NOT EXISTS hand_side TEXT`);
      await query(`ALTER TABLE palm_readings ADD COLUMN IF NOT EXISTS pair_id TEXT`);
      await query(`ALTER TABLE palm_readings ADD COLUMN IF NOT EXISTS share_data JSONB`);
      await query(`UPDATE palm_readings SET hand_side = lower(data->>'handSide') WHERE hand_side IS NULL AND data IS NOT NULL AND lower(data->>'handSide') IN ('left','right')`);
      await query(`ALTER TABLE palm_readings ADD COLUMN IF NOT EXISTS unlocked BOOLEAN NOT NULL DEFAULT false`);
      await query(`ALTER TABLE palm_readings ADD COLUMN IF NOT EXISTS unlocked_at TIMESTAMPTZ`);
      // Audit trail for free promo-code unlocks: one row per reading
      // (UNIQUE on reading_id), recording the reading, the normalized
      // code used, and when. Written only by the promo route, never
      // from client input.
      await query(`CREATE TABLE IF NOT EXISTS palm_promo_unlocks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        reading_id TEXT NOT NULL UNIQUE,
        code_used TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      await query(`CREATE TABLE IF NOT EXISTS palm_purchases (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID REFERENCES palm_users(id) ON DELETE CASCADE,
        reading_id TEXT NOT NULL,
        stripe_session_id TEXT NOT NULL UNIQUE,
        amount_cents INTEGER NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      // Restructure (2026-11-05), mirroring eyeKnow: a $3 basic
      // tier (top 5 findings in full + the hand chart), a
      // supporter-gift discount flag on the reading, affiliate
      // attribution on purchases, gift links, and the affiliate
      // program tables. All additive; old rows default safely.
      await query(`ALTER TABLE palm_readings ADD COLUMN IF NOT EXISTS basic BOOLEAN NOT NULL DEFAULT false`);
      await query(`ALTER TABLE palm_readings ADD COLUMN IF NOT EXISTS basic_at TIMESTAMPTZ`);
      await query(`ALTER TABLE palm_readings ADD COLUMN IF NOT EXISTS gift_discount BOOLEAN NOT NULL DEFAULT false`);
      await query(`ALTER TABLE palm_purchases ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'full'`);
      await query(`ALTER TABLE palm_purchases ADD COLUMN IF NOT EXISTS affiliate_code TEXT`);
      await query(`ALTER TABLE palm_purchases ADD COLUMN IF NOT EXISTS affiliate_share_cents INTEGER`);
      await query(`CREATE TABLE IF NOT EXISTS palm_affiliates (
        user_id UUID PRIMARY KEY REFERENCES palm_users(id) ON DELETE CASCADE,
        code TEXT NOT NULL UNIQUE,
        slug TEXT UNIQUE,
        price_cents INTEGER NOT NULL DEFAULT 599,
        terms_agreed_at TIMESTAMPTZ,
        terms_version TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      await query(`CREATE TABLE IF NOT EXISTS palm_affiliate_clicks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      await query(`CREATE TABLE IF NOT EXISTS palm_affiliate_sales (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code TEXT NOT NULL,
        reading_id TEXT NOT NULL,
        stripe_session_id TEXT NOT NULL UNIQUE,
        charged_cents INTEGER NOT NULL,
        share_cents INTEGER NOT NULL,
        buyer_user_id UUID,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`);
      await query(`CREATE TABLE IF NOT EXISTS palm_payout_requests (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id UUID NOT NULL REFERENCES palm_users(id) ON DELETE CASCADE,
        amount_cents INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        status_detail TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        resolved_at TIMESTAMPTZ
      )`);
      await query(`CREATE TABLE IF NOT EXISTS palm_gift_links (
        token TEXT PRIMARY KEY,
        grantor_user_id UUID NOT NULL REFERENCES palm_users(id) ON DELETE CASCADE,
        purchase_session_id TEXT NOT NULL,
        ref_code TEXT,
        claimed_reading_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        claimed_at TIMESTAMPTZ
      )`);
    })().catch((err) => {
      globalThis.__palmSchemaReady = undefined;
      throw err;
    });
  }
  return globalThis.__palmSchemaReady;
}

// ---------------------------------------------------------------------------
// Server-shaped reading responses (the paywall boundary).
//
// The free preview is derived here, server-side, from the stored JSON:
// hand type + element + hand side + summary + the first 5 findings.
// Everything else in `data` stays locked. The unlock flag in every
// response comes from the row's `unlocked` COLUMN, never from the
// stored JSON payload — a client payload cannot forge an unlock.
// ---------------------------------------------------------------------------

export interface PalmPreview {
  handType: unknown;
  element: unknown;
  handSide: unknown;
  summary: string | null;
  topFindings: unknown[] | null;
  findingCount: number;
  lockedTitles: string[];
  traceNorm: Record<string, Array<Array<[number, number]>>> | null;
  skinTone: { base: string; light: string; dark: string } | null;
  photoOverlay: Record<string, unknown> | null;
}

interface FindingLike {
  title: string;
  detail: string;
  confidence?: number | null;
}

function parseData(data: unknown): Record<string, unknown> | null {
  const obj =
    (typeof data === "string"
      ? (() => {
          try {
            return JSON.parse(data) as Record<string, unknown>;
          } catch {
            return null;
          }
        })()
      : data) as Record<string, unknown> | null;
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
  return obj;
}

/** Confidence-first ordering (restructure, 2026-11-05), the same
 *  rule as lib/palm/types.ts sortByConfidence — duplicated here
 *  because this module must not import client-side palm code.
 *  Descending by confidence, stable, unrated (null) last. */
function sortFindings(findings: FindingLike[]): FindingLike[] {
  return findings
    .map((f, i) => ({ f, i }))
    .sort((a, b) => {
      const ca = typeof a.f.confidence === "number" ? a.f.confidence : -1;
      const cb = typeof b.f.confidence === "number" ? b.f.confidence : -1;
      if (cb !== ca) return cb - ca;
      return a.i - b.i;
    })
    .map((w) => w.f);
}

/** Adam, 2026-11-30: strip the removed lifespan-disclaimer
 *  wording from readings stored before the change. */
function stripRemovedWording(s: string): string {
  return (s || "")
    .replace(/\s*—\s*never (?:to )?how long you will live\s*—\s*/g, " — ")
    .replace(/\s*—\s*never (?:to )?how long you will live\./g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

function firstSentence(detail: string): string {
  const t = detail.trim();
  const m = t.match(/^[^.!?]+[.!?]/);
  return m ? m[0].trim() : t;
}

function sortedFindingsOf(obj: Record<string, unknown> | null): FindingLike[] {
  if (!obj || !Array.isArray(obj.findings)) return [];
  return sortFindings(obj.findings as FindingLike[]);
}

/** The preview is confidence-first now: hand type + element + side
 *  + summary + the 5 MOST CONFIDENT findings, each trimmed to its
 *  first sentence, plus the count and the locked findings' titles.
 *  Sorting happens here server-side, so readings stored before the
 *  restructure are re-ordered too. */
export function derivePreview(data: unknown): PalmPreview {
  const obj = parseData(data);
  if (!obj) {
    return {
      handType: null,
      element: null,
      handSide: null,
      summary: null,
      topFindings: null,
      findingCount: 0,
      lockedTitles: [],
      traceNorm: null,
      skinTone: null,
      photoOverlay: null,
    };
  }
  const sorted = sortedFindingsOf(obj);
  return {
    handType: obj.handType ?? null,
    element: obj.element ?? null,
    handSide: obj.handSide ?? null,
    summary: typeof obj.summary === "string" ? obj.summary : null,
    topFindings: sorted.slice(0, 5).map((f) => ({ ...f, detail: firstSentence(stripRemovedWording(f.detail)) })),
    findingCount: sorted.length,
    lockedTitles: sorted.slice(5).map((f) => f.title),
    traceNorm:
      obj.traceNorm && typeof obj.traceNorm === "object" && !Array.isArray(obj.traceNorm)
        ? (obj.traceNorm as Record<string, Array<Array<[number, number]>>>)
        : null,
    skinTone:
      obj.skinTone && typeof obj.skinTone === "object" && typeof (obj.skinTone as { base?: unknown }).base === "string"
        ? (obj.skinTone as { base: string; light: string; dark: string })
        : null,
    photoOverlay:
      obj.photoOverlay && typeof obj.photoOverlay === "object" && !Array.isArray(obj.photoOverlay)
        ? (obj.photoOverlay as Record<string, unknown>)
        : null,
  };
}

/** The basic tier's slice of a stored reading: the top 5 findings
 *  IN FULL (untrimmed) plus the hand chart. Nothing else leaves
 *  the server for a basic reading. */
export function deriveBasicData(data: unknown): Record<string, unknown> | null {
  const obj = parseData(data);
  if (!obj) return null;
  const sorted = sortedFindingsOf(obj);
  return {
    handType: obj.handType ?? null,
    element: obj.element ?? null,
    handSide: obj.handSide ?? null,
    summary: typeof obj.summary === "string" ? obj.summary : null,
    findings: sorted.slice(0, 5).map((f) => ({ ...f, detail: stripRemovedWording(f.detail) })),
    traceNorm: obj.traceNorm ?? {},
    skinTone:
      obj.skinTone && typeof obj.skinTone === "object" && typeof (obj.skinTone as { base?: unknown }).base === "string"
        ? obj.skinTone
        : null,
    photoOverlay:
      obj.photoOverlay && typeof obj.photoOverlay === "object" && !Array.isArray(obj.photoOverlay)
        ? obj.photoOverlay
        : null,
  };
}

/** Full data with findings re-ordered confidence-first, so an
 *  unlocked old reading also reads most-confident-first. Returns
 *  the original value untouched when it has no findings array. */
export function sortDataFindings(data: unknown): unknown {
  const obj = parseData(data);
  if (!obj || !Array.isArray(obj.findings)) return data;
  const lines = obj.lines && typeof obj.lines === "object" && !Array.isArray(obj.lines)
    ? Object.fromEntries(Object.entries(obj.lines as Record<string, unknown>).map(([k, v]) => {
        if (v && typeof v === "object" && typeof (v as Record<string, unknown>).detail === "string") {
          return [k, { ...(v as Record<string, unknown>), detail: stripRemovedWording((v as Record<string, unknown>).detail as string) }];
        }
        return [k, v];
      }))
    : obj.lines;
  return {
    ...obj,
    findings: sortFindings(obj.findings as FindingLike[]).map((f) => ({ ...f, detail: stripRemovedWording(f.detail) })),
    lines,
  };
}

export interface PalmReadingRow {
  user_id: string | null;
  reading_id: string;
  claim_token_hash: string | null;
  created_at: number;
  data: unknown;
  hand_side?: string | null;
  pair_id?: string | null;
  share_data?: unknown;
  unlocked: boolean;
  unlocked_at: string | null;
  basic?: boolean;
  gift_discount?: boolean;
}

/** Shape one stored row for the client. Tiers (restructure,
 *  2026-11-05): full `data` ONLY when the row's `unlocked` column
 *  is true; `basicData` (top 5 findings in full + hand chart)
 *  when the `basic` column is true; otherwise the preview only.
 *  Both flags come from COLUMNS, never from the stored JSON. */
export function toReadingResponse(
  row: PalmReadingRow,
  pair?: { unlocked: boolean; basic: boolean; pairId: string } | null,
): {
  id: string;
  createdAt: number;
  unlocked: boolean;
  basic: boolean;
  giftDiscount: boolean;
  pairId?: string;
  preview: PalmPreview;
  data?: unknown;
  basicData?: unknown;
} {
  // One reading for both palms (Adam, 2026-12-01): the
  // paired hand's tier counts for this hand too — one
  // unlock covers both palms.
  const unlocked = row.unlocked === true || pair?.unlocked === true;
  const basic = row.basic === true || pair?.basic === true;
  const out: {
    id: string;
    createdAt: number;
    unlocked: boolean;
    basic: boolean;
    giftDiscount: boolean;
    pairId?: string;
    preview: PalmPreview;
    data?: unknown;
    basicData?: unknown;
  } = {
    id: row.reading_id,
    createdAt: row.created_at,
    unlocked,
    basic,
    giftDiscount: row.gift_discount === true,
    ...(pair ? { pairId: pair.pairId } : {}),
    preview: row.data ? derivePreview(row.data) : {
      handType: null,
      element: null,
      handSide: handSideOfRow(row),
      summary: null,
      topFindings: null,
      findingCount: 0,
      lockedTitles: [],
      traceNorm: null,
      skinTone: null,
      photoOverlay: null,
    },
  };
  if (row.data && unlocked) out.data = sortDataFindings(row.data);
  else if (row.data && basic) out.basicData = deriveBasicData(row.data);
  return out;
}

/** The hand side a stored row belongs to. New local-scan rows
 *  carry only this minimal pairing fact server-side; legacy rows
 *  fall back to their stored payload. */
export function handSideOfRow(row: PalmReadingRow): "left" | "right" | null {
  const direct = String(row.hand_side || "").toLowerCase();
  if (direct === "left" || direct === "right") return direct;
  const s = String(derivePreview(row.data).handSide || "").toLowerCase();
  return s === "left" || s === "right" ? s : null;
}
