/* Frame assessment for the live capture (Adam, 2026-11-08): the
 * camera watches its own frames and fires the shutter by itself
 * when a hand fills the frame, the image is sharp (in focus) and
 * the hand is holding still. Pure pixel math on a small sampled
 * frame, so it is unit-testable away from any camera.
 *
 * skinFrac — share of pixels that read as skin tones. A hand held
 * up to the camera fills a large part of the frame; a room does
 * not. The rule is deliberately broad across skin tones (it keys
 * on the red-over-green-over-blue ordering and saturation, not on
 * lightness).
 *
 * sharpness — variance of the Laplacian of the grayscale frame.
 * A focused hand is all edges (fingers, creases, nails); a blurred
 * or still-focusing frame is smooth. Thresholds were calibrated
 * against synthetic sharp/blurred hand frames (see git-less note
 * in the scan work log): a sharp synthetic hand scores ~10x a
 * blurred one.
 *
 * meanLum — overall brightness; a stream of near-black frames is
 * the old "black box" failure and is treated as a dead camera. */

export interface FrameAssessment {
  skinFrac: number;
  sharpness: number;
  meanLum: number;
  black: boolean;
  /* The largest connected skin blob (Adam, 2026-11-09: the app
   * claimed a hand in an empty frame — skin-toned wood, walls
   * and bedding pass a raw skin-share test easily, so a hand
   * must now also be ONE connected, hand-shaped region). */
  compFrac: number;
  compShare: number;
  compFill: number;
  compCx: number;
  compCy: number;
  compAspect: number;
  compFullFrame: boolean;
  /* Bounding box of the largest skin component, as fractions of
   * the frame (Adam, 2026-11-09: the close-up steps fired while
   * the hand was still far away — total skin share cannot tell
   * "close" from "far + arm", but the hand's SPAN can). */
  compW: number;
  compH: number;
  compTop: number;
  /* Skin share inside the top 30% band of the frame — the
   * fingertip close-up lives or dies by fingertips crowding
   * that band. */
  skinTop: number;
  /* All-skin vertical placement (Adam, 2026-11-30): where the
   * fingertips actually are, so the guide can appear with them
   * and coach up/down instead of sitting fixed at the top. */
  skinCy: number;
  skinTopY: number;
  skinBottomY: number;
}

/* A hand plausibly fills the frame. */
export const HAND_SKIN_MIN = 0.2;
/* Focused enough to read creases from. */
export const SHARP_MIN = 42;
/* Frame-to-frame mean absolute difference under which the hand
 * counts as holding still. */
export const STILL_MAX = 16;

export function isSkin(r: number, g: number, b: number): boolean {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return (
    r > 42 && g > 26 && b > 14 &&
    r > g && g >= b - 6 &&
    r - b > 18 && mx - mn > 16
  );
}

export function assessFrame(data: Uint8ClampedArray, w: number, h: number): FrameAssessment {
  const n = w * h;
  const gray = new Float32Array(n);
  const skinMask = new Uint8Array(n);
  let skin = 0, lumSum = 0, skinTopCount = 0;
  let skinSy = 0, skinY0 = h, skinY1 = -1;
  const topBand = Math.floor(h * 0.3) * w;
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    gray[p] = lum;
    lumSum += lum;
    if (isSkin(r, g, b)) {
      skin++; skinMask[p] = 1; if (p < topBand) skinTopCount++;
      const y = Math.floor(p / w);
      skinSy += y; if (y < skinY0) skinY0 = y; if (y > skinY1) skinY1 = y;
    }
  }
  const skinTop = topBand > 0 ? skinTopCount / topBand : 0;
  /* Largest connected skin component and its shape. */
  let compFrac = 0, compShare = 0, compFill = 0, compCx = 0.5, compCy = 0.5, compAspect = 1, compFullFrame = false;
  let compW = 0, compH = 0, compTop = 1;
  {
    const seen = new Uint8Array(n);
    const stack: number[] = [];
    let best: { count: number; x0: number; y0: number; x1: number; y1: number; sx: number; sy: number } | null = null;
    for (let s0 = 0; s0 < n; s0++) {
      if (!skinMask[s0] || seen[s0]) continue;
      stack.length = 0;
      stack.push(s0);
      seen[s0] = 1;
      let count = 0, x0 = w, y0 = h, x1 = 0, y1 = 0, sx = 0, sy = 0;
      while (stack.length) {
        const p = stack.pop()!;
        count++;
        const x = p % w, y = Math.floor(p / w);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        sx += x; sy += y;
        if (x > 0 && skinMask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
        if (x < w - 1 && skinMask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
        if (y > 0 && skinMask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
        if (y < h - 1 && skinMask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
      }
      if (!best || count > best.count) best = { count, x0, y0, x1, y1, sx, sy };
    }
    if (best && skin > 0) {
      const bw = best.x1 - best.x0 + 1, bh = best.y1 - best.y0 + 1;
      compFrac = best.count / n;
      compShare = best.count / skin;
      compFill = best.count / Math.max(1, bw * bh);
      compCx = best.sx / best.count / w;
      compCy = best.sy / best.count / h;
      compAspect = bw / Math.max(1, bh);
      compFullFrame = bw >= w * 0.96 && bh >= h * 0.96;
      compW = bw / w;
      compH = bh / h;
      compTop = best.y0 / h;
    }
  }
  /* Laplacian variance over interior pixels. */
  let mean = 0;
  const lap: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const v = 4 * gray[p] - gray[p - 1] - gray[p + 1] - gray[p - w] - gray[p + w];
      lap.push(v);
      mean += v;
    }
  }
  mean /= Math.max(1, lap.length);
  let variance = 0;
  for (const v of lap) variance += (v - mean) * (v - mean);
  variance /= Math.max(1, lap.length);
  const meanLum = lumSum / Math.max(1, n);
  return { skinFrac: skin / Math.max(1, n), sharpness: variance, meanLum, black: meanLum < 6, compFrac, compShare, compFill, compCx, compCy, compAspect, compFullFrame, compW, compH, compTop, skinTop, skinCy: skin > 0 ? skinSy / skin / h : 0.5, skinTopY: skin > 0 ? skinY0 / h : 1, skinBottomY: skin > 0 ? (skinY1 + 1) / h : 0 };
}

/** Mean absolute difference between two same-size grayscale
 *  frames — the stillness measure. */
export function frameDiff(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  if (!n) return 999;
  let s = 0;
  for (let p = 0; p < n; p++) s += Math.abs(a[p] - b[p]);
  return s / n;
}

export function toGray(data: Uint8ClampedArray, n: number): Float32Array {
  const gray = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4;
    gray[p] = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return gray;
}
