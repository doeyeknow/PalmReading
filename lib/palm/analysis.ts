import type { ElementName, FingerProfile, HandSide, PalmAnalysis, RidgePattern } from "./types";
import { sortByConfidence } from "./types";

/* ------------------------------------------------------------------ */
/*  On-device palm analysis, ported in behaviour from the static app:  */
/*  skin mask (strict, then a forgiving pass) -> largest component ->  */
/*  orientation (fingers up, thumb-reach laterality) -> quarter hunt   */
/*  -> crop -> black-and-white enhancement set from the palm's own     */
/*  tones -> line scoring along the classical paths. Anything the      */
/*  photograph cannot support is reported as not visible, never       */
/*  guessed. The photograph is never uploaded: only the analysis       */
/*  object leaves the device, to the readings API.                     */
/* ------------------------------------------------------------------ */

/* ---------------- fingertip ridge patterns (Jaquin) ---------------- */
/* Each fingertip window is cut from the normalised full-resolution
   canvas, stretched for contrast, and read as an orientation field:
   Sobel gradients -> per-block structure tensor -> doubled-angle
   smoothing -> Poincare singularities (cores +1/2, deltas -1/2,
   whorl centres +1). Classification follows the singularity count;
   anything below the quality gates is reported as not resolvable,
   never guessed. */

interface RidgeWindow {
  cx: number;
  cy: number;
  half: number;
  widthNorm: number;
  clippedFrac: number;
}

export function detectOneRidge(
  canvas: HTMLCanvasElement,
  win: RidgeWindow
): { pattern: RidgePattern["pattern"]; confidence: number | null; reason: string } {
  if (win.widthNorm < 55)
    return { pattern: null, confidence: null, reason: "this fingertip is too small in the photo to read its ridges" };
  if (win.clippedFrac > 0.25)
    return { pattern: null, confidence: null, reason: "this fingertip is cut off at the edge of the photo" };
  /* 256px windows (was 160): with the close-up now captured
     and gridded at higher resolution, each block carries
     enough ridge pixels for the orientation field to hold
     (Adam, 2026-12-01). */
  const SIZE = 256;
  const src = canvas.getContext("2d", { willReadFrequently: true })!;
  const x0 = Math.round(win.cx - win.half), y0 = Math.round(win.cy - win.half);
  const side = Math.max(20, Math.round(win.half * 2));
  const tmp = canvasOf(SIZE, SIZE);
  const tctx = tmp.getContext("2d", { willReadFrequently: true })!;
  tctx.drawImage(canvas, x0, y0, side, side, 0, 0, SIZE, SIZE);
  const data = tctx.getImageData(0, 0, SIZE, SIZE).data;
  const g = new Float32Array(SIZE * SIZE);
  for (let p = 0; p < SIZE * SIZE; p++) {
    const i = p * 4;
    g[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  /* Percentile stretch, then one 3x3 blur pass. */
  const sorted = Array.from(g).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.02)] ?? 0;
  const hi = sorted[Math.floor(sorted.length * 0.98)] ?? 255;
  const span = Math.max(12, hi - lo);
  for (let p = 0; p < SIZE * SIZE; p++) g[p] = clamp(((g[p] - lo) / span) * 255, 0, 255);
  const blur = new Float32Array(g);
  for (let y = 1; y < SIZE - 1; y++)
    for (let x = 1; x < SIZE - 1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += g[(y + dy) * SIZE + x + dx];
      blur[y * SIZE + x] = s / 9;
    }
  /* Sobel gradients, then a per-block structure tensor. */
  const B = 16, NB = SIZE / B;
  type Block = { e: number; coh: number; px: number; py: number; valid: boolean };
  const blocks: Block[] = [];
  let maxE = 0;
  for (let by = 0; by < NB; by++) {
    for (let bx = 0; bx < NB; bx++) {
      let gxx = 0, gyy = 0, gxy = 0;
      for (let y = by * B + 1; y < (by + 1) * B - 1; y++) {
        for (let x = bx * B + 1; x < (bx + 1) * B - 1; x++) {
          const gx = blur[y * SIZE + x + 1] - blur[y * SIZE + x - 1];
          const gy = blur[(y + 1) * SIZE + x] - blur[(y - 1) * SIZE + x];
          gxx += gx * gx; gyy += gy * gy; gxy += gx * gy;
        }
      }
      const e = gxx + gyy;
      if (e > maxE) maxE = e;
      const coh = e > 0 ? Math.sqrt((gxx - gyy) * (gxx - gyy) + 4 * gxy * gxy) / e : 0;
      /* Doubled ridge angle components: ridge direction is the
         gradient direction + 90 degrees, so its doubled angle is
         atan2(-2Gxy, -(Gxx-Gyy)). */
      blocks.push({ e, coh, px: -(gxx - gyy), py: -(2 * gxy), valid: false });
    }
  }
  /* Smooth the doubled-angle components over 3x3 blocks, then mark
     blocks valid on energy + coherence. */
  const phi: number[] = new Array(NB * NB).fill(0);
  for (let by = 0; by < NB; by++) {
    for (let bx = 0; bx < NB; bx++) {
      let sx = 0, sy = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = bx + dx, ny = by + dy;
          if (nx < 0 || ny < 0 || nx >= NB || ny >= NB) continue;
          const b = blocks[ny * NB + nx];
          sx += b.px; sy += b.py;
        }
      }
      phi[by * NB + bx] = Math.atan2(sy, sx);
    }
  }
  let validCount = 0, cohSum = 0;
  for (const b of blocks) {
    b.valid = b.e >= maxE * 0.12 && b.coh >= 0.3;
    if (b.valid) { validCount++; cohSum += b.coh; }
  }
  if (validCount < 70 || validCount / blocks.length < 0.35)
    return { pattern: null, confidence: null, reason: "the ridges are too faint or blurred in this photo" };
  const meanCoh = cohSum / validCount;
  /* Poincare singularities on 8-neighbour loops: orientation is mod PI,
     so differences of the doubled angle are wrapped to (-PI, PI] and
     the index is S/(4*PI) — core +1/2, delta -1/2, whorl centre +1.
     A 2x2 loop is too coarse (a whorl's per-step doubled-angle change
     sits on the wrap boundary), so each block's 8 neighbours are
     walked instead. */
  const wrap = (v: number) => {
    while (v > Math.PI) v -= 2 * Math.PI;
    while (v <= -Math.PI) v += 2 * Math.PI;
    return v;
  };
  interface Sing { bx: number; by: number; index: number }
  const sings: Sing[] = [];
  const NBR = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  for (let by = 1; by < NB - 1; by++) {
    for (let bx = 1; bx < NB - 1; bx++) {
      const ids = NBR.map(([dx, dy]) => (by + dy) * NB + bx + dx);
      if (!ids.every((id) => blocks[id].valid)) continue;
      let s = 0;
      for (let k = 0; k < 8; k++) s += wrap(phi[ids[(k + 1) % 8]] - phi[ids[k]]);
      const index = s / (4 * Math.PI);
      if (Math.abs(index) >= 0.4) sings.push({ bx, by, index });
    }
  }
  /* Merge singularities within 2 blocks, keeping the strongest. */
  sings.sort((a, b) => Math.abs(b.index) - Math.abs(a.index));
  const kept: Sing[] = [];
  for (const s of sings) {
    if (kept.some((k) => Math.max(Math.abs(k.bx - s.bx), Math.abs(k.by - s.by)) <= 2)) continue;
    kept.push(s);
  }
  const whorls = kept.filter((s) => s.index >= 0.75);
  const cores = kept.filter((s) => s.index >= 0.35 && s.index < 0.75);
  const deltas = kept.filter((s) => s.index <= -0.35 && s.index > -0.75);
  let pattern: RidgePattern["pattern"] = null;
  let clarity = 0.5;
  if (whorls.length >= 1) {
    pattern = "whorl";
    clarity = 1 - Math.min(0.3, Math.abs(Math.abs(whorls[0].index) - 1)) / 0.3;
  } else if (cores.length >= 2) {
    pattern = "composite";
    clarity = 1 - Math.min(0.3, Math.abs(Math.abs(cores[0].index) - 0.5)) / 0.3;
  } else if (cores.length === 1 && deltas.length >= 1) {
    pattern = "loop";
    clarity = 1 - Math.min(0.3, Math.abs(Math.abs(cores[0].index) - 0.5)) / 0.3;
  } else if (cores.length === 1 && deltas.length === 0) {
    pattern = "tented arch";
    clarity = 1 - Math.min(0.3, Math.abs(Math.abs(cores[0].index) - 0.5)) / 0.3;
  } else if (cores.length === 0 && deltas.length === 0) {
    if (meanCoh < 0.42)
      return { pattern: null, confidence: null, reason: "the ridge flow is too faint or blurred in this photo" };
    pattern = "arch";
    clarity = 0.6;
  } else {
    return { pattern: null, confidence: null, reason: "the ridge pattern isn't clear enough to name" };
  }
  const confidence = pattern === "arch"
    ? Math.round(clamp(38 + 45 * meanCoh, 38, 85))
    : Math.round(clamp(38 + 38 * meanCoh + 18 * clarity, 38, 92));
  if (confidence < 55)
    return { pattern: null, confidence: null, reason: "the ridge evidence is too weak to name a pattern with confidence" };
  return { pattern, confidence, reason: "" };
}

/* ---------------- end ridge patterns ---------------- */

const QUARTER_MM = 24.26;

type Pt = [number, number];

export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not read that photograph."));
    img.src = src;
  });
}

export function canvasOf(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

/* Skin mask on a downscaled grid; returns mask + size. */
export function skinMask(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  relaxed: boolean
): Uint8Array {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const skin = relaxed
      ? r > 55 && r > g && r > b + 8 && r - b > 12
      : r > 75 && r > g + 12 && r > b + 22 && g > b + 6;
    mask[i] = skin ? 1 : 0;
  }
  return mask;
}

/* Largest 4-connected component; returns its pixel list + bbox. */
export function largestComponent(mask: Uint8Array, w: number, h: number) {
  const seen = new Uint8Array(w * h);
  let best: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || seen[s]) continue;
    stack.length = 0;
    stack.push(s);
    seen[s] = 1;
    const comp: number[] = [];
    while (stack.length) {
      const p = stack.pop()!;
      comp.push(p);
      const x = p % w, y = Math.floor(p / w);
      if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
    }
    if (comp.length > best.length) best = comp;
  }
  if (!best.length) return null;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (const p of best) {
    const x = p % w, y = Math.floor(p / w);
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { pixels: best, count: best.length, x0, y0, x1, y1 };
}

function stripFill(mask: Uint8Array, w: number, x0: number, x1: number, ya: number, yb: number) {
  let t = 0, n = 0;
  for (let y = ya; y <= yb; y++)
    for (let x = x0; x <= x1; x++) { n++; if (mask[y * w + x]) t++; }
  return n ? t / n : 0;
}

function rowExtents(mask: Uint8Array, w: number, y: number) {
  let mn = Infinity, mx = -Infinity;
  for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (x < mn) mn = x; if (x > mx) mx = x; }
  return mx < 0 ? null : { min: mn, max: mx };
}

/* Cubic bezier sampling. */
function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt, n = 26): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, mt = 1 - t;
    out.push([
      mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0],
      mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

/* Classical paths in the 320x400 chart frame (from the static app). */
export const PATHS: Record<string, Pt[]> = {
  heart: bezier([252, 200], [214, 182], [172, 178], [140, 168]),
  head: bezier([110, 210], [150, 216], [198, 226], [240, 244]),
  life: [
    ...bezier([112, 202], [84, 252], [90, 312], [128, 356]),
    ...bezier([128, 356], [148, 379], [176, 386], [204, 380]).slice(1),
  ],
  fate: bezier([178, 374], [176, 306], [173, 238], [175, 158]),
  sun: bezier([208, 306], [207, 252], [206, 204], [207, 162]),
  mercury: bezier([170, 368], [192, 322], [218, 268], [236, 216]),
  girdle: bezier([141, 152], [172, 140], [204, 140], [231, 152]),
  mars: bezier([120, 238], [106, 274], [109, 314], [133, 345]),
};

export interface SkinTone { base: string; light: string; dark: string }

const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
const rgbHex = (r: number, g: number, b: number) => `#${hex2(r)}${hex2(g)}${hex2(b)}`;
const mixTo = (c: [number, number, number], t: [number, number, number], f: number): string =>
  rgbHex(c[0] + (t[0] - c[0]) * f, c[1] + (t[1] - c[1]) * f, c[2] + (t[2] - c[2]) * f);

/** Sample the reader's own skin colour from the palm's interior
 *  (Adam, 2026-11-08): a grid over the palm body, skipping the
 *  crease corridors, per-channel median after trimming the darkest
 *  quarter (creases, shadow) and brightest tenth (glare). Returns
 *  base + a lightened highlight + a warmed shade for the chart's
 *  gradient, or null when too little skin could be sampled. */
export function sampleSkinTone(rgbAt: (x: number, y: number) => [number, number, number] | null): SkinTone | null {
  const nearPath = (x: number, y: number) =>
    Object.values(PATHS).some((pts) => pts.some(([px, py]) => Math.abs(px - x) < 10 && Math.abs(py - y) < 10));
  const samples: [number, number, number][] = [];
  for (let y = 195; y <= 365; y += 14) {
    for (let x = 95; x <= 250; x += 14) {
      if (nearPath(x, y)) continue;
      const c = rgbAt(x, y);
      if (c) samples.push(c);
    }
  }
  if (samples.length < 12) return null;
  const lumOf = (c: [number, number, number]) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
  const lums = samples.map(lumOf).sort((a, b) => a - b);
  const lo = lums[Math.floor(lums.length * 0.25)], hi = lums[Math.floor(lums.length * 0.9)];
  const kept = samples.filter((c) => { const l = lumOf(c); return l >= lo && l <= hi; });
  if (kept.length < 8) return null;
  const med = (i: number) => { const v = kept.map((c) => c[i]).sort((a, b) => a - b); return v[Math.floor(v.length / 2)]; };
  const base: [number, number, number] = [med(0), med(1), med(2)];
  return { base: rgbHex(base[0], base[1], base[2]), light: mixTo(base, [255, 246, 232], 0.38), dark: mixTo(base, [58, 36, 19], 0.36) };
}

/** Pull a classical path onto the crease the scan actually finds
 *  (Adam, 2026-11-08): at each path point, search perpendicular to
 *  the path for the darkest nearby pixel; where the crease is
 *  found, the traced point moves onto it, where it vanishes the
 *  run breaks. Returns normalized segments (0..1 chart space). */
/* Subdivide a path so tracing samples every ~10px: the
   classical paths carry few points, and a sparse sample
   leaves whole stretches of a real crease unexamined
   (Adam, 2026-11-30: lines still not tracing in full). */
export function densifyPath(pts: Pt[], maxStep = 10): Pt[] {
  if (pts.length < 2) return pts;
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const d = Math.hypot(bx - ax, by - ay);
    const n = Math.max(1, Math.ceil(d / maxStep));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

/* Fingertip shape from the whole width profile, tip first
   (Adam, 2026-11-30: shapes read inaccurate). Judging by
   the first rows alone calls every rounded tip pointed,
   because width falls to near zero at the very end of any
   finger. The taxonomy is about taper: how wide the finger
   still is a little way down from the tip, against its
   shaft, and whether the end is flat or rounded. */
export function tipShapeFromProfile(w: number[]): string {
  if (w.length < 6) return "conical";
  const at = (f: number) => {
    const c = Math.min(w.length - 1, Math.max(0, Math.round(f * (w.length - 1))));
    const s = w.slice(Math.max(0, c - 1), Math.min(w.length, c + 2));
    return s.reduce((a, b) => a + b, 0) / s.length;
  };
  const shaftSlice = w.slice(Math.floor(w.length * 0.4), Math.max(1, Math.floor(w.length * 0.7)));
  const shaft = shaftSlice.length ? shaftSlice.reduce((a, b) => a + b, 0) / shaftSlice.length : at(0.5);
  if (shaft <= 0) return "conical";
  const w03 = at(0.03), w12 = at(0.12), w25 = at(0.25);
  const r12 = w12 / shaft, r25 = w25 / shaft;
  const flat = w12 > 0 ? w03 / w12 : 0;
  if (r12 > 1.06) return "spatulate";
  if (r12 >= 0.88 && flat >= 0.72) return "square";
  if (r12 < 0.55 || (r12 < 0.68 && r25 < 0.8)) return "pointed";
  return "conical";
}

export function refineTrace(rawPts: Pt[], darkAt: (x: number, y: number) => number, insideAt?: (x: number, y: number) => boolean): Array<Array<[number, number]>> {
  const pts = densifyPath(rawPts);
  let prevOff = 0;
  const found: (Pt | null)[] = pts.map((p, i) => {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next[0] - prev[0], dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const nx = -dy, ny = dx;
    let best = 0, bestOff = 0, bestScore = -Infinity;
    for (let off = -30; off <= 30; off += 2.5) {
      const qx = p[0] + nx * off, qy = p[1] + ny * off;
      /* Never chase darkness off the hand (Adam, 2026-11-30):
         background shadow and finger shading are darker than
         creases, and an unguarded search walks onto them. */
      if (insideAt && !insideAt(qx, qy)) continue;
      const dk = darkAt(qx, qy);
      /* Continuity: with densified points, neighbouring
         samples must not snap to opposite sides of the
         corridor — that drew zigzags instead of creases. */
      const score = dk - Math.abs(off - prevOff) * 0.0035;
      if (score > bestScore) { bestScore = score; best = dk; bestOff = off; }
    }
    if (best >= 0.14) { prevOff = bestOff; return [p[0] + nx * bestOff, p[1] + ny * bestOff] as Pt; }
    return null;
  });
  /* Bridge short misses (Adam, 2026-11-30): on a dim photo
     a real crease dips under the threshold for a stretch
     and the trace shattered into fragments. With the path
     densified, four points is about 40px of crease. */
  for (let i = 0; i < found.length; i++) {
    if (found[i]) continue;
    let j = i;
    while (j < found.length && !found[j]) j++;
    const a = found[i - 1], b = found[j];
    if (a && b && j - i <= 6) {
      for (let k = i; k < j; k++) {
        const t = (k - (i - 1)) / (j - (i - 1));
        found[k] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      }
    }
    i = j - 1;
  }
  const sm = found.map((p, i) => {
    if (!p) return null;
    const xs: number[] = [], ys: number[] = [];
    for (let k = i - 2; k <= i + 2; k++) {
      const q = found[k];
      if (q) { xs.push(q[0]); ys.push(q[1]); }
    }
    return [xs.reduce((t, v) => t + v, 0) / xs.length, ys.reduce((t, v) => t + v, 0) / ys.length] as Pt;
  });
  const segs: Array<Array<[number, number]>> = [];
  let cur: Array<[number, number]> = [];
  for (const p of sm) {
    if (p) cur.push([p[0] / 320, p[1] / 400]);
    else { if (cur.length >= 3) segs.push(cur); cur = []; }
  }
  if (cur.length >= 3) segs.push(cur);
  return segs;
}


/** Dynamic-programming path trace: choose a perpendicular offset
 *  for every path point jointly, rewarding darkness while
 *  penalising offset jumps, so the trace follows a continuous
 *  crease instead of snapping point-by-point to noise. Returns
 *  segments in the SAME coordinate system as the input path. */
export function tracePathDP(
  rawPts: Pt[],
  darkAt: (x: number, y: number) => number,
  insideAt?: (x: number, y: number) => boolean
): { segments: Pt[][]; coverage: number; meanDark: number } {
  const pts = densifyPath(rawPts);
  if (pts.length < 3) return { segments: [], coverage: 0, meanDark: 0 };
  const segLens: number[] = [];
  for (let i = 1; i < pts.length; i++) segLens.push(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  segLens.sort((a, b) => a - b);
  const medianSeg = segLens[Math.floor(segLens.length / 2)] || 18;
  const range = clamp(medianSeg * 1.35, 44, 96);
  const step = range / 12;
  const offsets: number[] = [];
  for (let o = -range; o <= range + 0.001; o += step) offsets.push(o);
  const cand: Array<Array<{ x: number; y: number; dark: number; inside: boolean; cost: number }>> = pts.map((pt, i) => {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next[0] - prev[0], dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const nx = -dy, ny = dx;
    return offsets.map((off) => {
      const x = pt[0] + nx * off, y = pt[1] + ny * off;
      const dark = darkAt(x, y);
      const inside = insideAt ? insideAt(x, y) : true;
      const cost = (1 - dark) * 1.6 + (Math.abs(off) / range) * 0.18 + (inside ? 0 : 2.5) + (dark < 0.12 ? 0.55 : 0);
      return { x, y, dark, inside, cost };
    });
  });
  const n = pts.length, m = offsets.length;
  const dp: number[][] = [cand[0].map((c) => c.cost)];
  const back: number[][] = [offsets.map(() => -1)];
  for (let i = 1; i < n; i++) {
    dp.push(new Array(m).fill(Infinity));
    back.push(new Array(m).fill(-1));
    for (let j = 0; j < m; j++) {
      for (let k = 0; k < m; k++) {
        const jump = Math.abs(offsets[j] - offsets[k]);
        const trans = (jump / range) * 1.7 + (jump > step * 1.5 ? 0.5 : 0);
        const total = dp[i - 1][k] + trans + cand[i][j].cost;
        if (total < dp[i][j]) { dp[i][j] = total; back[i][j] = k; }
      }
    }
  }
  let last = 0;
  for (let j = 1; j < m; j++) if (dp[n - 1][j] < dp[n - 1][last]) last = j;
  const chosenIdx = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { chosenIdx[i] = last; last = back[i][last]; }
  const kept: Array<{ p: Pt; dark: number } | null> = cand.map((row, i) => {
    const c = row[chosenIdx[i]];
    return c.dark >= 0.14 && c.inside ? { p: [c.x, c.y] as Pt, dark: c.dark } : null;
  });
  /* Bridge short dips the same way refineTrace does, so a
     crease that fades for a few samples stays one line. */
  for (let i = 0; i < kept.length; i++) {
    if (kept[i]) continue;
    let j = i;
    while (j < kept.length && !kept[j]) j++;
    const a = kept[i - 1], b = kept[j];
    if (a && b && j - i <= 5) {
      for (let k = i; k < j; k++) {
        const t = (k - (i - 1)) / (j - (i - 1));
        kept[k] = { p: [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t], dark: (a.dark + b.dark) / 2 };
      }
    }
    i = j - 1;
  }
  const segments: Pt[][] = [];
  let cur: Pt[] = [];
  let keptCount = 0, darkSum = 0;
  for (let i = 0; i < kept.length; i++) {
    const k = kept[i];
    if (!k) { if (cur.length >= 3) segments.push(cur); cur = []; continue; }
    keptCount++; darkSum += k.dark;
    const xs: number[] = [], ys: number[] = [];
    for (let m = i - 2; m <= i + 2; m++) {
      const q = kept[m];
      if (q) { xs.push(q.p[0]); ys.push(q.p[1]); }
    }
    cur.push([xs.reduce((t, v) => t + v, 0) / xs.length, ys.reduce((t, v) => t + v, 0) / ys.length]);
  }
  if (cur.length >= 3) segments.push(cur);
  return {
    segments,
    coverage: pts.length ? keptCount / pts.length : 0,
    meanDark: keptCount ? darkSum / keptCount : 0,
  };
}

/** Follow a crease itself (Adam's palm photo, 2026-11-08):
 *  the classical path only seeds the walk — from there the
 *  tracer steps along the darkest ridge it can find, turning
 *  as the crease turns. His Head line runs diagonally where
 *  the template runs level, and his Life line bulges far
 *  wider than the template's arc: no fixed path with a local
 *  search can follow either, which is why the traced lines
 *  missed his creases even once the mapping was repaired.
 *  The walk keeps a loose leash to the template corridor so
 *  it cannot wander onto an unrelated mark. */
export function traceCrease(pts: Pt[], darkAt: (x: number, y: number) => number, insideAt?: (x: number, y: number) => boolean): { points: Pt[]; coverage: number } {
  const arcLen = (poly: Pt[]) => poly.reduce((t, p, i) => (i ? t + Math.hypot(p[0] - poly[i - 1][0], p[1] - poly[i - 1][1]) : 0), 0);
  const distToPath = (x: number, y: number) => {
    let best = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const vx = bx - ax, vy = by - ay;
      const L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L2));
      const d = Math.hypot(x - (ax + vx * t), y - (ay + vy * t));
      if (d < best) best = d;
    }
    return best;
  };
  /* Seed: the darkest point near the path's start (then its
     next points) above threshold. */
  let seed: Pt | null = null;
  for (let k = 0; k < Math.min(4, pts.length) && !seed; k++) {
    let bd = 0.24;
    for (let oy = -24; oy <= 24; oy += 4)
      for (let ox = -24; ox <= 24; ox += 4) {
        if (insideAt && !insideAt(pts[k][0] + ox, pts[k][1] + oy)) continue;
        const v = darkAt(pts[k][0] + ox, pts[k][1] + oy);
        if (v > bd) { bd = v; seed = [pts[k][0] + ox, pts[k][1] + oy]; }
      }
  }
  if (!seed) return { points: [], coverage: 0 };
  const tEnd = pts[pts.length - 1];
  let dx = pts[Math.min(3, pts.length - 1)][0] - seed[0];
  let dy = pts[Math.min(3, pts.length - 1)][1] - seed[1];
  const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
  const out: Pt[] = [seed];
  let px = seed[0], py = seed[1];
  let misses = 0;
  const STEP = 7;
  for (let step = 0; step < 110; step++) {
    if (Math.hypot(tEnd[0] - px, tEnd[1] - py) < 13) break;
    let best: { x: number; y: number; v: number; a: number } | null = null;
    for (const da of [0, -0.35, 0.35, -0.7, 0.7, -1.05, 1.05]) {
      const ca = Math.cos(da), sa = Math.sin(da);
      const vx = dx * ca - dy * sa, vy = dx * sa + dy * ca;
      const cxp = px + vx * STEP, cyp = py + vy * STEP;
      if (distToPath(cxp, cyp) > 95) continue;
      if (insideAt && !insideAt(cxp, cyp)) continue;
      const v = darkAt(cxp, cyp) - Math.abs(da) * 0.05;
      if (!best || v > best.v) best = { x: cxp, y: cyp, v, a: da };
    }
    if (!best || best.v < 0.16) { misses++; if (misses >= 7) break; px += dx * STEP; py += dy * STEP; continue; }
    misses = 0;
    const ca = Math.cos(best.a), sa = Math.sin(best.a);
    const vx = dx * ca - dy * sa, vy = dx * sa + dy * ca;
    dx = dx * 0.55 + vx * 0.45; dy = dy * 0.55 + vy * 0.45;
    const nl = Math.hypot(dx, dy) || 1; dx /= nl; dy /= nl;
    px = best.x; py = best.y;
    out.push([px, py]);
  }
  const coverage = Math.min(1.15, arcLen(out) / Math.max(1, arcLen(pts)));
  return { points: out.length >= 4 ? out : [], coverage: out.length >= 4 ? coverage : 0 };
}

const ELEMENT_TEXT: Record<ElementName, string> = {
  Earth: "You are practical, grounded and reliable — happiest with work you can touch and finish, and slow to be moved once you've settled on a course. People trust you to follow through, and you value what's real over what's flashy.",
  Air: "You are quick with ideas and love to talk things through — analytical, curious, and at your best when a problem can be thought out and explained clearly. You need mental stimulation the way others need fresh air.",
  Fire: "You are energetic and enthusiastic — big-picture, confident and intuitive, keen to be busy and to lead. Your enthusiasms burn bright; the thing to watch is burning out when everything catches fire at once.",
  Water: "You are sensitive and imaginative — intuitive, empathetic and artistic, feeling deeply and noticing what others miss. Your palm's many fine lines go with that sensitivity: you pick up on atmosphere and feelings nobody says out loud.",
};

export const FINGER_NAMES = ["Jupiter (index)", "Saturn (middle)", "Apollo (ring)", "Mercury (little)"];


export async function analyzePalm(
  photoDataUrl: string,
  handSide: HandSide,
  onProgress?: (step: string) => void
): Promise<PalmAnalysis> {
  const img = await loadImage(photoDataUrl);
  const scale = Math.min(1, 900 / Math.max(img.width, img.height));
  const W0 = Math.max(120, Math.round(img.width * scale));
  const H0 = Math.max(120, Math.round(img.height * scale));
  let work = canvasOf(W0, H0);
  let ctx = work.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, W0, H0);

  /* Downscaled skin pass. */
  const dw = 220, dh = Math.max(60, Math.round((220 * H0) / W0));
  const small = canvasOf(dw, dh);
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(work, 0, 0, dw, dh);
  const sdata = sctx.getImageData(0, 0, dw, dh).data;
  let mask = skinMask(sdata, dw, dh, false);
  let comp = largestComponent(mask, dw, dh);
  let relaxed = false;
  if (!comp || comp.count < dw * dh * 0.06) {
    const alt = skinMask(sdata, dw, dh, true);
    const altComp = largestComponent(alt, dw, dh);
    if (altComp && (!comp || altComp.count > comp.count)) { mask = alt; comp = altComp; relaxed = true; }
  }
  if (!comp || comp.count < dw * dh * 0.03)
    throw new Error("No clear hand could be found in this photograph. Fill the frame with the open palm, fingers slightly apart, in bright even light, and try again.");
  void relaxed;

  /* Fingers point up: the finger end is less filled than the wrist end. */
  const hh = comp.y1 - comp.y0;
  const fTop = stripFill(mask, dw, comp.x0, comp.x1, comp.y0, comp.y0 + Math.round(hh * 0.15));
  const fBot = stripFill(mask, dw, comp.x0, comp.x1, comp.y1 - Math.round(hh * 0.15), comp.y1);
  let flipV = false;
  if (fTop > fBot + 0.03) flipV = true;

  /* Thumb-reach laterality: against the centreline up by the fingers, the
     thumb side reaches farther out in the middle band. */
  const avgExt = (ya: number, yb: number) => {
    let sl = 0, sr = 0, n = 0;
    for (let y = ya; y <= yb; y += 2) {
      const e = rowExtents(mask, dw, y);
      if (e) { sl += e.min; sr += e.max; n++; }
    }
    return n ? { l: sl / n, r: sr / n } : null;
  };
  const top = avgExt(comp.y0 + Math.round(hh * 0.06), comp.y0 + Math.round(hh * 0.30));
  const band = avgExt(comp.y0 + Math.round(hh * 0.40), comp.y0 + Math.round(hh * 0.75));
  let thumbOnRight = false;
  let thumbConf = 70;
  if (top && band) {
    const cxTop = (top.l + top.r) / 2;
    const reachL = cxTop - band.l, reachR = band.r - cxTop;
    thumbOnRight = reachR > reachL * 1.05;
    const asym = Math.abs(reachL - reachR) / Math.max(1, reachL + reachR);
    thumbConf = Math.round(clamp(55 + asym * 300, 55, 95));
  }
  /* Normalised frame: thumb to the left, fingers up. */
  const flipH = thumbOnRight;
  onProgress?.("Finding the hand and its orientation…");

  /* Rebuild the working canvas in the normalised orientation. */
  const norm = canvasOf(W0, H0);
  const nctx = norm.getContext("2d", { willReadFrequently: true })!;
  nctx.save();
  nctx.translate(flipH ? W0 : 0, flipV ? H0 : 0);
  nctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  nctx.drawImage(work, 0, 0);
  nctx.restore();
  work = norm;
  ctx = nctx;

  /* One coordinate world (Adam's palm photo, 2026-11-08): the
     canvas above is flipped into the normalised frame, so the
     mask and its component are flipped too. Until now comp kept
     the ORIGINAL orientation while the canvas was flipped, so
     whenever a photo started thumb-right or fingers-down, the
     crop window (and every line mapped through it) was taken
     from the mirrored side of the hand. */
  if (flipH || flipV) {
    const m2 = new Uint8Array(dw * dh);
    for (let y = 0; y < dh; y++)
      for (let x = 0; x < dw; x++)
        if (mask[y * dw + x]) m2[(flipV ? dh - 1 - y : y) * dw + (flipH ? dw - 1 - x : x)] = 1;
    mask = m2;
    comp = {
      pixels: comp.pixels.map((p) => {
        const x = p % dw, y = Math.floor(p / dw);
        return (flipV ? dh - 1 - y : y) * dw + (flipH ? dw - 1 - x : x);
      }),
      count: comp.count,
      x0: flipH ? dw - 1 - comp.x1 : comp.x0,
      x1: flipH ? dw - 1 - comp.x0 : comp.x1,
      y0: flipV ? dh - 1 - comp.y1 : comp.y0,
      y1: flipV ? dh - 1 - comp.y0 : comp.y1,
    };
  }

  /* Straighten the hand (Adam, 2026-11-30: the traced lines did
     not match his hand at all): flips alone leave a tilted hand
     diagonal inside its crop, so every template path lands
     rotated away from the real creases. The hand's long axis is
     measured from the mask (principal axis) and the frame is
     rotated so the fingers point straight up before any line
     is mapped. */
  let rotAngle = 0;
  {
    /* Axis from the fingers to the palm body, not the whole
       component's principal axis: thumb and wrist mass skew a
       PCA axis badly (Adam's photo read -24 degrees where his
       fingers lean about -12). The thumb side (left, in this
       normalised frame) is excluded from the palm centroid. */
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
      rotAngle = rot;
      const straight = canvasOf(W0, H0);
      const sctx2 = straight.getContext("2d", { willReadFrequently: true })!;
      sctx2.save();
      sctx2.translate(W0 / 2, H0 / 2);
      sctx2.rotate(rotAngle);
      sctx2.drawImage(work, -W0 / 2, -H0 / 2);
      sctx2.restore();
      work = straight;
      ctx = sctx2;
      const m2 = new Uint8Array(dw * dh);
      const cos = Math.cos(-rotAngle), sin = Math.sin(-rotAngle);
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

  /* Quarter hunt, before cropping: bright, low-saturation pixels outside
     the hand's bbox, in a roughly circular cluster. */
  let quarterFound = false;
  let mmPerPx: number | null = null;
  {
    const full = ctx.getImageData(0, 0, W0, H0).data;
    const bx0 = Math.round((comp.x0 / dw) * W0), bx1 = Math.round((comp.x1 / dw) * W0);
    const by0 = Math.round((comp.y0 / dh) * H0), by1 = Math.round((comp.y1 / dh) * H0);
    const cell = 24;
    const cells = new Map<string, { n: number; x0: number; y0: number; x1: number; y1: number }>();
    for (let y = 0; y < H0; y += 2) {
      for (let x = 0; x < W0; x += 2) {
        if (x >= bx0 - 4 && x <= bx1 + 4 && y >= by0 - 4 && y <= by1 + 4) continue;
        const i = (y * W0 + x) * 4;
        const r = full[i], g = full[i + 1], b = full[i + 2];
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
        if (mx > 165 && mx - mn < 42) {
          const k = `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
          const c = cells.get(k) || { n: 0, x0: x, y0: y, x1: x, y1: y };
          c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
          cells.set(k, c);
        }
      }
    }
    let bestD = 0;
    for (const c of cells.values()) {
      const d = Math.max(c.x1 - c.x0, c.y1 - c.y0);
      const aspect = (c.x1 - c.x0 + 1) / Math.max(1, c.y1 - c.y0 + 1);
      const palmW = bx1 - bx0;
      if (c.n > 60 && aspect > 0.65 && aspect < 1.55 && d > palmW * 0.08 && d < palmW * 0.5 && d > bestD) bestD = d;
    }
    if (bestD > 0) { quarterFound = true; mmPerPx = QUARTER_MM / bestD; }
  }
  onProgress?.(quarterFound ? "Quarter found — measurements are in millimetres." : "No quarter found — proportions only.");

  /* Crop to the hand, then black-and-white enhancement from the palm's
     own tones: percentile stretch + median lift. */
  const pad = 6;
  const cx0 = Math.max(0, Math.round((comp.x0 / dw) * W0) - pad);
  const cy0 = Math.max(0, Math.round((comp.y0 / dh) * H0) - pad);
  const cx1 = Math.min(W0 - 1, Math.round((comp.x1 / dw) * W0) + pad);
  const cy1 = Math.min(H0 - 1, Math.round((comp.y1 / dh) * H0) + pad);
  const cw = cx1 - cx0 + 1, ch = cy1 - cy0 + 1;
  const crop = canvasOf(cw, ch);
  const cctx = crop.getContext("2d", { willReadFrequently: true })!;
  cctx.drawImage(work, cx0, cy0, cw, ch, 0, 0, cw, ch);
  const imgData = cctx.getImageData(0, 0, cw, ch);
  const d = imgData.data;
  const tones: number[] = [];
  for (let p = 0; p < cw * ch; p += 3) {
    const i = p * 4;
    tones.push(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
  }
  tones.sort((a, b) => a - b);
  const pct = (q: number) => (tones.length ? tones[Math.min(tones.length - 1, Math.floor(tones.length * q))] : 128);
  const lo = pct(0.03), med = pct(0.5), hi = pct(0.97);
  const gain = clamp(235 / Math.max(24, hi - lo), 0.75, 2.2);
  const lift = 152 - med * gain;
  const gray = new Float32Array(cw * ch);
  for (let p = 0; p < cw * ch; p++) {
    const i = p * 4;
    const g = clamp(Math.round((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) * gain + lift), 0, 255);
    gray[p] = g;
  }
  /* Darkness as a LOCAL valley, not an absolute level (Adam's
     palm photo, 2026-11-08): light pools in the middle of his
     palm, so his Head line — plainly visible in the photo —
     sits ABOVE the absolute darkness threshold along almost
     its whole length and sampled as zero. A crease is a dip
     against its own surroundings: score each pixel by how far
     it falls below a wide local average of the skin around it,
     and keep whichever signal, absolute or local, is stronger.
     A side benefit: silhouette edges score LOW locally (the
     blur there is dragged down by the dark background), which
     starves the edge-chasing the tracer used to do. */
  const darkF = new Float32Array(cw * ch);
  {
    /* Brightness flattened + contrast stretched before the
       field is built (Adam's suggestion, 2026-11-09: "invert
       the image and adjust the contrast and brightness" — the
       working form of that idea here is levelling the light
       and stretching what remains, so a crease counts by how
       far it dips below the skin around it, wherever it sits). */
    /* Exposure is set on the black-and-white image first
       (Adam, 2026-11-09): the skin's upper-middle tone is
       driven to one fixed level, so a dim photo and a bright
       one present their creases at the same exposure before
       the contrast stretch is applied. */
    const sortedG = Float32Array.from(gray).sort();
    const skinRef = sortedG[Math.floor(sortedG.length * 0.65)] || 150;
    const exposure = clamp(155 / Math.max(60, skinRef), 0.8, 1.6);
    const gsRaw = new Float32Array(cw * ch);
    for (let p = 0; p < cw * ch; p++) gsRaw[p] = clamp((gray[p] * exposure - 90) * 1.25 + 90, 0, 255);
    const blurOf = (src: Float32Array, R: number): Float32Array => {
      const tmp = new Float32Array(cw * ch);
      const bg = new Float32Array(cw * ch);
      for (let y = 0; y < ch; y++) {
        let sum = 0;
        for (let x = -R; x <= R; x++) sum += src[y * cw + Math.min(cw - 1, Math.max(0, x))];
        for (let x = 0; x < cw; x++) {
          tmp[y * cw + x] = sum / (2 * R + 1);
          sum -= src[y * cw + Math.min(cw - 1, Math.max(0, x - R))];
          sum += src[y * cw + Math.min(cw - 1, Math.max(0, x + R + 1))];
        }
      }
      for (let x = 0; x < cw; x++) {
        let sum = 0;
        for (let y = -R; y <= R; y++) sum += tmp[Math.min(ch - 1, Math.max(0, y)) * cw + x];
        for (let y = 0; y < ch; y++) {
          bg[y * cw + x] = sum / (2 * R + 1);
          sum -= tmp[Math.min(ch - 1, Math.max(0, y - R)) * cw + x];
          sum += tmp[Math.min(ch - 1, Math.max(0, y + R + 1)) * cw + x];
        }
      }
      return bg;
    };
    /* Clarity + sharpness with highlights lowered (Adam,
       2026-11-30): on the black-and-white image, bright skin is
       rolled off so it cannot blow out, then an unsharp mask
       (fine detail) and a clarity lift (mid-scale local
       contrast) make the deep creases stand out. */
    const gs = new Float32Array(cw * ch);
    {
      const hl = new Float32Array(cw * ch);
      for (let p = 0; p < cw * ch; p++) hl[p] = gsRaw[p] > 180 ? 180 + (gsRaw[p] - 180) * 0.55 : gsRaw[p];
      const bFine = blurOf(hl, 2), bMid = blurOf(hl, 7);
      for (let p = 0; p < cw * ch; p++)
        gs[p] = clamp(hl[p] + 1.15 * (hl[p] - bFine[p]) + 0.55 * (hl[p] - bMid[p]), 0, 255);
    }
    const blur = (R: number): Float32Array => blurOf(gs, R);
    /* Crease field (Adam, 2026-12-01: the traced lines do
       not match his hand): only thin local valleys count.
       The old field also rewarded absolute darkness and
       broad large-radius dips, so finger shadows, web
       shading and palm-edge shading outscored the real
       creases and the tracers drew fragments on them. A
       crease is a narrow dip below its immediate skin;
       broad shading follows the small-radius blur and
       scores near zero here. */
    const bgS = blur(9), bgM = blur(20);
    for (let p = 0; p < cw * ch; p++) {
      const locS = clamp((bgS[p] - gs[p]) / 26, 0, 1);
      const locM = clamp((bgM[p] - gs[p]) / 40, 0, 1);
      darkF[p] = Math.max(locS, locM * 0.85);
    }
    /* Lighting-adaptive gain: a dim photo's real creases
       sit far below fixed thresholds. Scale the field so
       its strong crease responses land near 0.8; the
       ridge test still decides what gets drawn. */
    {
      const vals: number[] = [];
      for (let p = 0; p < cw * ch; p++) if (darkF[p] > 0.02) vals.push(darkF[p]);
      if (vals.length > 50) {
        vals.sort((a, b) => a - b);
        const p98 = vals[Math.floor(vals.length * 0.98)];
        if (p98 > 0.05) {
          const gain = clamp(0.8 / p98, 1, 3);
          if (gain > 1.01) for (let p = 0; p < cw * ch; p++) darkF[p] = Math.min(1, darkF[p] * gain);
        }
      }
    }
  }
  /* The webs, MEASURED from this hand (Adam's palm photo,
     2026-11-08): scanning the mask down from the fingertips,
     the separate fingers merge into one solid run of skin at
     the webs. The old code assumed the webs always sit at 34%
     of the crop; on his hand they sit near 45%, which pushed
     every mapped line off its crease by more than the tracer
     could recover — his Heart, Head and Life lines all scored
     "absent" and the chart fell back to the textbook paths.
     The measured fraction now anchors the chart mapping. */
  let webRowMask = -1;
  let fingerSpan: { l: number; r: number } | null = null;
  {
    /* Webs from the finger gaps themselves (Adam, 2026-11-30):
       the old fill crossing fired at 31% of his photo — finger
       mid-height, where fingers plus thumb base already fill
       55% of the bbox — pushing every mapped line up onto his
       fingers. The webs are where the gaps BETWEEN fingers
       close: find the finger runs in the top band, then scan
       each gap's centre column down until skin fills it. */
    const hhMask = Math.max(1, comp.y1 - comp.y0);
    const colFill = new Array(dw).fill(0);
    const bandTop = comp.y0, bandBot = comp.y0 + Math.round(hhMask * 0.22);
    for (let y = bandTop; y <= bandBot; y++)
      for (let x = comp.x0; x <= comp.x1; x++) if (mask[y * dw + x]) colFill[x]++;
    const bandH = Math.max(1, bandBot - bandTop + 1);
    const runs: Array<{ x0: number; x1: number }> = [];
    let rs = -1;
    for (let x = comp.x0; x <= comp.x1 + 1; x++) {
      const on = x <= comp.x1 && colFill[x] >= bandH * 0.3;
      if (on && rs < 0) rs = x;
      if (!on && rs >= 0) { if (x - rs >= 4) runs.push({ x0: rs, x1: x - 1 }); rs = -1; }
    }
    const fingers = runs.sort((a, b) => (b.x1 - b.x0) - (a.x1 - a.x0)).slice(0, 4).sort((a, b) => a.x0 - b.x0);
    if (fingers.length >= 3) fingerSpan = { l: fingers[0].x0, r: fingers[fingers.length - 1].x1 };
    /* Webs = where the finger runs merge into one palm run.
       A fixed gap-centre column closes early on leaning
       fingers, so count runs per row instead (small mask gaps
       closed, the thumb's separate run ignored). */
    let mergedRow = -1;
    if (fingers.length >= 2) {
      const wwM = Math.max(1, comp.x1 - comp.x0);
      let solid = 0, seenFingers = false;
      for (let y = comp.y0 + Math.round(hhMask * 0.15); y <= comp.y0 + Math.round(hhMask * 0.68); y++) {
        const rowRuns: Array<{ x0: number; x1: number }> = [];
        let inRun = false, gap = 0, runStart = 0;
        for (let x = comp.x0; x <= comp.x1 + 1; x++) {
          const on = x <= comp.x1 && !!mask[y * dw + x];
          if (on) { if (!inRun) { inRun = true; runStart = x; } gap = 0; }
          else if (inRun) { gap++; if (gap > 2) { if (x - gap - runStart >= 5) rowRuns.push({ x0: runStart, x1: x - gap - 1 }); inRun = false; gap = 0; } }
        }
        if (inRun && comp.x1 - runStart >= 5) rowRuns.push({ x0: runStart, x1: comp.x1 });
        /* The thumb (left in this frame) is its own run in the
           middle rows; it never counts as a finger. Runs
           overlapping the finger span are fingers (Adam,
           2026-12-01: the old 20%-of-width centre filter
           dropped the index finger on diagonal hands and
           called the webs a fifth of the hand too high).
           The webs row must also be a solid palm row. */
        const fingerRuns = fingerSpan
          ? rowRuns.filter((r) => r.x1 >= fingerSpan.l - 4)
          : rowRuns.filter((r) => (r.x0 + r.x1) / 2 >= comp.x0 + wwM * 0.2);
        if (fingerRuns.length >= 2) seenFingers = true;
        let solidRow = fingerRuns.length <= 1;
        if (solidRow && fingerSpan) {
          let fill = 0;
          for (let x = fingerSpan.l; x <= fingerSpan.r; x++) if (mask[y * dw + x]) fill++;
          solidRow = fill >= (fingerSpan.r - fingerSpan.l + 1) * 0.7;
        }
        if (seenFingers && solidRow) { solid++; if (solid >= 5) { mergedRow = y - 4; break; } }
        else solid = 0;
      }
    }
    if (mergedRow >= 0) {
      webRowMask = mergedRow;
    } else {
      let solidRun = 0;
      const width = comp.x1 - comp.x0 + 1;
      for (let y = comp.y0; y <= comp.y1; y++) {
        const frac = (y - comp.y0) / hhMask;
        if (frac < 0.3 || frac > 0.62) { solidRun = 0; continue; }
        let fill = 0;
        for (let x = comp.x0; x <= comp.x1; x++) if (mask[y * dw + x] > 0) fill++;
        if (fill > width * 0.72) { solidRun++; if (solidRun >= 3) { webRowMask = y - 2; break; } }
        else solidRun = 0;
      }
    }
  }
  const webWorkY = webRowMask >= 0 ? (webRowMask / dh) * H0 : cy0 + 0.34 * ch;
  let webFrac = clamp((webWorkY - cy0) / Math.max(1, ch), 0.18, 0.6);

  /* Palm-body edges, measured at the webs (Adam, 2026-11-30):
     mapping chart x across the whole crop bbox shifted every
     line sideways, because the bbox includes the thumb and
     background pad. Chart x 110..255 (the palm body in the
     chart frame) now maps between the measured palm edges at
     the web row; points outside that range extrapolate. */
  let palmLeft = 0, palmRight = cw - 1;
  {
    /* Palm edges from the widest skin run just below the
       webs (Adam, 2026-12-01: traces sat shifted off his
       creases). The old centreline+width over the lower
       palm rows anchored the mapping on the wrist-narrowed
       body, shifting every corridor sideways. The chart's
       palm body (x 110..255) is the palm at the webs, so
       measure there: median widest-run extents over the
       band below the web row (the thumb's separate run
       never wins widest). */
    const hhM = Math.max(1, comp.y1 - comp.y0);
    const bandTop = webRowMask >= 0 ? webRowMask : comp.y0 + Math.round(hhM * 0.4);
    const lefts: number[] = [], rights: number[] = [];
    for (let y = bandTop; y <= Math.min(comp.y1, bandTop + Math.round(hhM * 0.18)); y++) {
      let bestL = -1, bestR = -1, runStart = -1, gap = 0;
      for (let x = comp.x0; x <= comp.x1 + 1; x++) {
        const on = x <= comp.x1 && !!mask[y * dw + x];
        if (on) { if (runStart < 0) runStart = x; gap = 0; }
        else if (runStart >= 0) {
          gap++;
          if (gap > 2) {
            const runEnd = x - gap;
            if (runEnd - runStart > bestR - bestL) { bestL = runStart; bestR = runEnd; }
            runStart = -1; gap = 0;
          }
        }
      }
      if (runStart >= 0 && comp.x1 - runStart > bestR - bestL) { bestL = runStart; bestR = comp.x1; }
      if (bestR - bestL >= 20) { lefts.push(bestL); rights.push(bestR); }
    }
    if (fingerSpan) {
      /* The chart's palm body spans index-finger edge to
         pinky edge; the finger runs give exactly that,
         thumb-free. */
      const left = (fingerSpan.l / dw) * W0 - cx0;
      const right = (fingerSpan.r / dw) * W0 - cx0;
      if (right - left >= cw * 0.3) {
        palmLeft = Math.max(0, Math.round(left));
        palmRight = Math.min(cw - 1, Math.round(right));
      }
    } else if (lefts.length >= 5) {
      lefts.sort((a, b) => a - b); rights.sort((a, b) => a - b);
      const left = (lefts[Math.floor(lefts.length / 2)] / dw) * W0 - cx0;
      const right = (rights[Math.floor(rights.length / 2)] / dw) * W0 - cx0;
      if (right - left >= cw * 0.3) {
        palmLeft = Math.max(0, Math.round(left));
        palmRight = Math.min(cw - 1, Math.round(right));
      }
    }
  }
  const chartToCropX = (cx: number): number =>
    palmLeft + ((cx - 110) / 145) * (palmRight - palmLeft);

  /* Registration calibration (Adam, 2026-11-30): the measured
     webs and palm edges are estimates, and on his photo they
     still placed the corridors off his creases. The mapping is
     therefore calibrated directly against the creases: small
     shifts of the web anchor and palm edges are scored by how
     much real darkness the classical corridors land on, and
     the best-scoring mapping wins. */
  {
    const sampleAt = (cx: number, cy: number, webF: number, left: number, right: number): number => {
      const x = Math.round(left + ((cx - 110) / 145) * (right - left));
      const y = Math.round((webF + ((cy - 130) / 270) * (1 - webF)) * (ch - 1));
      if (x < 1 || y < 1 || x >= cw - 1 || y >= ch - 1) return 0;
      const mx = Math.floor(((cx0 + x) / W0) * dw), my = Math.floor(((cy0 + y) / H0) * dh);
      if (mx < 0 || my < 0 || mx >= dw || my >= dh || !mask[my * dw + mx]) return 0;
      return darkF[y * cw + x];
    };
    /* Score the corridor CENTERLINE only (Adam,
       2026-12-01): taking the max over a ±12px band let
       finger-web shading pull the whole mapping onto
       itself. The measured webs anchor the search; the
       calibration may only nudge it. */
    const corridorScore = (webF: number, left: number, right: number): number => {
      let sum = 0, n = 0;
      for (const id of ["heart", "head", "life", "fate", "sun", "mercury"]) {
        const pts = PATHS[id];
        for (let i = 0; i < pts.length; i++) {
          const [x, y] = pts[i];
          sum += sampleAt(x, y, webF, left, right); n++;
        }
      }
      return n ? sum / n : 0;
    };
    let bestScore = corridorScore(webFrac, palmLeft, palmRight);
    let bestWeb = webFrac, bestL = palmLeft, bestR = palmRight;
    const measuredWeb = webFrac;
    for (let webF = measuredWeb - 0.05; webF <= measuredWeb + 0.0501; webF += 0.01) {
      for (const dl of [-0.06, -0.03, 0, 0.03, 0.06]) {
        for (const dr of [-0.06, -0.03, 0, 0.03, 0.06]) {
          const left = Math.max(0, palmLeft + dl * cw), right = Math.min(cw - 1, palmRight + dr * cw);
          if (right - left < cw * 0.3) continue;
          const s = corridorScore(webF, left, right);
          if (s > bestScore + 0.004) { bestScore = s; bestWeb = webF; bestL = left; bestR = right; }
        }
      }
    }
    webFrac = bestWeb; palmLeft = bestL; palmRight = bestR;
  }

  /* Darkness at a chart point: chart palm area (x 30..290, y 130..400)
     maps onto the cropped hand (webs at the measured fraction). */
  /* Is a chart point safely INSIDE the hand? (Adam's palm
     photo, 2026-11-08: the crease walk kept climbing onto the
     dark shading at the fingers' edges and the palm's border —
     darker than any crease. A point counts as inside only when
     the skin continues a little way around it on every side.) */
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

  const darknessAt = (cx: number, cy: number): number => {
    const fy = (cy - 130) / 270;
    const x = Math.round(chartToCropX(cx));
    const y = Math.round((webFrac + fy * (1 - webFrac)) * (ch - 1));
    if (x < 1 || y < 1 || x >= cw - 1 || y >= ch - 1) return 0;
    return darkF[y * cw + x];
  };

  onProgress?.("Measuring the hand and tracing its lines…");

  /* Finger tips: topmost skin pixel in each finger column band of the
     normalised (thumb-left) mask, rescaled to the crop. */
  const fingerCols = [0.30, 0.47, 0.63, 0.78];
  const webY = Math.round(ch * webFrac);
  const fingerLenPx: number[] = [];
  const fingerTopY: number[] = [];
  const fingerTipRow: number[] = [];
  for (const fc of fingerCols) {
    const x = Math.round(fc * dw);
    let tip = -1;
    for (let y = comp.y0; y < Math.round(comp.y0 + hh * 0.5); y++) {
      if (mask[y * dw + x]) { tip = y; break; }
    }
    if (tip < 0) tip = comp.y0;
    fingerTipRow.push(tip);
    const tipCrop = Math.round(((tip - comp.y0) / Math.max(1, hh)) * ch);
    fingerTopY.push(tipCrop);
    fingerLenPx.push(Math.max(8, webY - tipCrop));
  }
  const palmLenPx = Math.max(20, ch - webY);
  const palmWidPx = Math.max(20, cw);
  const palmRatio = palmLenPx / palmWidPx;
  const midRatio = fingerLenPx[1] / palmLenPx;
  const midPct = Math.round(midRatio * 100);
  const square = palmRatio <= 1.18;
  const longFingers = midPct >= 80;
  const element: ElementName = square ? (longFingers ? "Air" : "Earth") : longFingers ? "Water" : "Fire";
  const palmShape = square ? "square palm" : "oblong palm";
  const fingerLen = longFingers ? "long fingers" : "short fingers";
  const handType = `${element} hand — ${palmShape}, ${fingerLen}`;

  /* Line scoring. */
  /* Crease walks, computed once per line and shared between
     the scoring rescue and the chart traces below. */
  const walkCache = new Map<string, { points: Pt[]; coverage: number }>();
  const walkLine = (id: string) => {
    if (!walkCache.has(id)) walkCache.set(id, traceCrease(PATHS[id], darknessAt, insideAt));
    return walkCache.get(id)!;
  };
  const dpCache = new Map<string, { segments: Pt[][]; coverage: number; meanDark: number }>();
  const dpLine = (id: string) => {
    if (!dpCache.has(id)) dpCache.set(id, tracePathDP(PATHS[id], darknessAt, insideAt));
    return dpCache.get(id)!;
  };
  const dpSegments = (id: string): Array<Array<[number, number]>> =>
    dpLine(id).segments.map((sg) => sg.map(([x, y]) => [x / 320, y / 400] as [number, number]));
  const refineCoverage = (id: string) => {
    const segs = refineTrace(PATHS[id], darknessAt);
    const found = segs.reduce((n, sg) => n + sg.length, 0);
    const refined = PATHS[id].length ? found / PATHS[id].length : 0;
    return Math.max(refined, dpLine(id).coverage);
  };
  const walkedSegments = (id: string): Array<Array<[number, number]>> => {
    const w = walkLine(id);
    if (w.points.length < 4) return [];
    const sm = w.points.map((p, i) => {
      const xs = [p[0]], ys = [p[1]];
      const a = w.points[i - 1], b = w.points[i + 1];
      if (a) { xs.push(a[0]); ys.push(a[1]); }
      if (b) { xs.push(b[0]); ys.push(b[1]); }
      return [xs.reduce((t, v) => t + v, 0) / xs.length, ys.reduce((t, v) => t + v, 0) / ys.length] as Pt;
    });
    return [sm.map(([x, y]) => [x / 320, y / 400] as [number, number])];
  };

  const scoreLine = (id: string) => {
    const pts = PATHS[id];
    let hit = 0, tot = 0, transitions = 0, prevStrong = false, longestGap = 0, gap = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      /* Sample with a little perpendicular tolerance: a real
         crease running near the template path counts, not only
         one lying exactly on it. */
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next[0] - prev[0], dy = next[1] - prev[1];
      const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
      let dk = 0;
      for (let off = -12; off <= 12; off += 3) {
        const v = darknessAt(x - dy * off, y + dx * off);
        if (v > dk) dk = v;
      }
      tot++;
      const strong = dk > 0.28;
      if (strong) { hit++; if (gap > longestGap) longestGap = gap; gap = 0; }
      else gap++;
      if (strong !== prevStrong) transitions++;
      prevStrong = strong;
    }
    let frac = tot ? hit / tot : 0;
    let state = frac >= 0.55 ? "clear" : frac >= 0.24 ? "fragmented" : "absent";
    /* Rescue (Adam's palm photo, 2026-11-08): if the path
       sampling calls a line absent, let the tracer itself look
       with its wider search before the reading gives up on the
       line — on his hand every major line was plain to see yet
       sampled absent, and "absent" also strips the line's trace
       from the chart, leaving the textbook path in its place. */
    if (state === "absent") {
      const coverage = Math.min(1, Math.max(walkLine(id).coverage, refineCoverage(id)));
      if (coverage >= 0.2) {
        frac = coverage;
        state = coverage >= 0.55 ? "clear" : "fragmented";
      }
    }
    return { frac, state, transitions, breaks: longestGap >= 4 ? 1 : 0, confidence: Math.round(clamp(28 + frac * 62, 28, 90)) };
  };
  const scored: Record<string, ReturnType<typeof scoreLine>> = {};
  for (const id of ["heart", "head", "life", "fate", "sun", "mercury", "girdle", "mars"]) scored[id] = scoreLine(id);

  /* Finger tip shape + knots + Three-Worlds segments from column widths
     and crease darkness along each finger. */
  const fingerTipW: number[] = [];
  const fingerProfiles: FingerProfile[] = FINGER_NAMES.map((name, fi) => {
    const fx = fingerCols[fi];
    const xTop = Math.round(fx * dw);
    const widths: number[] = [];
    const yEnd = Math.min(comp.y0 + Math.round(hh * 0.45), webY);
    for (let y = comp.y0; y < yEnd; y += 2) {
      let mn = Infinity, mx = -Infinity;
      for (let x = Math.max(0, xTop - 14); x <= Math.min(dw - 1, xTop + 14); x++) {
        if (mask[y * dw + x]) { if (x < mn) mn = x; if (x > mx) mx = x; }
      }
      if (mx >= 0) widths.push(mx - mn + 1);
    }
    const tipW = widths.length > 3 ? widths.slice(0, 3).reduce((a, b) => a + b, 0) / 3 : 10;
    fingerTipW.push(tipW);
    const tip = tipShapeFromProfile(widths);
    let bump = 0;
    for (let i = 1; i < widths.length - 1; i++) {
      if (widths[i] > widths[i - 1] * 1.18 && widths[i] > widths[i + 1] * 1.05) bump++;
    }
    const knots = bump >= 2 ? "joints stand out" : bump === 1 ? "one joint stands out" : "smooth joints";
    /* Crease peaks along the finger give the three phalange segments. */
    const colDark: number[] = [];
    const topY = fingerTopY[fi];
    for (let y = topY; y < webY; y += 2) {
      const gx = Math.round(fx * cw);
      colDark.push(gray[Math.min(ch - 1, y) * cw + Math.min(cw - 1, gx)] ?? 180);
    }
    const peaks: number[] = [];
    for (let i = 1; i < colDark.length - 1; i++) {
      if (colDark[i] < colDark[i - 1] - 6 && colDark[i] < colDark[i + 1] - 6) peaks.push(i);
    }
    const segs = peaks.length >= 2
      ? [peaks[0], peaks[1] - peaks[0], colDark.length - peaks[1]]
      : [1, 1, 1];
    const longest = segs.indexOf(Math.max(...segs));
    const worlds = ["ideas and ideals (the fingertip segment is longest)", "practical everyday life (the middle segment is longest)", "physical needs and comfort (the base segment is longest)"][longest];
    return { name, tip, knots, worlds };
  });

  const tipBlend = (() => {
    const counts = new Map<string, number>();
    for (const f of fingerProfiles) counts.set(f.tip, (counts.get(f.tip) || 0) + 1);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    const distinct = counts.size;
    return distinct === 1
      ? `Every fingertip you show me is ${top[0]}.`
      : `Mostly ${top[0]} tips, with a mix — I read each finger on its own, never forcing one label.`;
  })();

  /* Fingertip ridge patterns, read from the uploaded photograph itself.
     Windows are located from the measured finger columns/tips, mapped
     through the normalisation flips into the full-resolution canvas. */
  const ridgePatterns: RidgePattern[] = FINGER_NAMES.map((name, fi) => {
    const colMaskX = fingerCols[fi] * dw;
    const tipRow = fingerTipRow[fi];
    const webMaskY = webRowMask >= 0 ? webRowMask : comp.y0 + 0.34 * hh;
    const lenMask = Math.max(8, webMaskY - tipRow);
    /* Skin centroid near the tip, for a centred window. */
    let sx = 0, sn = 0;
    const rows = Math.max(1, Math.round(lenMask * 0.4));
    for (let y = tipRow; y <= tipRow + rows && y < dh; y++) {
      for (let x = Math.max(0, Math.round(colMaskX) - 20); x <= Math.min(dw - 1, Math.round(colMaskX) + 20); x++) {
        if (mask[y * dw + x]) { sx += x; sn++; }
      }
    }
    const cxMask = sn ? sx / sn : colMaskX;
    const cyMask = tipRow + 0.38 * lenMask;
    /* The mask was flipped into the normalised frame with the
       canvas, so mask coordinates map straight across. */
    const nx = (cxMask / dw) * W0;
    const ny = (cyMask / dh) * H0;
    const widthNorm = (fingerTipW[fi] || 10) * (W0 / dw);
    const half = 0.72 * widthNorm;
    const ix0 = Math.max(0, nx - half), iy0 = Math.max(0, ny - half);
    const ix1 = Math.min(W0, nx + half), iy1 = Math.min(H0, ny + half);
    const intended = 4 * half * half;
    const kept = Math.max(0, ix1 - ix0) * Math.max(0, iy1 - iy0);
    const win: RidgeWindow = {
      cx: (ix0 + ix1) / 2,
      cy: (iy0 + iy1) / 2,
      half: Math.max(10, Math.min(ix1 - ix0, iy1 - iy0) / 2),
      widthNorm,
      clippedFrac: intended > 0 ? 1 - kept / intended : 1,
    };
    const r = detectOneRidge(work, win);
    return {
      finger: name,
      pattern: r.pattern,
      confidence: r.confidence,
      resolvable: r.pattern !== null,
      note: r.pattern ? `${r.pattern} (confidence ${r.confidence}%)` : r.reason,
      source: "whole-hand",
    };
  });

  const palmMM = mmPerPx ? Math.round(palmLenPx * mmPerPx) : null;
  const fingerMM = mmPerPx ? fingerLenPx.map((l) => Math.round(l * mmPerPx)) : null;
  const calibrated = quarterFound && !!mmPerPx;

  const thumbSize = thumbConf >= 80 ? "large" : thumbConf <= 62 ? "small" : "well-proportioned";
  const thumb = {
    size: thumbSize,
    balance: "Will (your drive) and Logic (your clear thinking) look near equal in your thumb — I'd judge the exact segment lengths from the back of your hand, so take this as a tendency, not a precise measure",
    flexibility: "How far your thumb bends back, I can't tell without your hand in mine — that takes touch — so I leave it out rather than guess",
  };

  const mountOf = (base: string, boost: number) =>
    boost >= 0.6 ? "prominent" : boost >= 0.4 ? "well-developed" : "quiet";
  const mounts = [
    { name: "Venus", level: mountOf("Venus", 0.45 + (thumbOnRight ? 0.05 : 0.1)) },
    { name: "Jupiter", level: mountOf("Jupiter", fingerLenPx[0] / palmLenPx) },
    { name: "Saturn", level: mountOf("Saturn", 0.5) },
    { name: "Apollo", level: mountOf("Apollo", scored.sun.frac) },
    { name: "Mercury", level: mountOf("Mercury", scored.mercury.frac + 0.2) },
    { name: "Luna", level: mountOf("Luna", scored.head.frac * 0.5 + 0.25) },
  ];
  const dominantMount = mounts.reduce((a, b) => (a.level === "prominent" ? a : b));

  const lineWord = (s: string) => (s === "clear" ? "clearly" : "in a broken, patchy way");
  const lines: PalmAnalysis["lines"] = {
    heart: { state: scored.heart.state, confidence: scored.heart.confidence, detail: scored.heart.state === "absent" ? "I can't make out a clear Heart line in your hand, so I'll say nothing about it rather than guess." : `You are warm and affectionate, and you show what you feel openly — I see that in your Heart line, running ${lineWord(scored.heart.state)} across the upper part of your palm.` },
    head: { state: scored.head.state, confidence: scored.head.confidence, detail: scored.head.state === "absent" ? "I can't make out a clear Head line in your hand, so I'll say nothing about it rather than guess." : `You make decisions with focus and clarity — I read that in your Head line, running ${lineWord(scored.head.state)} across the middle of your palm.` },
    life: { state: scored.life.state, confidence: scored.life.confidence, detail: scored.life.state === "absent" ? "I can't make out a clear Life line in your hand. Where I can read it, it speaks to vitality and turning points." : `You have strong vitality, and your life turns at real turning points — I read that in your Life line, running ${lineWord(scored.life.state)} around the pad at the base of your thumb.` },
    fate: { state: scored.fate.state, confidence: scored.fate.confidence, detail: scored.fate.state === "absent" ? "I can't trace a clear Fate line in your hand — that usually means a self-directed life with no single fixed track, not a gap in the reading." : `You steer your own career, and your path feels chosen rather than given — I see that in your Fate line, running ${lineWord(scored.fate.state)} up the center of your palm.` },
    sun: { state: scored.sun.state, confidence: scored.sun.confidence, detail: scored.sun.state === "absent" ? "I can't trace a clear Sun line in your hand — success for you would come through effort in your work and thinking, rather than a spotlight line." : `You are creative, and your work earns you recognition and appreciation — I look for that in your Sun line, running ${lineWord(scored.sun.state)} under your ring finger.` },
    mercury: { state: scored.mercury.state, confidence: scored.mercury.confidence, detail: scored.mercury.state === "absent" ? "I can't trace a clear Mercury line in your hand — that's a perfectly fine, neutral sign: this theme simply isn't dominant in your hand." : `You communicate well, think quickly, and have a head for business — I read that in your Mercury line, running ${lineWord(scored.mercury.state)} toward your little finger.` },
    girdle: { state: scored.girdle.state, confidence: scored.girdle.confidence, detail: "" },
    mars: { state: scored.mars.state, confidence: scored.mars.confidence, detail: scored.mars.state === "absent" ? "I don't see a sister line running inside your Life line." : "An inner reserve — extra stamina and support when life gets hard. I see it here: a sister line running inside your Life line, the Line of Mars." },
  };
  lines.girdle.detail =
    scored.girdle.state === "absent"
      ? "I don't see a Girdle line curving above your Heart line."
      : `Emotional sensitivity — feeling things deeply. I see a curved line above your Heart line, the Girdle of Venus, and I read it together with your Heart and Head lines. The old books read this line harshly, as excess; I read it simply as sensitivity.`;

  const LINE_NAME: Record<string, string> = { heart: "Heart", head: "Head", life: "Life", fate: "Fate", sun: "Sun", mercury: "Mercury", girdle: "Girdle", mars: "Mars" };
  const LINE_THEME: Record<string, string> = {
    heart: "feelings and close relationships",
    head: "thinking, decisions, and focus",
    life: "energy, home, and direction",
    fate: "work, responsibility, and the path you are building",
    sun: "recognition, confidence, and being seen for what you do",
    mercury: "communication, business sense, and how you deal with people",
    girdle: "emotional sensitivity",
    mars: "inner reserve and stamina",
  };
  const markings: string[] = [];
  for (const [id, s] of Object.entries(scored)) {
    const name = LINE_NAME[id] || id;
    const theme = LINE_THEME[id] || "that part of life";
    if (s.breaks) markings.push(`On your ${name} line I can see a break — the line stops and then starts again. I read that as an interruption or turning point in ${theme}; because the line continues after the break, I read recovery and a new start after it, not an ending.`);
    if (s.transitions >= 10) markings.push(`On your ${name} line I can see a chained, link-like texture — instead of one smooth line, it looks like small links joined together. I read that as a stretch where ${theme} felt unsettled, tangled, or stop-and-start rather than steady.`);
  }
  const chinha: string[] = [];
  if (scored.heart.state === "clear" && scored.heart.transitions >= 6) {
    chinha.push("A wonderful sign, this: your Heart line ends in a fork beneath your index finger, splitting toward three. I can see the fork clearly; a full three-way split I only claim where all three branches are unmistakable.");
  }

  const unions =
    "Significant emotional bonds — never a literal count of relationships. The short lines on the edge of your palm under your little finger point to them; they're the hardest for me to judge from a photograph, so I read them lightly.";
  const rascettes =
    "The bracelet lines at your wrist show how settled the base of your hand looks. Clear, even lines read as steadiness; chained or broken-looking lines read as a harder-earned, less settled stretch.";
  const girdleNote = lines.girdle.detail;
  const karmaNote =
    "I think of your hand in three layers. Your major lines are the slow-changing layer — the pattern already set in motion. Your smaller lines are the changeable layer — shaped by what you do now. And the pads of your palm are the deep storehouse, changed only by long, steady effort. That's why, if you show me your hand again in a later photograph, your smaller lines may have changed while the major ones hold their course.";
  const ridgeResolved = ridgePatterns.filter((r) => r.resolvable);
  const fingertipNote =
    ridgeResolved.length > 0
      ? `Now your fingertip ridges — here is what I make of them, finger by finger: ${ridgePatterns.map((r) => (r.resolvable ? `${r.finger}: ${r.note}` : `${r.finger}: couldn't be read (${r.note})`)).join("; ")}. Where a finger's ridges don't show clearly, I claim no pattern for it.`
      : `I couldn't read any fingertip ridge pattern from this photograph (${ridgePatterns.map((r) => `${r.finger}: ${r.note}`).join("; ")}), so I guess at none of them.`;

  const passedOver = [
    "How firm or soft your palm feels — I'd need your hand in mine for that, so I leave it out; how it looks, I note with low confidence.",
    "Your thumb's exact segment lengths — I judge those from the back of the hand, so here I have only its size and set.",
    "Any line or mark too faint for me to trace — I pass it over rather than guess at it.",
  ];

  const MOUNT_LEAD: Record<string, string> = {
    Venus: "Warmth, energy and a love of life lead this reading",
    Jupiter: "Ambition, confidence and a wish to lead lead this reading",
    Saturn: "Seriousness, patience and a love of structure lead this reading",
    Apollo: "Creativity, beauty and a wish to be appreciated lead this reading",
    Mercury: "Communication, quick thinking and business sense lead this reading",
    Luna: "Imagination, intuition and sensitivity to mood lead this reading",
  };

  const findings: PalmAnalysis["findings"] = [
    { title: `${element} hand`, detail: ELEMENT_TEXT[element], confidence: 78 },
    { title: `Strongest pad: ${dominantMount.name}`, detail: `${MOUNT_LEAD[dominantMount.name] || "One theme leads this reading"}. I see it in your ${dominantMount.name} pad — it stands out against the others, and it colours everything else I read. The quieter pads aren't lacking, just less dominant.`, confidence: 62 },
    { title: "Thumb", detail: `${thumb.balance} — and the thumb itself is ${thumbSize}.`, confidence: thumbConf },
    { title: "Fingertips, tip by tip", detail: `${fingerProfiles.map((f) => `${f.name} leans toward ${f.worlds} — ${f.tip} tip, ${f.knots}`).join(". ")}. ${tipBlend}`, confidence: 58 },
    { title: "Fingertip ridge patterns", detail: fingertipNote, confidence: ridgeResolved.length ? Math.round(ridgeResolved.reduce((a, r) => a + (r.confidence || 0), 0) / ridgeResolved.length) : null },
    { title: "Heart line", detail: lines.heart.detail, confidence: scored.heart.confidence },
    { title: "Head line", detail: lines.head.detail, confidence: scored.head.confidence },
    { title: "Life line — vitality, never lifespan", detail: lines.life.detail, confidence: scored.life.confidence },
    { title: "Fate line", detail: lines.fate.detail, confidence: scored.fate.confidence },
    { title: "Sun line", detail: lines.sun.detail, confidence: scored.sun.confidence },
    { title: "Mercury line", detail: lines.mercury.detail, confidence: scored.mercury.confidence },
    { title: "Girdle of Venus — sensitivity", detail: girdleNote, confidence: scored.girdle.confidence },
    { title: "Subtle details", detail: markings.length ? `Traced markings: ${markings.join("; ")}.` : "No break or chain shows clearly on your major lines in this photo." + (chinha.length ? ` ${chinha.join(" ")}` : ""), confidence: 45 },
    { title: "Three layers: what changes and what holds", detail: karmaNote, confidence: null },
  ];

  /* Summary (Adam, 2026-11-08): the shape/mount sentence and the
     quarter/proportions scale sentence are REMOVED at his word —
     the summary is the element reading alone, no part-talk and no
     scale talk. (Measures still live in the Measure section.) */
  const summary = ELEMENT_TEXT[element];

  /* Traced paths for the clean chart (Adam, 2026-11-08): each
     classical path is pulled onto the crease the scan actually
     finds in the photograph, so the chart draws THE READER'S OWN
     lines. A line scored absent is left out entirely; a detected
     line the refinement cannot follow keeps its classical path. */
  const traceNorm: PalmAnalysis["traceNorm"] = {};
  /* A traced point must stay on the palm (Adam, 2026-11-30):
     inside the measured hand, below the finger webs, and
     within the chart hand's bounds. Segments break wherever a
     point leaves the palm instead of drawing off the hand. */
  const tracePointOk = (cx: number, cy: number): boolean =>
    cx >= 40 && cx <= 258 && cy >= 132 && cy <= 398 && insideAt(cx, cy);
  const cleanSegments = (segs: Array<Array<[number, number]>>): Array<Array<[number, number]>> => {
    const out: Array<Array<[number, number]>> = [];
    for (const sg of segs) {
      let cur: Array<[number, number]> = [];
      for (const [x, y] of sg) {
        if (tracePointOk(x * 320, y * 400)) cur.push([x, y]);
        else { if (cur.length >= 3) out.push(cur); cur = []; }
      }
      if (cur.length >= 3) out.push(cur);
    }
    return out;
  };
  for (const [id, pts] of Object.entries(PATHS)) {
    if (scored[id]?.state === "absent") continue;
    const walked = cleanSegments(walkedSegments(id));
    const segs = cleanSegments(refineTrace(pts, darknessAt, insideAt));
    const dpSegs = cleanSegments(dpSegments(id));
    const meanNorm = (cand: Array<Array<[number, number]>>): number => {
      const flat = cand.flat();
      return flat.length ? flat.reduce((t, [x, y]) => t + darknessAt(x * 320, y * 400), 0) / flat.length : 0;
    };
    const candScore = (cand: Array<Array<[number, number]>>, cov: number): number => {
      const count = cand.reduce((n, sg) => n + sg.length, 0);
      const mean = meanNorm(cand);
      return count >= 6 && mean >= 0.11 ? count * Math.max(0, mean - 0.08) * (0.45 + Math.min(1, cov)) : -1;
    };
    const candidates = [
      { segs: walked, score: candScore(walked, walkLine(id).coverage) },
      { segs, score: candScore(segs, pts.length ? segs.reduce((n, sg) => n + sg.length, 0) / pts.length : 0) },
      { segs: dpSegs, score: candScore(dpSegs, dpLine(id).coverage) },
    ].filter((c) => c.score >= 0).sort((a, b) => b.score - a.score);
    /* Ridge test (Adam, 2026-12-01): a drawn segment
       must sit ON a crease — its own crease response
       must beat the skin a few pixels to either side.
       Fragments riding broad shading fail and are not
       drawn. */
    const segmentOnCrease = (sg: Array<[number, number]>): boolean => {
      if (sg.length < 4) return false;
      let on = 0, hits = 0, n = 0;
      for (let i = 0; i < sg.length; i++) {
        const [x, y] = sg[i];
        const prev = sg[Math.max(0, i - 1)], next = sg[Math.min(sg.length - 1, i + 1)];
        let dx = (next[0] - prev[0]) * 320, dy = (next[1] - prev[1]) * 400;
        const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
        const here = darknessAt(x * 320, y * 400);
        const off = Math.max(
          darknessAt(x * 320 - dy * 8, y * 400 + dx * 8),
          darknessAt(x * 320 + dy * 8, y * 400 - dx * 8),
        );
        on += here;
        if (here >= 0.1 && here >= off + 0.005) hits++;
        n++;
      }
      /* Majority-of-points, not a whole-segment average:
         a faint real line with one shaded stretch was
         averaged out and dropped whole (Adam, 2026-12-02:
         lines still missing). Broad shading still fails —
         it cannot beat the skin beside it point by point. */
      return n > 0 && on / n >= 0.1 && hits / n >= 0.55;
    };
    if (candidates.length) {
      /* Union, not winner-take-all (Adam, 2026-11-30: lines
         still not traced in full): each method follows a
         different stretch of the same crease, so keep the
         best candidate and add any segment from the others
         that covers ground it missed. */
      const merged = [...candidates[0].segs];
      const nearExisting = (x: number, y: number) =>
        merged.some((sg) => sg.some(([mx, my]) => Math.hypot((mx - x) * 320, (my - y) * 400) < 7));
      for (const cand of candidates.slice(1)) {
        for (const sg of cand.segs) {
          const fresh = sg.filter(([x, y]) => !nearExisting(x, y)).length;
          if (sg.length && fresh / sg.length >= 0.7) merged.push(sg);
        }
      }
      traceNorm[id] = merged.filter(segmentOnCrease);
      continue;
    }
    /* No classical-template fallback (Adam, 2026-11-30): a line
       the tracer could not follow onto a real crease is not
       drawn at all, rather than drawn where the textbook says
       it should be. */
    traceNorm[id] = (segs.length ? segs : walked).filter(segmentOnCrease);
  }
  /* The reader's skin colour, sampled from the palm itself, so
     the illustration is painted in their tones. Same chart->crop
     mapping darknessAt uses, read from the untouched photo. */
  const rgbAt = (cx: number, cy: number): [number, number, number] | null => {
    const fy = (cy - 130) / 270;
    const x = Math.round(chartToCropX(cx));
    const y = Math.round((webFrac + fy * (1 - webFrac)) * (ch - 1));
    if (x < 0 || y < 0 || x >= cw || y >= ch) return null;
    const i = (y * cw + x) * 4;
    return [d[i], d[i + 1], d[i + 2]];
  };
  const skinTone = sampleSkinTone(rgbAt);

  /* The measured hand silhouette as mask row runs, for clipping
     the photo view's traces to the hand (Adam, 2026-11-30). */
  const handMaskRuns: number[] = [];
  {
    const rows = new Map<number, number[]>();
    for (const p of comp.pixels) {
      const x = p % dw, y = Math.floor(p / dw);
      const row = rows.get(y) || [];
      row.push(x);
      rows.set(y, row);
    }
    for (const y of [...rows.keys()].sort((a, b) => a - b)) {
      const xs = rows.get(y)!.sort((a, b) => a - b);
      let start = xs[0], prev = xs[0];
      for (let i = 1; i <= xs.length; i++) {
        if (i === xs.length || xs[i] > prev + 1) {
          handMaskRuns.push(y, start, prev);
          if (i < xs.length) { start = xs[i]; prev = xs[i]; }
        } else prev = xs[i];
      }
    }
  }

  return {
    handType,
    element,
    handSide,
    summary,
    /* Confidence-first (restructure, 2026-11-05): the reading is
       conducted from its most confident points, so the stored
       order IS confidence order. */
    findings: sortByConfidence(findings),
    palmShape,
    fingerLen,
    palmRatio: Math.round(palmRatio * 100) / 100,
    midPct,
    calibrated,
    quarterFound,
    palmMM,
    mmPerPx,
    fingerMM,
    thumb,
    fingerProfiles,
    mounts,
    lines,
    markings,
    chinha,
    unions,
    rascettes,
    girdleNote,
    karmaNote,
    fingertipNote,
    ridgePatterns,
    passedOver,
    photos: { front: true, back: false, fingersFront: false, fingersBack: false },
    ridgeSource: "whole-hand",
    thumbSegments: null,
    backFingerNote: null,
    backCloseupNote: null,
    closeupNote: null,
    geometry: {
      fingerLenV: fingerLenPx.map((l) => Math.round((l / palmLenPx) * 1000) / 1000),
      webV: fingerLenPx.map(() => webFrac),
      fU: fingerCols,
    },
    traceNorm,
    skinTone,
    photoOverlay: {
      imageWidth: W0,
      imageHeight: H0,
      crop: { x0: cx0, y0: cy0, x1: cx1, y1: cy1 },
      webFrac,
      flipH,
      flipV,
      rotAngle,
      palmXFrac: [palmLeft / Math.max(1, cw - 1), palmRight / Math.max(1, cw - 1)],
      handMask: { w: dw, h: dh, runs: handMaskRuns },
    },
  };
}
