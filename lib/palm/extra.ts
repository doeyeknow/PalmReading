/* ------------------------------------------------------------------ */
/*  Extra-photo analysis for the multi-photo scan flow.               */
/*                                                                    */
/*  Every function here is best-effort and fail-soft: anything the    */
/*  photograph cannot support returns null / unassigned, never a      */
/*  guessed value. Photographs are NEVER uploaded — these run         */
/*  on-device, and only the merged analysis JSON leaves the device.   */
/*  The front-photo analysis (analyzePalm) is untouched: its          */
/*  measurements and values are primary, and extra photos only add    */
/*  to them or confirm them.                                          */
/* ------------------------------------------------------------------ */

import {
  FINGER_NAMES,
  PATHS,
  canvasOf,
  clamp,
  detectOneRidge,
  largestComponent,
  loadImage,
  refineTrace,
  tipShapeFromProfile,
  tracePathDP,
  sampleSkinTone,
  traceCrease,
  skinMask,
} from "./analysis";
import { fingertipNoteFromRidges } from "./reading";
import type {
  FingerProfile,
  HandSide,
  PalmAnalysis,
  RidgePattern,
  ThumbSegments,
} from "./types";

/* ---------------- shared photo prep ---------------- */

interface Grid {
  full: HTMLCanvasElement;
  W0: number;
  H0: number;
  dw: number;
  dh: number;
  mask: Uint8Array;
  comp: { pixels: number[]; count: number; x0: number; y0: number; x1: number; y1: number };
}

async function prepGrid(photoDataUrl: string, cap = 900): Promise<Grid | null> {
  const img = await loadImage(photoDataUrl);
  const scale = Math.min(1, cap / Math.max(img.width, img.height));
  const W0 = Math.max(120, Math.round(img.width * scale));
  const H0 = Math.max(120, Math.round(img.height * scale));
  const full = canvasOf(W0, H0);
  const fctx = full.getContext("2d", { willReadFrequently: true })!;
  fctx.drawImage(img, 0, 0, W0, H0);
  const dw = 220, dh = Math.max(60, Math.round((220 * H0) / W0));
  const small = canvasOf(dw, dh);
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(img, 0, 0, dw, dh);
  const sdata = sctx.getImageData(0, 0, dw, dh).data;
  let mask = skinMask(sdata, dw, dh, false);
  let comp = largestComponent(mask, dw, dh);
  if (!comp || comp.count < dw * dh * 0.03) {
    const alt = skinMask(sdata, dw, dh, true);
    const altComp = largestComponent(alt, dw, dh);
    if (altComp && (!comp || altComp.count > comp.count)) { mask = alt; comp = altComp; }
  }
  if (!comp || comp.count < dw * dh * 0.03) return null;
  return { full, W0, H0, dw, dh, mask, comp };
}

function rowExtentsRaw(mask: Uint8Array, dw: number, y: number): { l: number; r: number } | null {
  let mn = Infinity, mx = -Infinity;
  for (let x = 0; x < dw; x++) if (mask[y * dw + x]) { if (x < mn) mn = x; if (x > mx) mx = x; }
  return mn === Infinity ? null : { l: mn, r: mx };
}

function percentile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * q)))];
}

/* Orientation, mirroring analyzePalm: fingers-up frame, thumb-left
 * frame. flipV corrects an upside-down photo; flipH puts the thumb
 * on the left, so normalised left-to-right finger order is always
 * index, middle, ring, little. */
interface Orient { flipV: boolean; flipH: boolean }

function orientation(g: Grid): Orient {
  const { dw, mask, comp } = g;
  const hh = comp.y1 - comp.y0;
  const strip = (ya: number, yb: number) => {
    let t = 0, n = 0;
    for (let y = ya; y <= yb; y++)
      for (let x = comp.x0; x <= comp.x1; x++) { n++; if (mask[y * dw + x]) t++; }
    return n ? t / n : 0;
  };
  const fTop = strip(comp.y0, comp.y0 + Math.round(hh * 0.15));
  const fBot = strip(comp.y1 - Math.round(hh * 0.15), comp.y1);
  const flipV = fTop > fBot + 0.03;
  const avgExt = (ya: number, yb: number) => {
    let sl = 0, sr = 0, n = 0;
    for (let y = ya; y <= yb; y += 2) {
      const e = rowExtentsRaw(mask, dw, y);
      if (e) { sl += e.l; sr += e.r; n++; }
    }
    return n ? { l: sl / n, r: sr / n } : null;
  };
  const top = avgExt(comp.y0 + Math.round(hh * 0.06), comp.y0 + Math.round(hh * 0.30));
  const band = avgExt(comp.y0 + Math.round(hh * 0.40), comp.y0 + Math.round(hh * 0.75));
  let thumbOnRight = false;
  if (top && band) {
    const cxTop = (top.l + top.r) / 2;
    thumbOnRight = band.r - cxTop > (cxTop - band.l) * 1.05;
  }
  return { flipV, flipH: thumbOnRight };
}

/* Row extents in the normalised frame for normalised row yn. */
function nExtents(g: Grid, o: Orient, yn: number): { l: number; r: number } | null {
  const y = o.flipV ? g.comp.y0 + g.comp.y1 - yn : yn;
  const e = rowExtentsRaw(g.mask, g.dw, y);
  if (!e) return null;
  if (!o.flipH) return e;
  return { l: g.dw - 1 - e.r, r: g.dw - 1 - e.l };
}

function knotsOf(widths: number[]): string {
  let bump = 0;
  for (let i = 1; i < widths.length - 1; i++) {
    if (widths[i] > widths[i - 1] * 1.18 && widths[i] > widths[i + 1] * 1.05) bump++;
  }
  return bump >= 2 ? "joints stand out" : bump === 1 ? "one joint stands out" : "smooth joints";
}

/* ---------------- back of the hand ---------------- */

export interface BackResult {
  thumbSegments: ThumbSegments | null;
  backFingerNote: string | null;
}

/* Thumb segments from the back photo: the thumb sticks out sideways
 * in the middle band, so its axis runs horizontally in the
 * normalised frame. The joint crease is the prominent dark dip
 * along that axis. Any doubt -> null, and the front photo's honest
 * passed-over note stands. */
function measureThumbSegments(g: Grid, o: Orient): ThumbSegments | null {
  const { dw, comp } = g;
  const hh = comp.y1 - comp.y0;
  const lowers: number[] = [];
  for (let yn = comp.y0 + Math.round(hh * 0.72); yn <= comp.y0 + Math.round(hh * 0.95); yn++) {
    const e = nExtents(g, o, yn);
    if (e) lowers.push(e.l);
  }
  if (lowers.length < 3) return null;
  lowers.sort((a, b) => a - b);
  const palmEdge = percentile(lowers, 0.1);
  const thumbs: number[] = [];
  for (let yn = comp.y0 + Math.round(hh * 0.40); yn <= comp.y0 + Math.round(hh * 0.70); yn++) {
    const e = nExtents(g, o, yn);
    if (e) thumbs.push(e.l);
  }
  if (thumbs.length < 3) return null;
  thumbs.sort((a, b) => a - b);
  const tipX = percentile(thumbs, 0.1);
  const len = palmEdge - tipX;
  if (len < 12) return null;
  let axisYn = -1, bestL = Infinity;
  for (let yn = comp.y0 + Math.round(hh * 0.40); yn <= comp.y0 + Math.round(hh * 0.70); yn++) {
    const e = nExtents(g, o, yn);
    if (e && e.l < bestL) { bestL = e.l; axisYn = yn; }
  }
  if (axisYn < 0) return null;
  const fdata = g.full.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, g.W0, g.H0).data;
  const grayAt = (fx: number, fy: number) => {
    const x = clamp(Math.round(fx), 0, g.W0 - 1);
    const y = clamp(Math.round(fy), 0, g.H0 - 1);
    const i = (y * g.W0 + x) * 4;
    return 0.299 * fdata[i] + 0.587 * fdata[i + 1] + 0.114 * fdata[i + 2];
  };
  const rawY = o.flipV ? comp.y0 + comp.y1 - axisYn : axisYn;
  const fy = (rawY / g.dh) * g.H0;
  const rawX = (xn: number) => (o.flipH ? g.dw - 1 - xn : xn);
  const fx = (xn: number) => (rawX(xn) / g.dw) * g.W0;
  const tipFx = fx(tipX), baseFx = fx(palmEdge);
  const prof: number[] = [];
  const step = tipFx < baseFx ? 1 : -1;
  for (let x = tipFx; step > 0 ? x <= baseFx : x >= baseFx; x += step) {
    let s = 0;
    for (let dy = -3; dy <= 3; dy++) s += grayAt(x, fy + dy);
    prof.push(s / 7);
  }
  const total = prof.length;
  if (total < 10) return null;
  let best = -1, bestVal = Infinity;
  for (let i = Math.floor(total * 0.3); i <= Math.floor(total * 0.7); i++) {
    const v = prof[i];
    const l = prof[Math.max(0, i - 4)], r = prof[Math.min(total - 1, i + 4)];
    if (v < l - 8 && v < r - 8 && v < bestVal) { bestVal = v; best = i; }
  }
  if (best < 0) return null;
  const tipSeg = best, baseSeg = total - 1 - best;
  if (tipSeg < total * 0.15 || baseSeg < total * 0.15) return null;
  const willPct = Math.round((tipSeg / (total - 1)) * 100);
  return { willPct, logicPct: 100 - willPct, source: "back-photo" };
}

/* Finger tip shapes + knots from the back photo, in normalised
 * left-to-right order (index, middle, ring, little). Returns null
 * unless exactly four finger runs separate cleanly. */
function measureDorsalFingers(g: Grid, o: Orient): Array<{ tip: string; knots: string } | null> | null {
  const { dw, mask, comp } = g;
  const hh = comp.y1 - comp.y0;
  const yA = comp.y0, yB = comp.y0 + Math.round(hh * 0.34);
  const col = new Array(dw).fill(0);
  for (let yn = yA; yn <= yB; yn++) {
    const y = o.flipV ? comp.y0 + comp.y1 - yn : yn;
    for (let x = 0; x < dw; x++) if (mask[y * dw + x]) col[o.flipH ? dw - 1 - x : x]++;
  }
  const on = col.map((c) => c >= 3);
  for (let x = 1; x < dw - 1; x++) if (!on[x] && on[x - 1] && on[x + 1]) on[x] = true;
  const runs: Array<{ x0: number; x1: number }> = [];
  let s = -1;
  for (let x = 0; x <= dw; x++) {
    const isOn = x < dw && on[x];
    if (isOn && s < 0) s = x;
    if (!isOn && s >= 0) { runs.push({ x0: s, x1: x - 1 }); s = -1; }
  }
  const solid = runs.filter((r) => col.slice(r.x0, r.x1 + 1).some((c) => c >= 8));
  if (solid.length !== 4) return null;
  return solid.map((run) => {
    const widths: number[] = [];
    for (let yn = yA; yn <= yB; yn++) {
      const y = o.flipV ? comp.y0 + comp.y1 - yn : yn;
      let w = 0;
      for (let x = 0; x < dw; x++) {
        if (!mask[y * dw + x]) continue;
        const xn = o.flipH ? dw - 1 - x : x;
        if (xn >= run.x0 && xn <= run.x1) w++;
      }
      if (w > 0) widths.push(w);
    }
    if (widths.length < 6) return null;
    return { tip: tipShapeFromProfile(widths), knots: knotsOf(widths) };
  });
}

export async function analyzeBackHand(
  photoDataUrl: string,
  frontProfiles: FingerProfile[],
): Promise<BackResult | null> {
  try {
    const g = await prepGrid(photoDataUrl);
    if (!g) return null;
    const o = orientation(g);
    const thumbSegments = measureThumbSegments(g, o);
    let backFingerNote: string | null = null;
    const dorsal = measureDorsalFingers(g, o);
    if (dorsal) {
      const resolved = dorsal
        .map((d, i) => ({ d, f: frontProfiles[i] }))
        .filter((p) => p.d && p.f);
      const agreeing = resolved.every((p) => p.d!.tip === p.f.tip && p.d!.knots === p.f.knots);
      if (resolved.length >= 3 && agreeing)
        backFingerNote = "The back of your hand confirms the same tip shapes and joints.";
    }
    return { thumbSegments, backFingerNote };
  } catch {
    return null;
  }
}

/* ---------------- finger close-ups ---------------- */

export interface CloseupResult {
  patterns: RidgePattern[];
  /** False when the close-up could not be separated into four
   *  fingertips, so no finger assignment is claimed at all. */
  assigned: boolean;
  /** Fingertip shapes read from this close-up (Adam, 2026-11-09:
   *  the third photo is the fingertip-shape source). Present
   *  only when the four runs resolved. */
  shapes?: Array<{ finger: string; tip: string; knots: string }>;
}

interface CloseupRun { x0: number; x1: number; yTip: number; yBase: number }

/* Find fingertip runs in a close-up: fingertips taper, so the tip
 * end of the frame has less skin fill than the base end. Runs must
 * be vertical strips — a sideways photo fails the extent check and
 * is reported unassigned rather than mislabelled. */
function detectCloseupRuns(g: Grid): { runs: CloseupRun[]; tipsAtTop: boolean } | null {
  const { dw, mask, comp } = g;
  const hh = comp.y1 - comp.y0;
  const strip = (ya: number, yb: number) => {
    let t = 0, n = 0;
    for (let y = ya; y <= yb; y++)
      for (let x = comp.x0; x <= comp.x1; x++) { n++; if (mask[y * dw + x]) t++; }
    return n ? t / n : 0;
  };
  const fTop = strip(comp.y0, comp.y0 + Math.round(hh * 0.15));
  const fBot = strip(comp.y1 - Math.round(hh * 0.15), comp.y1);
  const tipsAtTop = fTop <= fBot;
  const tA = tipsAtTop ? comp.y0 : comp.y1 - Math.round(hh * 0.35);
  const tB = tipsAtTop ? comp.y0 + Math.round(hh * 0.35) : comp.y1;
  const col = new Array(dw).fill(0);
  for (let y = tA; y <= tB; y++)
    for (let x = 0; x < dw; x++) if (mask[y * dw + x]) col[x]++;
  const on = col.map((c) => c >= 3);
  for (let x = 1; x < dw - 1; x++) if (!on[x] && on[x - 1] && on[x + 1]) on[x] = true;
  const raw: Array<{ x0: number; x1: number }> = [];
  let s = -1;
  for (let x = 0; x <= dw; x++) {
    const isOn = x < dw && on[x];
    if (isOn && s < 0) s = x;
    if (!isOn && s >= 0) { raw.push({ x0: s, x1: x - 1 }); s = -1; }
  }
  const runs: CloseupRun[] = [];
  for (const r of raw) {
    if (r.x1 - r.x0 + 1 < 6) continue;
    if (!col.slice(r.x0, r.x1 + 1).some((c) => c >= 10)) continue;
    let yMin = Infinity, yMax = -Infinity;
    for (let y = comp.y0; y <= comp.y1; y++) {
      for (let x = r.x0; x <= r.x1; x++) if (mask[y * dw + x]) { if (y < yMin) yMin = y; if (y > yMax) yMax = y; }
    }
    if (yMin === Infinity) continue;
    const extent = yMax - yMin + 1;
    const width = r.x1 - r.x0 + 1;
    if (extent < width * 1.5) return null; /* not a row of upright fingertips */
    runs.push({
      x0: r.x0, x1: r.x1,
      yTip: tipsAtTop ? yMin : yMax,
      yBase: tipsAtTop ? yMax : yMin,
    });
  }
  return { runs, tipsAtTop };
}

/* Left-to-right finger order in the raw close-up photo. A palm-side
 * photo mirrors a back-side photo, and a left hand mirrors a right
 * hand, so the order flips on exactly one of those two changes. */
function closeupOrder(handSide: HandSide, side: "front" | "back"): string[] {
  const straight = (side === "front") === (handSide === "right");
  return straight ? [...FINGER_NAMES] : [...FINGER_NAMES].reverse();
}

export async function analyzeFingerCloseup(
  photoDataUrl: string,
  handSide: HandSide,
  side: "front" | "back",
): Promise<CloseupResult | null> {
  try {
    /* The fingertip close-up is read at higher resolution:
       at the 900px cap each fingertip window held too few
       pixels for its ridges to resolve (Adam, 2026-12-01). */
    const g = await prepGrid(photoDataUrl, 1600);
    if (!g) return null;
    const d = detectCloseupRuns(g);
    if (!d || d.runs.length !== 4) return { patterns: [], assigned: false, shapes: [] };
    const order = closeupOrder(handSide, side);
    /* Fingertip shape from the close-up's own rows (Adam,
       2026-11-09): each run's width profile, tip rows against
       base rows through the same tipShapeOf the wide reader
       uses, so the two photos speak one taxonomy. */
    const shapes = d.runs.map((run, i) => {
      const widths: number[] = [];
      const yA = Math.min(run.yTip, run.yBase), yB = Math.max(run.yTip, run.yBase);
      for (let y = yA; y <= yB; y++) {
        let mn = Infinity, mx = -Infinity;
        for (let x = Math.max(0, run.x0 - 3); x <= Math.min(g.dw - 1, run.x1 + 3); x++)
          if (g.mask[y * g.dw + x]) { if (x < mn) mn = x; if (x > mx) mx = x; }
        if (mx >= 0) widths.push(mx - mn + 1);
      }
      const tipFirst = d.tipsAtTop ? widths : [...widths].reverse();
      return { finger: order[i], tip: tipShapeFromProfile(tipFirst), knots: knotsOf(tipFirst) };
    });
    const patterns: RidgePattern[] = d.runs.map((run, i) => {
      const widthNorm = (run.x1 - run.x0 + 1) * (g.W0 / g.dw);
      const half = 0.72 * widthNorm;
      const cx = (((run.x0 + run.x1) / 2) / g.dw) * g.W0;
      const lenRaw = Math.abs(run.yBase - run.yTip);
      const cyRaw = d.tipsAtTop ? run.yTip + 0.30 * lenRaw : run.yTip - 0.30 * lenRaw;
      const cy = (cyRaw / g.dh) * g.H0;
      const ix0 = Math.max(0, cx - half), iy0 = Math.max(0, cy - half);
      const ix1 = Math.min(g.W0, cx + half), iy1 = Math.min(g.H0, cy + half);
      const intended = 4 * half * half;
      const kept = Math.max(0, ix1 - ix0) * Math.max(0, iy1 - iy0);
      const win = {
        cx: (ix0 + ix1) / 2,
        cy: (iy0 + iy1) / 2,
        half: Math.max(10, Math.min(ix1 - ix0, iy1 - iy0) / 2),
        widthNorm,
        clippedFrac: intended > 0 ? 1 - kept / intended : 1,
      };
      const r = detectOneRidge(g.full, win);
      return {
        finger: order[i],
        pattern: r.pattern,
        confidence: r.confidence,
        resolvable: r.pattern !== null,
        note: r.pattern ? `${r.pattern} (confidence ${r.confidence}%)` : r.reason,
        source: "close-up" as const,
      };
    });
    return { patterns, assigned: true, shapes };
  } catch {
    return null;
  }
}

/* Back finger close-up: confirmation only, never a new claim.
 * Tip shapes at high resolution are compared with the front
 * profiles; agreement is noted, anything else stays silent and the
 * front reading stands. No nail-shape reading is claimed — the
 * photograph cannot support one reliably. */
export async function analyzeBackCloseup(
  photoDataUrl: string,
  handSide: HandSide,
  frontProfiles: FingerProfile[],
): Promise<string | null> {
  try {
    const g = await prepGrid(photoDataUrl);
    if (!g) return null;
    const d = detectCloseupRuns(g);
    if (!d || d.runs.length !== 4) return null;
    const order = closeupOrder(handSide, "back");
    let checked = 0, agreeing = 0;
    for (let i = 0; i < 4; i++) {
      const run = d.runs[i];
      const front = frontProfiles.find((f) => f.name === order[i]);
      if (!front) continue;
      const baseRows = d.tipsAtTop
        ? { a: run.yBase - Math.round(Math.abs(run.yBase - run.yTip) * 0.2), b: run.yBase }
        : { a: run.yBase, b: run.yBase + Math.round(Math.abs(run.yBase - run.yTip) * 0.2) };
      const widthAt = (a: number, b: number) => {
        const ws: number[] = [];
        const lo = Math.min(a, b), hi = Math.max(a, b);
        for (let y = lo; y <= hi; y++) {
          let w = 0;
          for (let x = run.x0; x <= run.x1; x++) if (g.mask[y * g.dw + x]) w++;
          if (w > 0) ws.push(w);
        }
        return ws.length ? ws.reduce((p, c) => p + c, 0) / ws.length : 0;
      };
      const baseW = widthAt(baseRows.a, baseRows.b);
      if (baseW < 3) continue;
      const prof: number[] = [];
      const yA = Math.min(run.yTip, run.yBase), yB = Math.max(run.yTip, run.yBase);
      for (let y = yA; y <= yB; y++) {
        let w = 0;
        for (let x = run.x0; x <= run.x1; x++) if (g.mask[y * g.dw + x]) w++;
        if (w > 0) prof.push(w);
      }
      const tipFirst = d.tipsAtTop ? prof : [...prof].reverse();
      checked++;
      if (tipShapeFromProfile(tipFirst) === front.tip) agreeing++;
    }
    if (checked >= 3 && agreeing === checked)
      return "The close-up of the backs of your fingers confirms the same tip shapes.";
    return null;
  } catch {
    return null;
  }
}

/* ---------------- merging ---------------- */

export function thumbSegmentBalance(s: ThumbSegments): string {
  if (s.willPct >= 55)
    return `Measured from the back of your hand, your thumb's tip segment (Will — drive) is the longer one at about ${s.willPct}%, against ${s.logicPct}% for the second segment (Logic — clear thinking) — so drive leads, and thinking follows`;
  if (s.logicPct >= 55)
    return `Measured from the back of your hand, your thumb's second segment (Logic — clear thinking) is the longer one at about ${s.logicPct}%, against ${s.willPct}% for the tip segment (Will — drive) — so clear thinking leads, and drive follows`;
  return `Measured from the back of your hand, your thumb's two segments are near equal — about ${s.willPct}% tip (Will — drive) and ${s.logicPct}% second segment (Logic — clear thinking) — so drive and clear thinking balance each other`;
}

export interface ExtraPhotos {
  /** Null = back photo not provided. */
  back: BackResult | null;
  /** Null = front finger close-up not provided. */
  fingersFront: CloseupResult | null;
  /** Null = back finger close-up not provided. */
  fingersBack: { note: string | null } | null;
}

/* Merge extra-photo results into a front-photo analysis. Existing
 * front values are never overwritten except: the thumb balance
 * (when back-photo segments replace the passed-over estimate), and
 * fingertip patterns (when a close-up resolves a finger). Findings
 * and the passed-over list are refreshed to match, so the stored
 * report never shows a stale summary. */
export function mergeExtraPhotos(base: PalmAnalysis, extra: ExtraPhotos): PalmAnalysis {
  const a: PalmAnalysis = JSON.parse(JSON.stringify(base)) as PalmAnalysis;
  a.photos = {
    front: true,
    back: extra.back !== null,
    fingersFront: extra.fingersFront !== null,
    fingersBack: extra.fingersBack !== null,
  };
  if (extra.back?.thumbSegments) {
    a.thumbSegments = extra.back.thumbSegments;
    a.thumb = { ...a.thumb, balance: thumbSegmentBalance(extra.back.thumbSegments) };
    a.passedOver = a.passedOver.filter((p) => !p.startsWith("Exact thumb segment lengths"));
  }
  if (extra.back?.backFingerNote) a.backFingerNote = extra.back.backFingerNote;
  if (extra.fingersBack?.note) a.backCloseupNote = extra.fingersBack.note;
  let replaced = 0;
  if (extra.fingersFront && extra.fingersFront.assigned) {
    for (const entry of extra.fingersFront.patterns) {
      if (!entry.resolvable || !entry.pattern) continue;
      const idx = a.ridgePatterns.findIndex((r) => r.finger === entry.finger);
      if (idx >= 0) { a.ridgePatterns[idx] = { ...entry, source: "close-up" }; replaced++; }
    }
    if (replaced > 0) {
      for (const r of a.ridgePatterns) if (!r.source) r.source = "whole-hand";
      a.ridgeSource = a.ridgePatterns.every((r) => r.source === "close-up") ? "close-up" : "mixed";
      a.fingertipNote = fingertipNoteFromRidges(a.ridgePatterns);
      for (const f of a.findings) {
        if (f.title === "Fingertip ridge patterns") f.detail = a.fingertipNote;
        if (f.title === "What was passed over") f.detail = a.fingertipNote;
      }
      a.passedOver = a.passedOver.filter(
        (p) => !a.ridgePatterns.some((r) => r.resolvable && p.startsWith(`${r.finger} fingertip ridges`)),
      );
    }
  }
  if (extra.fingersFront?.shapes?.length) {
    /* Fingertip shape is the third photo's job (Adam, 2026-11-09):
       its closer rows re-judge each tip and its knots, and the
       tip-by-tip finding is rebuilt in the wide reader's words. */
    let shapeChanged = 0;
    for (const sh of extra.fingersFront.shapes) {
      const fp = a.fingerProfiles.find((f) => f.name === sh.finger);
      if (fp && (fp.tip !== sh.tip || fp.knots !== sh.knots)) { fp.tip = sh.tip; fp.knots = sh.knots; shapeChanged++; }
    }
    if (shapeChanged) {
      const counts = new Map<string, number>();
      for (const f of a.fingerProfiles) counts.set(f.tip, (counts.get(f.tip) || 0) + 1);
      const top = [...counts.entries()].sort((x, y) => y[1] - x[1])[0];
      const tipBlend = counts.size === 1
        ? `Every fingertip you show me is ${top[0]}.`
        : `Mostly ${top[0]} tips, with a mix — I read each finger on its own, never forcing one label.`;
      for (const f of a.findings)
        if (f.title === "Fingertips, tip by tip")
          f.detail = `${a.fingerProfiles.map((fp) => `${fp.name} leans toward ${fp.worlds} — ${fp.tip} tip, ${fp.knots}`).join(". ")}. ${tipBlend}`;
    }
  }
  if (extra.fingersFront && !extra.fingersFront.assigned) {
    a.closeupNote =
      "You added a close-up of your fingertips, but its ridges couldn't be separated finger by finger, so the patterns from your palm photo stand.";
  }
  for (const f of a.findings) {
    if (f.title === "Thumb" && extra.back?.thumbSegments)
      f.detail = `Your thumb is ${a.thumb.size}. ${a.thumb.balance}.`;
    if (f.title === "Fingertips, tip by tip") {
      if (a.backFingerNote) f.detail = `${f.detail} ${a.backFingerNote}`;
      if (a.backCloseupNote) f.detail = `${f.detail} ${a.backCloseupNote}`;
    }
  }
  return a;
}

/* ---------------- palm close-up ---------------- */

const LINE_NAMES: Record<string, string> = { heart: "Heart", head: "Head", life: "Life", fate: "Fate", sun: "Sun", mercury: "Mercury", mars: "Mars", girdle: "Girdle" };

/* ---------- shared field builders (the wide reader's recipe) ---------- */

/* Percentile-stretched grayscale, exactly as analyzePalm builds
 * it: the photograph's own tones set the stretch. */
function grayFromData(data: Uint8ClampedArray, w: number, h: number): Float32Array {
  const tones: number[] = [];
  for (let p = 0; p < w * h; p += 3) { const i = p * 4; tones.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]); }
  tones.sort((a, b) => a - b);
  const pct = (q: number) => (tones.length ? tones[Math.min(tones.length - 1, Math.floor(tones.length * q))] : 128);
  const lo = pct(0.03), med = pct(0.5), hi = pct(0.97);
  const gain = clamp(235 / Math.max(24, hi - lo), 0.75, 2.2);
  const lift = 152 - med * gain;
  const gray = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const i = p * 4;
    gray[p] = clamp(Math.round((0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) * gain + lift), 0, 255);
  }
  return gray;
}

/* Exposure set on the black-and-white image, then a contrast
 * stretch (Adam, 2026-11-09) — the same preparation the wide
 * reader gives its field. */
function exposureContrast(gray: Float32Array, w: number, h: number): Float32Array {
  const sortedG = Float32Array.from(gray).sort();
  const skinRef = sortedG[Math.floor(sortedG.length * 0.65)] || 150;
  const exposure = clamp(155 / Math.max(60, skinRef), 0.8, 1.6);
  const hl = new Float32Array(gray.length);
  for (let p = 0; p < gray.length; p++) {
    const v = clamp((gray[p] * exposure - 90) * 1.25 + 90, 0, 255);
    hl[p] = v > 180 ? 180 + (v - 180) * 0.55 : v;
  }
  /* Clarity + sharpness, highlights lowered (Adam, 2026-11-30),
     mirroring the wide reader. */
  const bFine = boxBlur(hl, w, h, 2), bMid = boxBlur(hl, w, h, 7);
  const gs = new Float32Array(gray.length);
  for (let p = 0; p < gray.length; p++)
    gs[p] = clamp(hl[p] + 1.15 * (hl[p] - bFine[p]) + 0.55 * (hl[p] - bMid[p]), 0, 255);
  return gs;
}

/* Two-pass box blur (separable, edge-clamped). */
function boxBlur(src: Float32Array, w: number, h: number, R: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const bg = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = -R; x <= R; x++) sum += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = sum / (2 * R + 1);
      sum -= src[y * w + Math.min(w - 1, Math.max(0, x - R))];
      sum += src[y * w + Math.min(w - 1, Math.max(0, x + R + 1))];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let y = -R; y <= R; y++) sum += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      bg[y * w + x] = sum / (2 * R + 1);
      sum -= tmp[Math.min(h - 1, Math.max(0, y - R)) * w + x];
      sum += tmp[Math.min(h - 1, Math.max(0, y + R + 1)) * w + x];
    }
  }
  return bg;
}

/* High-pass a darkness field: the field minus a blurred copy of
 * itself, floored at zero. What survives is crease-scale detail;
 * broad shading — the part that let a WRONG window correlate
 * 0.66 in the 2026-11-09 test — is removed. Registration scores
 * on high-pass fields; tracing keeps the full field. */
function highPass(f: Float32Array, w: number, h: number, R: number): Float32Array {
  const bg = boxBlur(f, w, h, R);
  const out = new Float32Array(f.length);
  for (let p = 0; p < f.length; p++) out[p] = Math.max(0, f[p] - bg[p]);
  return out;
}

/* Darkness as a local valley: how far each pixel dips below a
 * wide local average of the skin around it, or its absolute
 * darkness, whichever is stronger. */
function localDarkField(gs: Float32Array, w: number, h: number, R: number, div: number): Float32Array {
  const bgS = boxBlur(gs, w, h, Math.max(4, Math.round(R / 2)));
  const bgM = boxBlur(gs, w, h, R);
  const bgL = boxBlur(gs, w, h, R * 2);
  const out = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const abs = clamp((175 - gs[p]) / 110, 0, 1);
    const locS = clamp((bgS[p] - gs[p]) / (div * 0.74), 0, 1);
    const locM = clamp((bgM[p] - gs[p]) / div, 0, 1);
    const locL = clamp((bgL[p] - gs[p]) / (div * 1.26), 0, 1);
    out[p] = Math.max(abs, locS, locM, locL);
  }
  return out;
}

function sampleField(f: Float32Array, w: number, h: number, x: number, y: number): number {
  const xi = Math.min(w - 1, Math.max(0, x)), yi = Math.min(h - 1, Math.max(0, y));
  const x0 = Math.floor(xi), y0 = Math.floor(yi);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = xi - x0, fy = yi - y0;
  return (f[y0 * w + x0] * (1 - fx) + f[y0 * w + x1] * fx) * (1 - fy)
    + (f[y1 * w + x0] * (1 - fx) + f[y1 * w + x1] * fx) * fy;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  if (n < 10) return -1;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  if (sxx <= 0 || syy <= 0) return -1;
  return sxy / Math.sqrt(sxx * syy);
}

/* The first photo's darkness field in chart coordinates, rebuilt
 * with analyzePalm's own front-end (same prep, same crop, same
 * measured webs, same field) so the close-up can be registered
 * against the very geometry the reading's shape came from. */
interface WideField {
  darknessAt(cx: number, cy: number): number;
  darknessHpAt(cx: number, cy: number): number;
  insideAt(cx: number, cy: number): boolean;
}

async function buildWideField(photoDataUrl: string): Promise<WideField | null> {
  const g = await prepGrid(photoDataUrl);
  if (!g) return null;
  const o = orientation(g);
  const { W0, H0, dw, dh } = g;
  let mask = g.mask;
  let comp = g.comp;
  const norm = canvasOf(W0, H0);
  const nctx = norm.getContext("2d", { willReadFrequently: true })!;
  nctx.save();
  nctx.translate(o.flipH ? W0 : 0, o.flipV ? H0 : 0);
  nctx.scale(o.flipH ? -1 : 1, o.flipV ? -1 : 1);
  nctx.drawImage(g.full, 0, 0);
  nctx.restore();
  if (o.flipH || o.flipV) {
    const m2 = new Uint8Array(dw * dh);
    for (let y = 0; y < dh; y++)
      for (let x = 0; x < dw; x++)
        if (mask[y * dw + x]) m2[(o.flipV ? dh - 1 - y : y) * dw + (o.flipH ? dw - 1 - x : x)] = 1;
    mask = m2;
    comp = {
      pixels: comp.pixels.map((p) => {
        const x = p % dw, y = Math.floor(p / dw);
        return (o.flipV ? dh - 1 - y : y) * dw + (o.flipH ? dw - 1 - x : x);
      }),
      count: comp.count,
      x0: o.flipH ? dw - 1 - comp.x1 : comp.x0,
      x1: o.flipH ? dw - 1 - comp.x0 : comp.x1,
      y0: o.flipV ? dh - 1 - comp.y1 : comp.y0,
      y1: o.flipV ? dh - 1 - comp.y0 : comp.y1,
    };
  }
  /* Straighten exactly as analyzePalm does (Adam, 2026-11-30),
     so this field's chart coordinates are the reading's. */
  let workCanvas: HTMLCanvasElement = norm;
  {
    const hhA = Math.max(1, comp.y1 - comp.y0), wwA = Math.max(1, comp.x1 - comp.x0);
    let fx = 0, fy = 0, fn = 0, px = 0, py = 0, pn = 0;
    for (const p of comp.pixels) {
      const x = p % dw, y = Math.floor(p / dw);
      if (y <= comp.y0 + hhA * 0.22) { fx += x; fy += y; fn++; }
      else if (y >= comp.y0 + hhA * 0.5 && y <= comp.y0 + hhA * 0.8 && x >= comp.x0 + wwA * 0.22) { px += x; py += y; pn++; }
    }
    let vx = 0, vy = -1;
    if (fn >= 20 && pn >= 20) { vx = fx / fn - px / pn; vy = fy / fn - py / pn; }
    if (vy > 0) { vx = -vx; vy = -vy; }
    let rot = -Math.PI / 2 - Math.atan2(vy, vx);
    while (rot > Math.PI / 2) rot -= Math.PI;
    while (rot < -Math.PI / 2) rot += Math.PI;
    if (Math.abs(rot) >= 0.03 && Math.abs(rot) <= 0.65) {
      const straight = canvasOf(W0, H0);
      const sctx2 = straight.getContext("2d", { willReadFrequently: true })!;
      sctx2.save();
      sctx2.translate(W0 / 2, H0 / 2);
      sctx2.rotate(rot);
      sctx2.drawImage(norm, -W0 / 2, -H0 / 2);
      sctx2.restore();
      workCanvas = straight;
      const m2 = new Uint8Array(dw * dh);
      const cos = Math.cos(-rot), sin = Math.sin(-rot);
      const cxm = dw / 2, cym = dh / 2;
      for (let y = 0; y < dh; y++)
        for (let x = 0; x < dw; x++) {
          const dx = x - cxm, dy = y - cym;
          const sx = Math.round(cxm + dx * cos - dy * sin), sy = Math.round(cym + dx * sin + dy * cos);
          if (sx >= 0 && sy >= 0 && sx < dw && sy < dh && mask[sy * dw + sx]) m2[y * dw + x] = 1;
        }
      mask = m2;
      const recomp = largestComponent(mask, dw, dh);
      if (recomp && recomp.count >= comp.count * 0.5) comp = recomp;
    }
  }
  const pad = 6;
  const cx0 = Math.max(0, Math.round((comp.x0 / dw) * W0) - pad);
  const cy0 = Math.max(0, Math.round((comp.y0 / dh) * H0) - pad);
  const cx1 = Math.min(W0 - 1, Math.round((comp.x1 / dw) * W0) + pad);
  const cy1 = Math.min(H0 - 1, Math.round((comp.y1 / dh) * H0) + pad);
  const cw = cx1 - cx0 + 1, ch = cy1 - cy0 + 1;
  const crop = canvasOf(cw, ch);
  const cctx = crop.getContext("2d", { willReadFrequently: true })!;
  cctx.drawImage(workCanvas, cx0, cy0, cw, ch, 0, 0, cw, ch);
  const gray = grayFromData(cctx.getImageData(0, 0, cw, ch).data, cw, ch);
  const darkF = localDarkField(exposureContrast(gray, cw, ch), cw, ch, 26, 46);
  const hpF = highPass(darkF, cw, ch, 9);
  let webRowMask = -1;
  {
    /* Finger-gap webs, mirroring analyzePalm (Adam, 2026-11-30). */
    const hhMask = Math.max(1, comp.y1 - comp.y0);
    const colFill = new Array(dw).fill(0);
    const bandTop = comp.y0, bandBot = comp.y0 + Math.round(hhMask * 0.18);
    for (let y = bandTop; y <= bandBot; y++)
      for (let x = comp.x0; x <= comp.x1; x++) if (mask[y * dw + x]) colFill[x]++;
    const bandH = Math.max(1, bandBot - bandTop + 1);
    const runs: Array<{ x0: number; x1: number }> = [];
    let rs = -1;
    for (let x = comp.x0; x <= comp.x1 + 1; x++) {
      const on = x <= comp.x1 && colFill[x] >= bandH * 0.45;
      if (on && rs < 0) rs = x;
      if (!on && rs >= 0) { if (x - rs >= 4) runs.push({ x0: rs, x1: x - 1 }); rs = -1; }
    }
    const fingers = runs.sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0)).slice(0, 4).sort((a, b) => a.x0 - b.x0);
    const gapRows: number[] = [];
    for (let i = 0; i + 1 < fingers.length; i++) {
      const gx = Math.round((fingers[i].x1 + fingers[i + 1].x0) / 2);
      let solid = 0;
      for (let y = comp.y0 + Math.round(hhMask * 0.1); y <= comp.y0 + Math.round(hhMask * 0.62); y++) {
        let skinN = 0;
        for (let dx = -2; dx <= 2; dx++) if (mask[y * dw + Math.min(dw - 1, Math.max(0, gx + dx))]) skinN++;
        if (skinN >= 3) { solid++; if (solid >= 3) { gapRows.push(y - 2); break; } }
        else solid = 0;
      }
    }
    if (gapRows.length >= 2) {
      gapRows.sort((a, b) => a - b);
      webRowMask = gapRows[Math.floor(gapRows.length / 2)];
    } else {
      let solidRun = 0;
      const width = comp.x1 - comp.x0 + 1;
      for (let y = comp.y0; y <= comp.y1; y++) {
        const frac = (y - comp.y0) / hhMask;
        if (frac < 0.22 || frac > 0.62) { solidRun = 0; continue; }
        let fill = 0;
        for (let x = comp.x0; x <= comp.x1; x++) if (mask[y * dw + x] > 0) fill++;
        if (fill > width * 0.55) { solidRun++; if (solidRun >= 3) { webRowMask = y - 2; break; } }
        else solidRun = 0;
      }
    }
  }
  const webWorkY = webRowMask >= 0 ? (webRowMask / dh) * H0 : cy0 + 0.34 * ch;
  let webFrac = clamp((webWorkY - cy0) / Math.max(1, ch), 0.18, 0.6);
  /* Palm-body x landmarks, mirroring analyzePalm. */
  let palmLeft = 0, palmRight = cw - 1;
  {
    const hhM = Math.max(1, comp.y1 - comp.y0);
    const centers: number[] = [], widths: number[] = [];
    for (let y = comp.y0 + Math.round(hhM * 0.45); y <= comp.y0 + Math.round(hhM * 0.9); y++) {
      let mn = Infinity, mx2 = -Infinity;
      for (let x = comp.x0; x <= comp.x1; x++) if (mask[y * dw + x]) { if (x < mn) mn = x; if (x > mx2) mx2 = x; }
      if (mn !== Infinity && mx2 - mn >= 20) { centers.push((mn + mx2) / 2); widths.push(mx2 - mn); }
    }
    if (centers.length >= 5) {
      centers.sort((a, b) => a - b); widths.sort((a, b) => a - b);
      const center = (centers[Math.floor(centers.length / 2)] / dw) * W0 - cx0;
      const width = (widths[Math.floor(widths.length / 2)] / dw) * W0;
      if (width >= cw * 0.3) {
        palmLeft = Math.max(0, Math.round(center - width / 2));
        palmRight = Math.min(cw - 1, Math.round(center + width / 2));
      }
    }
  }
  const chartToCropX = (cx: number): number => palmLeft + ((cx - 110) / 145) * (palmRight - palmLeft);
  /* Registration calibration, mirroring analyzePalm so this
     field's chart coordinates are the reading's. */
  {
    const sampleAt = (cx: number, cy: number, webF: number, left: number, right: number): number => {
      const x = Math.round(left + ((cx - 110) / 145) * (right - left));
      const y = Math.round((webF + ((cy - 130) / 270) * (1 - webF)) * (ch - 1));
      if (x < 1 || y < 1 || x >= cw - 1 || y >= ch - 1) return 0;
      const mx = Math.floor(((cx0 + x) / W0) * dw), my = Math.floor(((cy0 + y) / H0) * dh);
      if (mx < 0 || my < 0 || mx >= dw || my >= dh || !mask[my * dw + mx]) return 0;
      return darkF[y * cw + x];
    };
    const corridorScore = (webF: number, left: number, right: number): number => {
      let sum = 0, n = 0;
      for (const id of ["heart", "head", "life", "fate", "sun", "mercury"]) {
        const pts = PATHS[id];
        for (let i = 0; i < pts.length; i++) {
          const [x, y] = pts[i];
          const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
          let dx = next[0] - prev[0], dy = next[1] - prev[1];
          const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
          let dk = 0;
          for (let off = -12; off <= 12; off += 4) dk = Math.max(dk, sampleAt(x - dy * off, y + dx * off, webF, left, right));
          sum += dk; n++;
        }
      }
      return n ? sum / n : 0;
    };
    let bestScore = corridorScore(webFrac, palmLeft, palmRight);
    let bestWeb = webFrac, bestL = palmLeft, bestR = palmRight;
    for (let webF = 0.34; webF <= 0.5401; webF += 0.02) {
      for (const dl of [-0.12, -0.06, 0, 0.06, 0.12]) {
        for (const dr of [-0.12, -0.06, 0, 0.06, 0.12]) {
          const left = Math.max(0, palmLeft + dl * cw), right = Math.min(cw - 1, palmRight + dr * cw);
          if (right - left < cw * 0.3) continue;
          const s = corridorScore(webF, left, right);
          if (s > bestScore + 0.004) { bestScore = s; bestWeb = webF; bestL = left; bestR = right; }
        }
      }
    }
    webFrac = bestWeb; palmLeft = bestL; palmRight = bestR;
  }
  const darknessAt = (cx: number, cy: number): number => {
    const fy = (cy - 130) / 270;
    const x = Math.round(chartToCropX(cx));
    const y = Math.round((webFrac + fy * (1 - webFrac)) * (ch - 1));
    if (x < 1 || y < 1 || x >= cw - 1 || y >= ch - 1) return 0;
    return darkF[y * cw + x];
  };
  const darknessHpAt = (cx: number, cy: number): number => {
    const fy = (cy - 130) / 270;
    const x = chartToCropX(cx);
    const y = (webFrac + fy * (1 - webFrac)) * (ch - 1);
    if (x < 1 || y < 1 || x >= cw - 1 || y >= ch - 1) return 0;
    return sampleField(hpF, cw, ch, x, y);
  };
  const insideAt = (cx: number, cy: number): boolean => {
    const fy = (cy - 130) / 270;
    const x = chartToCropX(cx), y = (webFrac + fy * (1 - webFrac)) * (ch - 1);
    const skin = (px: number, py: number) => {
      const mx = Math.floor(((cx0 + px) / W0) * dw), my = Math.floor(((cy0 + py) / H0) * dh);
      return mx >= 0 && my >= 0 && mx < dw && my < dh && mask[my * dw + mx] > 0;
    };
    const r = 8;
    return skin(x, y) && skin(x - r, y) && skin(x + r, y) && skin(x, y - r) && skin(x, y + r);
  };
  return { darknessAt, darknessHpAt, insideAt };
}

/* The close-up's own field, addressed in NORMALISED full-frame
 * pixels (thumb-left, fingers-up), like the wide reader's frame. */
interface CloseField {
  darkAtN(nx: number, ny: number): number;
  insideN(nx: number, ny: number): boolean;
  rgbAtN(nx: number, ny: number): [number, number, number] | null;
  bboxN: { x0: number; y0: number; x1: number; y1: number };
  /* Raw-frame access for the registration's flip search: a palm
   * close-up's own orientation is unreliable (its thumb/finger
   * cues are mostly out of frame), so the match tries all four
   * orientations instead of trusting one guess. */
  darkRaw(x: number, y: number): number;
  darkHpRaw(x: number, y: number): number;
  insideRaw(x: number, y: number): boolean;
  rgbRaw(x: number, y: number): [number, number, number] | null;
  compRaw: { x0: number; y0: number; x1: number; y1: number };
  /** Straightening rotation for the raw frame (principal axis). */
  rotRaw: number;
  W0: number;
  H0: number;
}

async function buildCloseField(photoDataUrl: string): Promise<CloseField | null> {
  const g = await prepGrid(photoDataUrl);
  if (!g) return null;
  const o = orientation(g);
  const { W0, H0, dw, dh } = g;
  const ctx = g.full.getContext("2d", { willReadFrequently: true })!;
  const imgData = ctx.getImageData(0, 0, W0, H0);
  const gray = grayFromData(imgData.data, W0, H0);
  const R = Math.max(10, Math.min(30, Math.round(W0 / 26)));
  const darkFC = localDarkField(exposureContrast(gray, W0, H0), W0, H0, R, 46);
  const rawOf = (nx: number, ny: number): [number, number] => [
    o.flipH ? W0 - 1 - nx : nx,
    o.flipV ? H0 - 1 - ny : ny,
  ];
  const darkAtN = (nx: number, ny: number): number => {
    const [rx, ry] = rawOf(nx, ny);
    return sampleField(darkFC, W0, H0, rx, ry);
  };
  const insideN = (nx: number, ny: number): boolean => {
    const [rx, ry] = rawOf(nx, ny);
    const sx = (rx / W0) * dw, sy = (ry / H0) * dh;
    const skin = (px: number, py: number) => {
      const mx = Math.floor(px), my = Math.floor(py);
      return mx >= 0 && my >= 0 && mx < dw && my < dh && g.mask[my * dw + mx] > 0;
    };
    const r = 4;
    return skin(sx, sy) && skin(sx - r, sy) && skin(sx + r, sy) && skin(sx, sy - r) && skin(sx, sy + r);
  };
  const rgbAtN = (nx: number, ny: number): [number, number, number] | null => {
    const [rx, ry] = rawOf(nx, ny);
    const x = Math.round(rx), y = Math.round(ry);
    if (x < 0 || y < 0 || x >= W0 || y >= H0) return null;
    const i = (y * W0 + x) * 4;
    const d = imgData.data;
    return [d[i], d[i + 1], d[i + 2]];
  };
  const bx0 = (g.comp.x0 / dw) * W0, bx1 = (g.comp.x1 / dw) * W0;
  const by0 = (g.comp.y0 / dh) * H0, by1 = (g.comp.y1 / dh) * H0;
  const bboxN = {
    x0: o.flipH ? W0 - 1 - bx1 : bx0,
    x1: o.flipH ? W0 - 1 - bx0 : bx1,
    y0: o.flipV ? H0 - 1 - by1 : by0,
    y1: o.flipV ? H0 - 1 - by0 : by1,
  };
  const darkRaw = (x: number, y: number): number => sampleField(darkFC, W0, H0, x, y);
  const hpFC = highPass(darkFC, W0, H0, Math.max(6, Math.round(W0 / 60)));
  const darkHpRaw = (x: number, y: number): number => sampleField(hpFC, W0, H0, x, y);
  const insideRaw = (x: number, y: number): boolean => {
    const sx = (x / W0) * dw, sy = (y / H0) * dh;
    const skin = (px: number, py: number) => {
      const mx = Math.floor(px), my = Math.floor(py);
      return mx >= 0 && my >= 0 && mx < dw && my < dh && g.mask[my * dw + mx] > 0;
    };
    const r = 4;
    return skin(sx, sy) && skin(sx - r, sy) && skin(sx + r, sy) && skin(sx, sy - r) && skin(sx, sy + r);
  };
  const rgbRaw = (x: number, y: number): [number, number, number] | null => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= W0 || yi >= H0) return null;
    const i = (yi * W0 + xi) * 4;
    const d = imgData.data;
    return [d[i], d[i + 1], d[i + 2]];
  };
  let rotRaw = 0;
  {
    let mx = 0, my = 0;
    for (const p of g.comp.pixels) { mx += p % dw; my += Math.floor(p / dw); }
    mx /= Math.max(1, g.comp.count); my /= Math.max(1, g.comp.count);
    let sxx = 0, syy = 0, sxy = 0;
    for (const p of g.comp.pixels) {
      const dx = (p % dw) - mx, dy = Math.floor(p / dw) - my;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    let vx = Math.cos(theta), vy = Math.sin(theta);
    if (vy > 0) { vx = -vx; vy = -vy; }
    let rot = -Math.PI / 2 - Math.atan2(vy, vx);
    while (rot > Math.PI / 2) rot -= Math.PI;
    while (rot < -Math.PI / 2) rot += Math.PI;
    if (Math.abs(rot) >= 0.03 && Math.abs(rot) <= 0.65) rotRaw = rot;
  }
  return {
    darkAtN, insideN, rgbAtN, bboxN,
    darkRaw, darkHpRaw, insideRaw, rgbRaw,
    compRaw: { x0: bx0, y0: by0, x1: bx1, y1: by1 },
    rotRaw,
    W0, H0,
  };
}

/* Line details in the wide reader's own words, regenerated when
 * the close-up re-judges a line, so text and chart never disagree. */
const lineWordC = (s: string) => (s === "clear" ? "clearly" : "in a broken, patchy way");
function lineDetailC(id: string, state: string): string {
  switch (id) {
    case "heart": return state === "absent" ? "I can't make out a clear Heart line in your hand, so I'll say nothing about it rather than guess." : `You are warm and affectionate, and you show what you feel openly — I see that in your Heart line, running ${lineWordC(state)} across the upper part of your palm.`;
    case "head": return state === "absent" ? "I can't make out a clear Head line in your hand, so I'll say nothing about it rather than guess." : `You make decisions with focus and clarity — I read that in your Head line, running ${lineWordC(state)} across the middle of your palm.`;
    case "life": return state === "absent" ? "I can't make out a clear Life line in your hand. Where I can read it, it speaks to vitality and turning points." : `You have strong vitality, and your life turns at real turning points — I read that in your Life line, running ${lineWordC(state)} around the pad at the base of your thumb.`;
    case "fate": return state === "absent" ? "I can't trace a clear Fate line in your hand — that usually means a self-directed life with no single fixed track, not a gap in the reading." : `You steer your own career, and your path feels chosen rather than given — I see that in your Fate line, running ${lineWordC(state)} up the center of your palm.`;
    case "sun": return state === "absent" ? "I can't trace a clear Sun line in your hand — success for you would come through effort in your work and thinking, rather than a spotlight line." : `You are creative, and your work earns you recognition and appreciation — I look for that in your Sun line, running ${lineWordC(state)} under your ring finger.`;
    case "mercury": return state === "absent" ? "I can't trace a clear Mercury line in your hand — that's a perfectly fine, neutral sign: this theme simply isn't dominant in your hand." : `You communicate well, think quickly, and have a head for business — I read that in your Mercury line, running ${lineWordC(state)} toward your little finger.`;
    case "mars": return state === "absent" ? "I don't see a sister line running inside your Life line." : "An inner reserve — extra stamina and support when life gets hard. I see it here: a sister line running inside your Life line, the Line of Mars.";
    default: return "";
  }
}

/** Study the palm close-up (Adam, 2026-11-09 — his division of
 *  the sitting): the FIRST photo fixes the basic shape of the
 *  hand and where everything sits; the close-up is read for the
 *  LINES. The close-up is never mapped onto the chart from its
 *  own outline — that free mapping is what displaced his lines
 *  on 2026-11-08. Instead it is REGISTERED against the first
 *  photo: candidate windows of the hand are scored by matching
 *  high-pass darkness fields (crease detail only — broad
 *  shading let a wrong window correlate 0.66 in testing), in
 *  all four orientations, since a palm close-up's own
 *  orientation cues are mostly out of frame. A candidate is
 *  accepted only when it also passes a physical verification:
 *  the wide photo's traces sit on real creases, so mapped into
 *  the close-up they must land on darkness well above the
 *  window's average skin. Where no candidate verifies, the
 *  wide photo's lines stand and the note says so. */
export async function applyPalmCloseup(
  photoDataUrl: string,
  base: PalmAnalysis,
  frontDataUrl?: string,
): Promise<PalmAnalysis | null> {
  try {
    const cf = await buildCloseField(photoDataUrl);
    if (!cf) return null;
    const a: PalmAnalysis = JSON.parse(JSON.stringify(base)) as PalmAnalysis;
    a.photos = { front: true, back: !!a.photos?.back, fingersFront: !!a.photos?.fingersFront, fingersBack: !!a.photos?.fingersBack, palmClose: true };

    type Win = { Ax: number; Ay: number; Sx: number; Sy: number; rot: number };
    interface CloseView {
      fh: boolean; fv: boolean; rot: number;
      bx0: number; by0: number; bw: number; bh: number;
      darkAt(nx: number, ny: number): number;
      darkHpAt(nx: number, ny: number): number;
      inside(nx: number, ny: number): boolean;
      rgbAt(nx: number, ny: number): [number, number, number] | null;
    }
    const makeView = (fh: boolean, fv: boolean): CloseView => {
      const c = cf.compRaw;
      const bx0 = fh ? cf.W0 - 1 - c.x1 : c.x0;
      const by0 = fv ? cf.H0 - 1 - c.y1 : c.y0;
      const rawOf = (nx: number, ny: number): [number, number] => [
        fh ? cf.W0 - 1 - nx : nx,
        fv ? cf.H0 - 1 - ny : ny,
      ];
      return {
        fh, fv, rot: fh !== fv ? -cf.rotRaw : cf.rotRaw, bx0, by0, bw: c.x1 - c.x0, bh: c.y1 - c.y0,
        darkAt: (nx, ny) => { const [x, y] = rawOf(nx, ny); return cf.darkRaw(x, y); },
        darkHpAt: (nx, ny) => { const [x, y] = rawOf(nx, ny); return cf.darkHpRaw(x, y); },
        inside: (nx, ny) => { const [x, y] = rawOf(nx, ny); return cf.insideRaw(x, y); },
        rgbAt: (nx, ny) => { const [x, y] = rawOf(nx, ny); return cf.rgbRaw(x, y); },
      };
    };
    const toCloseFor = (v: CloseView, w: Win) => (cx: number, cy: number): [number, number] => {
      const px = v.bx0 + ((cx - w.Ax) / w.Sx) * v.bw;
      const py = v.by0 + ((cy - w.Ay) / w.Sy) * v.bh;
      if (!w.rot) return [px, py];
      const ccx = v.bx0 + v.bw / 2, ccy = v.by0 + v.bh / 2;
      const dx = px - ccx, dy = py - ccy;
      const cos = Math.cos(w.rot), sin = Math.sin(w.rot);
      return [ccx + dx * cos - dy * sin, ccy + dx * sin + dy * cos];
    };
    const inWinFor = (v: CloseView, w: Win) => (cx: number, cy: number): boolean => {
      const [nx, ny] = toCloseFor(v, w)(cx, cy);
      return nx >= v.bx0 + v.bw * 0.02 && nx <= v.bx0 + v.bw - v.bw * 0.02
        && ny >= v.by0 + v.bh * 0.02 && ny <= v.by0 + v.bh - v.bh * 0.02;
    };

    /* --- registration: candidates by correlation, chosen by verification --- */
    let win: Win | null = null;
    let view: CloseView | null = null;
    let wf: WideField | null = null;
    if (frontDataUrl) {
      wf = await buildWideField(frontDataUrl);
      if (wf) {
        const field = wf;
        const scorerFor = (v: CloseView) => {
          const toC = toCloseFor(v, { Ax: 0, Ay: 0, Sx: 1, Sy: 1, rot: 0 });
          void toC;
          return (w: Win): number => {
            const toCloseW = toCloseFor(v, w);
            const xs: number[] = [], ys: number[] = [];
            for (let gy = w.Ay + 6; gy <= w.Ay + w.Sy - 6; gy += 11)
              for (let gx = w.Ax + 6; gx <= w.Ax + w.Sx - 6; gx += 11) {
                if (!field.insideAt(gx, gy)) continue;
                const [nx, ny] = toCloseW(gx, gy);
                if (nx < v.bx0 + v.bw * 0.03 || nx > v.bx0 + v.bw - v.bw * 0.03
                  || ny < v.by0 + v.bh * 0.03 || ny > v.by0 + v.bh - v.bh * 0.03) continue;
                xs.push(field.darknessHpAt(gx, gy));
                ys.push(v.darkHpAt(nx, ny));
              }
            return pearson(xs, ys);
          };
        };
        /* Physical verification (Adam, 2026-11-30): the wide
         * traces can no longer anchor this check — when the wide
         * photo misplaced them they are template fallbacks, not
         * evidence. The candidate must instead put the classical
         * line corridors onto real close-up creases: darkness
         * sampled tolerantly along the corridors, well above the
         * window's average skin. */
        const verifyReg = (v: CloseView, w: Win): { ok: boolean; traceMean: number; baseMean: number; anchors: number } => {
          const toClose = toCloseFor(v, w);
          const inWin = inWinFor(v, w);
          const anchorPts: Array<[number, number]> = [];
          for (const pts of Object.values(PATHS))
            for (const [cx, cy] of pts) if (inWin(cx, cy)) anchorPts.push([cx, cy]);
          if (anchorPts.length < 8) return { ok: false, traceMean: 0, baseMean: 0, anchors: anchorPts.length };
          let sAcc = 0;
          for (const [cx, cy] of anchorPts) {
            const [px, py] = toClose(cx, cy);
            let best = 0;
            for (let oy = -5; oy <= 5; oy += 2.5)
              for (let ox = -5; ox <= 5; ox += 2.5)
                best = Math.max(best, v.darkAt(px + ox, py + oy));
            sAcc += best;
          }
          const traceMean = sAcc / anchorPts.length;
          let bAcc = 0, bN = 0;
          for (let gy = w.Ay + 8; gy <= w.Ay + w.Sy - 8; gy += 10)
            for (let gx = w.Ax + 8; gx <= w.Ax + w.Sx - 8; gx += 10) {
              if (!field.insideAt(gx, gy) || !inWin(gx, gy)) continue;
              const [px, py] = toClose(gx, gy);
              bAcc += v.darkAt(px, py);
              bN++;
            }
          const baseMean = bN ? bAcc / bN : 0;
          return { ok: traceMean >= 0.3 && traceMean >= baseMean * 1.3, traceMean, baseMean, anchors: anchorPts.length };
        };

        type Cand = { w: Win; v: CloseView; corr: number };
        const coarse: Cand[] = [];
        for (const fh of [false, true]) for (const fv of [false, true]) {
          const v = makeView(fh, fv);
          if (v.bw < 40 || v.bh < 40) continue;
          const scoreWin = scorerFor(v);
          for (const Sx of [150, 190, 230, 270]) {
            for (const k of [0.85, 1.0, 1.18]) {
              const Sy = ((Sx * v.bh) / Math.max(1, v.bw)) * k;
              if (Sy < 90 || Sy > 300) continue;
              for (let Ax = 8; Ax + Sx <= 322; Ax += 12)
                for (let Ay = 100; Ay + Sy <= 418; Ay += 12) {
                  const c = scoreWin({ Ax, Ay, Sx, Sy, rot: v.rot });
                  if (c > 0.22) coarse.push({ w: { Ax, Ay, Sx, Sy, rot: v.rot }, v, corr: c });
                }
            }
          }
        }
        coarse.sort((p, q) => q.corr - p.corr);
        const picked: Cand[] = [];
        for (const cand of coarse) {
          if (picked.length >= 6) break;
          const dup = picked.some((p) => p.v === cand.v
            && Math.abs((p.w.Ax + p.w.Sx / 2) - (cand.w.Ax + cand.w.Sx / 2)) < 30
            && Math.abs((p.w.Ay + p.w.Sy / 2) - (cand.w.Ay + cand.w.Sy / 2)) < 30
            && Math.abs(p.w.Sx / cand.w.Sx - 1) < 0.2);
          if (!dup) picked.push(cand);
        }
        const debugCands: Array<Record<string, unknown>> = [];
        for (const cand of picked) {
          const scoreWin = scorerFor(cand.v);
          let b: Win = cand.w;
          let cBest = cand.corr;
          for (let dA = -12; dA <= 12; dA += 4)
            for (let dB = -12; dB <= 12; dB += 4) {
              const w2: Win = { ...b, Ax: b.Ax + dA, Ay: b.Ay + dB };
              const c = scoreWin(w2);
              if (c > cBest) { cBest = c; b = w2; }
            }
          for (const f of [0.92, 0.96, 1.04, 1.08]) {
            const Sx2 = b.Sx * f, Sy2 = b.Sy * f;
            const w2: Win = { Ax: b.Ax + (b.Sx - Sx2) / 2, Ay: b.Ay + (b.Sy - Sy2) / 2, Sx: Sx2, Sy: Sy2, rot: b.rot };
            const c = scoreWin(w2);
            if (c > cBest) { cBest = c; b = w2; }
          }
          for (const dr of [-0.16, -0.08, 0.08, 0.16]) {
            const w2: Win = { ...b, rot: b.rot + dr };
            const c = scoreWin(w2);
            if (c > cBest) { cBest = c; b = w2; }
          }
          const ver = verifyReg(cand.v, b);
          debugCands.push({
            corr: Math.round(cBest * 1000) / 1000, win: b, fh: cand.v.fh, fv: cand.v.fv,
            traceMean: Math.round(ver.traceMean * 1000) / 1000, baseMean: Math.round(ver.baseMean * 1000) / 1000,
            anchors: ver.anchors, pass: ver.ok && cBest >= 0.3,
          });
          if (!win && cBest >= 0.3 && ver.ok) { win = b; view = cand.v; }
        }
        void debugCands;
      }
    }

    /* --- the lines, read from the close-up through the registration --- */
    const tracedFromClose: string[] = [];
    const foundNew: string[] = [];
    const closeupRegistered = !!(win && view && wf);
    if (win && view && wf) {
      const w = win;
      const v = view;
      const toClose = toCloseFor(v, w);
      const inWin = inWinFor(v, w);
      const toChart = (nx: number, ny: number): [number, number] => {
        let px = nx, py = ny;
        if (w.rot) {
          const ccx = v.bx0 + v.bw / 2, ccy = v.by0 + v.bh / 2;
          const dx = px - ccx, dy = py - ccy;
          const cos = Math.cos(-w.rot), sin = Math.sin(-w.rot);
          px = ccx + dx * cos - dy * sin;
          py = ccy + dx * sin + dy * cos;
        }
        return [
          w.Ax + ((px - v.bx0) / v.bw) * w.Sx,
          w.Ay + ((py - v.by0) / v.bh) * w.Sy,
        ];
      };
      const closeDarkChart = (cx: number, cy: number): number => {
        const [nx, ny] = toClose(cx, cy);
        return v.darkAt(nx, ny);
      };
      const rank = (s?: string) => (s === "clear" ? 2 : s === "fragmented" ? 1 : 0);
      for (const [id, pts] of Object.entries(PATHS)) {
        if (!pts.length) continue;
        const inCount = pts.filter(([x, y]) => inWin(x, y)).length;
        const cover = inCount / pts.length;
        if (cover < 0.45) continue;
        const ptsN: Array<[number, number]> = pts.map(([x, y]) => toClose(x, y));
        const refined = refineTrace(ptsN, v.darkAt, v.inside);
        /* refineTrace returns chart-normalised segments even for
           close-frame input; convert back to raw close coords
           before the displacement guard compares positions. */
        const refinedRaw = refined.map((sg) => sg.map(([x, y]) => [x * 320, y * 400] as [number, number]));
        const walked = traceCrease(ptsN, v.darkAt, v.inside);
        const dp = tracePathDP(ptsN, v.darkAt, v.inside);
        const meanRaw = (cand: Array<Array<[number, number]>>): number => {
          const flat = cand.flat();
          return flat.length ? flat.reduce((t, [x, y]) => t + v.darkAt(x, y), 0) / flat.length : 0;
        };
        const scoreRaw = (cand: Array<Array<[number, number]>>, cov: number): number => {
          const count = cand.reduce((t, sg) => t + sg.length, 0);
          const mean = meanRaw(cand);
          return count >= 6 && mean >= 0.19 ? count * Math.max(0, mean - 0.13) * (0.45 + Math.min(1, cov)) : -1;
        };
        let chosen: Array<Array<[number, number]>> = refinedRaw;
        const candList: Array<{ segs: Array<Array<[number, number]>>; score: number }> = [
          { segs: refinedRaw, score: scoreRaw(refinedRaw, inCount ? refinedRaw.reduce((t, sg) => t + sg.length, 0) / inCount : 0) },
          { segs: dp.segments as Array<Array<[number, number]>>, score: scoreRaw(dp.segments as Array<Array<[number, number]>>, dp.coverage) },
        ];
        if (walked.points.length >= 4 && walked.coverage >= 0.45) {
          const wp = walked.points;
          const sm = wp.map((p, i) => {
            const xs = [p[0]], ys = [p[1]];
            const pa = wp[i - 1], pb = wp[i + 1];
            if (pa) { xs.push(pa[0]); ys.push(pa[1]); }
            if (pb) { xs.push(pb[0]); ys.push(pb[1]); }
            return [xs.reduce((t, v) => t + v, 0) / xs.length, ys.reduce((t, v) => t + v, 0) / ys.length] as [number, number];
          });
          candList.push({ segs: [sm], score: scoreRaw([sm], walked.coverage) });
        }
        const bestCand = candList.filter((c) => c.score >= 0).sort((a, b) => b.score - a.score)[0];
        if (bestCand) chosen = bestCand.segs;
        const chosenPts = chosen.reduce((t, sg) => t + sg.length, 0);
        /* The line's strength, sampled from the close-up with the
         * wide reader's tolerant method and thresholds. */
        let hit = 0, tot = 0;
        for (let i = 0; i < pts.length; i++) {
          const [x, y] = pts[i];
          if (!inWin(x, y)) continue;
          const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
          let dx = next[0] - prev[0], dy = next[1] - prev[1];
          const len = Math.hypot(dx, dy) || 1;
          dx /= len; dy /= len;
          let dk = 0;
          for (let off = -12; off <= 12; off += 3) dk = Math.max(dk, closeDarkChart(x - dy * off, y + dx * off));
          tot++;
          if (dk >= 0.32) hit++;
        }
        const fracC = tot ? hit / tot : 0;
        let stateC = fracC >= 0.55 ? "clear" : fracC >= 0.28 ? "fragmented" : "absent";
        const coverageC = inCount ? chosenPts / inCount : 0;
        if (stateC === "absent" && coverageC >= 0.3) stateC = coverageC >= 0.55 ? "clear" : "fragmented";
        const wideState = base.lines[id]?.state;
        const widePts = (base.traceNorm[id] || []).reduce((t, sg) => t + sg.length, 0);
        const fullAuthority = cover >= 0.7;
        if (chosenPts >= 6 && (fullAuthority || chosenPts >= widePts * 0.8)) {
          const mappedRaw = chosen.map((sg) => sg.map(([nx, ny]) => {
            const [cx, cy] = toChart(nx, ny);
            return [cx / 320, cy / 400] as [number, number];
          }));
          /* Keep the close-up trace on the palm (Adam,
             2026-11-30): points outside the wide hand or above
             the webs break the segment instead of drawing off
             the hand. */
          const mapped: Array<Array<[number, number]>> = [];
          for (const sg of mappedRaw) {
            let cur: Array<[number, number]> = [];
            for (const [nx, ny] of sg) {
              const cx = nx * 320, cy = ny * 400;
              if (cx >= 40 && cx <= 258 && cy >= 132 && cy <= 398 && wf.insideAt(cx, cy)) cur.push([nx, ny]);
              else { if (cur.length >= 3) mapped.push(cur); cur = []; }
            }
            if (cur.length >= 3) mapped.push(cur);
          }
          /* Displacement guard (the 2026-11-08 lesson, enforced):
           * where the wide photo already traced this line, the
           * close-up's trace must land near it — a trace that
           * lands far away is a wander, not a refinement, and the
           * wide trace stands. Lines the wide photo missed have
           * nothing to be displaced from and pass freely. */
          let guardOk = true;
          const wideFlat = (base.traceNorm[id] || []).flat() as Array<[number, number]>;
          /* A wide trace that is just the classical template
             (the wide photo's fallback) is not evidence to guard
             against — the close-up is the line source (Adam,
             2026-11-30), so it may correct a template freely. */
          const wideIsTemplate = wideFlat.length === pts.length
            && wideFlat.every(([nx, ny], i) => Math.abs(nx * 320 - pts[i][0]) < 1.5 && Math.abs(ny * 400 - pts[i][1]) < 1.5);
          if (wideFlat.length >= 4 && !wideIsTemplate && wideState !== "absent") {
            const newFlat = mapped.flat();
            let dAcc = 0;
            for (const [nx, ny] of newFlat) {
              let bd = Infinity;
              for (const [ox, oy] of wideFlat) bd = Math.min(bd, Math.hypot((nx - ox) * 320, (ny - oy) * 400));
              dAcc += bd;
            }
            guardOk = newFlat.length > 0 && dAcc / newFlat.length <= 25;
          }
          if (guardOk) {
            a.traceNorm[id] = mapped;
            tracedFromClose.push(id);
          }
        }
        const mayState = fullAuthority || rank(stateC) > rank(wideState);
        if (id !== "girdle" && mayState && (stateC !== "absent" || chosenPts >= 6) && wideState !== stateC) {
          a.lines[id] = {
            state: stateC,
            confidence: Math.round(clamp(28 + fracC * 62, 28, 90)),
            detail: lineDetailC(id, stateC),
          };
          if (wideState === "absent" && stateC !== "absent") foundNew.push(id);
        }
      }
      /* Skin tones re-sampled from the close-up, through the
       * registration so the samples land on the same palm. */
      const skin = sampleSkinTone((cx, cy) => {
        const [nx, ny] = toClose(cx, cy);
        return v.rgbAt(nx, ny);
      });
      if (skin) a.skinTone = skin;
    }

    const nameList = (ids: string[]) => {
      const names = ids.map((id) => LINE_NAMES[id] || id);
      return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
    };
    a.palmCloseupNote = closeupRegistered
      ? "Your lines were read from the close-up of your palm — your first photo fixed the shape of your hand and where everything sits, and the close-up, matched to it point by point, drew the lines."
        + (foundNew.length ? ` It brought out your ${nameList(foundNew)} line${foundNew.length > 1 ? "s" : ""}, which the first photo couldn't show.` : "")
      : "Your palm close-up couldn't be matched to your first photo, so your lines stand as the first photo read them.";
    return a;
  } catch {
    return null;
  }
}
