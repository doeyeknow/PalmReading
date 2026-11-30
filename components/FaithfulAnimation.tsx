"use client";
import { useEffect, useRef, useState } from "react";
import type { ElementName, PalmAnalysis } from "../lib/palm/types";

/**
 * Faithful port of the original static palm app's animation drivers.
 *
 * The builders below are transplanted nearly verbatim from the static
 * export (~/workspace/your_files/palm-reading/palm-reading.html, read
 * only): IL_OUT outlines, IL_LINES, IL_MOUNTS, markGlyph, fingPathP /
 * fingPathU, palmFingIllus, palmThumbSVG, typeMorphSVG / morphD /
 * morphTo, fingerState / fingerMorphSVG / morphFingersTo,
 * marksPalmSVG / MARK_SPOTS, fingerMeasureSVG / playMeasure,
 * flashThumb, elSceneSVG, and the reading/hero drivers' stage order,
 * badge rules and freeze-proofing. The only adaptations are:
 *  - the frame is 320x400 (the new app's fixed frame), so the
 *    right-hand mirror is translate(320 0) scale(-1 1) instead of the
 *    original's 340-wide translate(340 0) scale(-1 1);
 *  - the drivers run in a useEffect with refs instead of direct DOM
 *    ids, and badges are React state (textContent-only swaps, no
 *    opacity fades, fixed sizes set in globals.css);
 *  - a new INTRO sequence (a phone photographing the hand ->
 *    camera lens -> palm fading in blurred and sharpening ->
 *    palm zooming into focus) plays before the stage sequence,
 *    in the same fixed frame.
 *
 * Stage order (the books' order, original readingChart/hero steps):
 *   intro -> hand type (morph) -> hand -> mounts -> thumb ->
 *   measuring -> finger types (morph) -> lines -> subtle details
 *   (minor lines on the chart, then marks blooming on one palm).
 * One persistent chart: showcases never swap whole hands; the marks
 * stage keeps one palm up and blooms marks on it in turn.
 */

// ---------- original illustration constants (verbatim) ----------
const IL_LINES: Record<string, string> = {
  heart: "M252 200 C214 182 172 178 140 168",
  head: "M110 210 C150 216 198 226 240 244",
  life: "M112 202 C84 252 90 312 128 356 C148 379 176 386 204 380",
  mars: "M120 238 C106 274 109 314 133 345",
  fate: "M178 374 C176 306 173 238 175 158",
  sun: "M208 306 C207 252 206 204 207 162",
  mercury: "M170 368 C192 322 218 268 236 216",
  girdle: "M141 152 C172 140 204 140 231 152",
};
const IL_MOUNTS: Array<[string, number, number, number]> = [
  ["jupiter", 133, 134, 12], ["saturn", 171, 132, 12], ["apollo", 208, 136, 12],
  ["mercury", 240, 144, 11], ["venus", 150, 292, 15], ["luna", 225, 316, 13],
  ["marslow", 126, 216, 8], ["marsup", 241, 234, 8],
];
const IL_OUT: Record<string, string> = {
  sqShort: "M118 396 L112 322 C107 288 100 264 78 242 C56 220 36 202 31 184 C27 169 37 157 52 159 C68 161 86 177 99 191 C107 199 111 201 113 191 L117 152 L119 94 C119 78 147 78 147 94 L149 150 L155 148 L157 72 C157 56 185 56 185 72 L187 150 L193 150 L195 88 C195 72 221 72 221 88 L223 154 L229 160 L231 122 C231 108 253 108 253 122 L254 214 C255 282 248 344 240 396 Z",
  sqLong: "M118 396 L112 322 C107 288 100 264 78 242 C56 220 36 202 31 184 C27 169 37 157 52 159 C68 161 86 177 99 191 C107 199 111 201 113 191 L117 152 L119 42 C119 24 147 24 147 42 L149 150 L155 148 L157 20 C157 2 185 2 185 20 L187 150 L193 150 L195 36 C195 18 221 18 221 36 L223 154 L229 160 L231 80 C231 64 253 64 253 80 L254 214 C255 282 248 344 240 396 Z",
};
const IL_RASC = ["M121 381 C152 373 204 373 235 381", "M123 392 C153 385 203 385 233 392"];
const PALM_BODY_D = "M118 396 L112 322 C107 288 100 264 78 242 C56 220 36 202 31 184 C27 169 37 157 52 159 C68 161 86 177 99 191 C107 199 111 201 113 191 L117 152 C165 143 215 148 254 160 L254 214 C255 282 248 344 240 396 Z";
// The chart's own finger slots — centre x, width, base y, length —
// taken from OUTLINE_D, shared by the palm-attached finger charts
// and the animation's measuring scene (original FING_SLOTS).
const FING_SLOTS: Array<[number, number, number, number]> = [
  [133, 28, 150, 91], [171, 28, 150, 113], [208, 26, 154, 101], [242, 22, 160, 66],
];
const MEAS_NAMES = ["Jupiter, the index finger", "Saturn, the middle finger", "Apollo, the ring finger", "Mercury, the little finger"];
const LINE_THEMES: Record<string, string> = {
  heart: "the affections", head: "the mind", life: "vitality and the course of the years",
  fate: "direction and calling", sun: "recognition", mercury: "expression and exchange",
};

// ---------- realistic rendering: shared paint + skin texture ----------
// Warm skin gradients, a soft raised-pad gradient for mounts, and a
// turbulence filter that gives traced lines a slightly irregular,
// organic edge instead of a perfectly uniform stroke. Rendered once
// in the component root so every innerHTML chart in this document can
// reference them; PalmChart carries the same defs for its own SVGs.
const PALM_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<radialGradient id="skin-grad" cx="50%" cy="42%" r="72%">
<stop offset="0%" stop-color="#f9e2bd"/><stop offset="45%" stop-color="#eec194"/>
<stop offset="75%" stop-color="#dfa878"/><stop offset="100%" stop-color="#cf925f"/>
</radialGradient>
<radialGradient id="mount-grad" cx="50%" cy="42%" r="65%">
<stop offset="0%" stop-color="rgba(255,232,200,.55)"/><stop offset="70%" stop-color="rgba(255,232,200,.12)"/><stop offset="100%" stop-color="rgba(255,232,200,0)"/>
</radialGradient>
<filter id="organic" x="-5%" y="-5%" width="110%" height="110%">
<feTurbulence type="fractalNoise" baseFrequency="0.015" numOctaves="2" seed="7" result="n"/>
<feDisplacementMap in="SourceGraphic" in2="n" scale="2.2"/>
</filter>
</defs></svg>`;
// Faint secondary creases on the palm body — skin texture, not lines.
const TEXTURE = `<g class="texture" aria-hidden="true">`
  + `<path d="M138 268 Q168 274 196 268"/><path d="M150 310 Q176 318 200 312"/>`
  + `<path d="M128 230 Q146 236 160 232"/><path d="M196 292 Q216 298 228 292"/>`
  + `<path d="M118 330 Q134 340 150 336"/><path d="M168 210 Q186 214 200 210"/>`
  + `</g>`;
// Traced lines taper like real creases: the Life line heaviest, the
// fine minors lightest, instead of one uniform weight.
const TRACE_WIDTHS: Record<string, number> = {
  heart: 3, head: 2.8, life: 3.2, fate: 2.6, sun: 2.2, mercury: 2.2, girdle: 2, mars: 2.4,
};

function markGlyph(t: string, x: number, y: number, s = 1, rot?: number) {
  const A = `stroke="var(--accent)" fill="none" stroke-width="2" stroke-linecap="round"`;
  let g = "";
  if (t === "island") g = `<ellipse cx="${x}" cy="${y}" rx="${11 * s}" ry="${5 * s}" stroke="var(--accent)" fill="var(--paper-2)" stroke-width="2"/>`;
  else if (t === "chain") g = [-21, -7, 7, 21].map((dx) => `<ellipse cx="${x + dx}" cy="${y}" rx="${6.4 * s}" ry="${3.4 * s}" stroke="var(--accent)" fill="none" stroke-width="1.8"/>`).join("");
  else if (t === "star") g = [0, 60, 120].map((r) => `<line x1="${x - 8 * s}" y1="${y}" x2="${x + 8 * s}" y2="${y}" transform="rotate(${r} ${x} ${y})" ${A}/>`).join("");
  else if (t === "cross") g = `<path d="M${x - 7 * s} ${y} H${x + 7 * s} M${x} ${y - 7 * s} V${y + 7 * s}" ${A}/>`;
  else if (t === "square") g = `<rect x="${x - 7.5 * s}" y="${y - 7.5 * s}" width="${15 * s}" height="${15 * s}" ${A}/>`;
  else if (t === "dot") g = `<circle cx="${x}" cy="${y}" r="${3.4 * s}" fill="var(--accent)"/>`;
  else if (t === "break") g = `<path d="M${x - 7} ${y - 7} L${x - 1} ${y + 7} M${x + 1} ${y - 7} L${x + 7} ${y + 7}" ${A}/>`;
  return rot ? `<g transform="rotate(${rot} ${x} ${y})">${g}</g>` : g;
}

function fingPathP(cx: number, w: number, base: number, len: number, tip: string, close: boolean) {
  // Analysis tip names use "conical"; the path builders use "conic".
  if (tip === "conical") tip = "conic";
  const top = base - len, hw = w / 2, z = close ? " Z" : "";
  if (tip === "pointed") return `M${cx - hw} ${base} L${cx - hw} ${top + 18} L${cx} ${top - 3} L${cx + hw} ${top + 18} L${cx + hw} ${base}${z}`;
  if (tip === "conic") return `M${cx - hw} ${base} L${cx - hw} ${top + 14} C${cx - hw} ${top + 2} ${cx - hw * 0.42} ${top} ${cx} ${top} C${cx + hw * 0.42} ${top} ${cx + hw} ${top + 2} ${cx + hw} ${top + 14} L${cx + hw} ${base}${z}`;
  if (tip === "spatulate") return `M${cx - hw} ${base} L${cx - hw * 1.24} ${top + hw * 0.2} Q${cx - hw * 1.24} ${top} ${cx - hw * 1.24 + hw * 0.2} ${top} L${cx + hw * 1.24 - hw * 0.2} ${top} Q${cx + hw * 1.24} ${top} ${cx + hw * 1.24} ${top + hw * 0.2} L${cx + hw} ${base}${z}`;
  return `M${cx - hw} ${base} L${cx - hw} ${top + 7} Q${cx - hw} ${top} ${cx - hw + 7} ${top} L${cx + hw - 7} ${top} Q${cx + hw} ${top} ${cx + hw} ${top + 7} L${cx + hw} ${base}${z}`;
}
// Uniform-structure fingertip path: whatever the tip, the path runs
// M L C C L (Z) with the same eighteen numbers in the same places,
// so two tips can be interpolated number by number (original
// fingPathU, verbatim in structure).
function fingPathU(cx: number, w: number, base: number, len: number, tip: string, close: boolean) {
  // Analysis tip names use "conical"; the path builders use "conic".
  if (tip === "conical") tip = "conic";
  const top = base - len, hw = w / 2, z = close ? " Z" : "";
  const n = (v: number) => Math.round(v * 10) / 10;
  let s: number, ty: number, l1: [number, number], l2: [number, number], r1: [number, number], r2: [number, number];
  if (tip === "pointed") { s = 18; ty = top - 3; l1 = [cx - hw, top + 8]; l2 = [cx - hw * 0.16, top - 1]; r1 = [cx + hw * 0.16, top - 1]; r2 = [cx + hw, top + 8]; }
  else if (tip === "conic") { s = 14; ty = top; l1 = [cx - hw, top + 3]; l2 = [cx - hw * 0.45, top]; r1 = [cx + hw * 0.45, top]; r2 = [cx + hw, top + 3]; }
  else if (tip === "spatulate") { s = 4; ty = top; l1 = [cx - hw * 1.24, top + 4]; l2 = [cx - hw * 1.24, top]; r1 = [cx + hw * 1.24, top]; r2 = [cx + hw * 1.24, top + 4]; }
  else { s = 7; ty = top; l1 = [cx - hw, top + 0.5]; l2 = [cx - hw + 5, top]; r1 = [cx + hw - 5, top]; r2 = [cx + hw, top + 0.5]; }
  return `M${n(cx - hw)} ${n(base)} L${n(cx - hw)} ${n(top + s)} C${n(l1[0])} ${n(l1[1])} ${n(l2[0])} ${n(l2[1])} ${n(cx)} ${n(ty)} C${n(r1[0])} ${n(r1[1])} ${n(r2[0])} ${n(r2[1])} ${n(cx + hw)} ${n(top + s)} L${n(cx + hw)} ${n(base)}${z}`;
}
function fingerCreases(cx: number, w: number, base: number, len: number, strong: boolean) {
  return [0.38, 0.66].map((f) => {
    const y = Math.round(base - len * f), hw = w * 0.36;
    return `<path d="M${cx - hw} ${y} Q${cx} ${y + 2} ${cx + hw} ${y}" fill="none" stroke="var(--line-strong)" stroke-width="${strong ? 2 : 1.3}" stroke-linecap="round"/>`;
  }).join("");
}
// The finger types drawn ON a palm — the same 320x400 chart, its four
// fingers redrawn in the type under examination (original
// palmFingIllus, verbatim).
function palmFingIllus(spec: { tips?: string; joints?: string; tipsByFinger?: string[]; lines?: boolean }) {
  let fingers = "";
  FING_SLOTS.forEach((s, i) => {
    const [cx, w, base, len] = s;
    const tip = spec.tipsByFinger ? (spec.tipsByFinger[i] || "square") : spec.joints ? "square" : spec.tips === "mixed" ? ["pointed", "square", "conic", "spatulate"][i] : (spec.tips || "square");
    // Open at the base: no bottom-edge stroke, so the finger reads as
    // attached to the palm (see fingerState note).
    fingers += `<path class="outline" d="${fingPathP(cx, w, base, len, tip, false)}"/>`;
    [0.38, 0.66].forEach((f) => {
      const y = Math.round(base - len * f), hw = w * 0.36;
      fingers += `<path d="M${cx - hw} ${y} Q${cx} ${y + 2} ${cx + hw} ${y}" fill="none" stroke="var(--line-strong)" stroke-width="${spec.joints === "knotty" ? 2 : 1.3}" stroke-linecap="round"/>`;
      if (spec.joints === "knotty") fingers += `<ellipse cx="${cx}" cy="${y}" rx="${Math.round(w * 0.68)}" ry="6" fill="none" stroke="var(--accent)" stroke-width="1.8"/>`;
    });
    if (spec.tips || spec.tipsByFinger) fingers += `<path d="${fingPathP(cx, w, Math.round(base - len * 0.64), Math.round(len * 0.36), tip, false)}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"/>`;
  });
  const mounts = IL_MOUNTS.map((m) => `<circle class="mountdot" cx="${m[1]}" cy="${m[2]}" r="${m[3]}"/>`).join("");
  const rasc = IL_RASC.map((d) => `<path class="ln" d="${d}"/>`).join("");
  const lines = spec.lines === false ? "" : ["girdle", "heart", "head", "life", "mars", "fate", "sun", "mercury"].map((id) => `<path class="ln" d="${IL_LINES[id]}"/>`).join("");
  const label = spec.joints ? `Finger joints — ${spec.joints}, on the hand` : spec.tipsByFinger ? `Fingertips — detected, on the hand` : `Fingertips — ${spec.tips || "square"}, on the hand`;
  return `<svg class="palm-svg" viewBox="0 0 320 400" role="img" aria-label="${label}"><path class="outline" d="${PALM_BODY_D}"/>${fingers}${TEXTURE}${mounts}${rasc}${lines}</svg>`;
}
function palmIllusInner(spec: { outline?: string; xs?: number }) {
  const mounts = IL_MOUNTS.map((m) => `<circle class="mountdot" cx="${m[1]}" cy="${m[2]}" r="${m[3]}"/>`).join("");
  const rasc = IL_RASC.map((d) => `<path class="ln" d="${d}"/>`).join("");
  const lines = ["girdle", "heart", "head", "life", "mars", "fate", "sun", "mercury"].map((id) => `<path class="ln" d="${IL_LINES[id]}"/>`).join("");
  const inner = `<path class="outline" d="${IL_OUT[spec.outline || "sqShort"]}"/>${mounts}${rasc}${lines}`;
  return spec.xs ? `<g transform="translate(160 0) scale(${spec.xs} 1) translate(-160 0)">${inner}</g>` : inner;
}

// ---------- elemental scenes (original elSceneSVG, verbatim, except:
// the bottom-clip fix — flame/grass roots moved from y=404 (below the
// 400-tall viewBox, so their bases were cut off) to y=396, the Fire
// base glow moved to cy=378 ry=22 (bottom exactly 400), and
// preserveAspectRatio changed from slice (cover-crops on any
// container whose aspect differs from 320x400) to meet, so the full
// scene always renders inside its frame, bottom-anchored. ----------
function elSceneSVG(el: string) {
  const open = `<svg class="elscene elscene-${String(el).toLowerCase()}" viewBox="0 0 320 400" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">`;
  if (el === "Water") {
    const wave = (y: number, amp: number) => {
      let d = `M-160 ${y} q40 ${-amp} 80 0`;
      for (let i = 0; i < 7; i++) d += " t80 0";
      return d + " V400 H-160 Z";
    };
    return open + `<path class="wv wv3" d="${wave(278, 12)}"/><path class="wv wv2" d="${wave(304, 15)}"/><path class="wv wv1" d="${wave(330, 18)}"/></svg>`;
  }
  if (el === "Fire") {
    const flame = "M0 0 C15 -13 23 -29 17 -50 C14 -61 9 -71 3 -90 C2 -94 1 -97 0 -102 C-2 -94 -5 -86 -9 -76 C-17 -56 -19 -29 -11 -13 C-7 -5 -3 -1 0 0 Z";
    const spots: Array<[number, number, number, number]> = [[14, .78, 1.5, -.2], [52, 1.12, 1.9, -.9], [94, .68, 1.35, -.5], [132, 1.28, 2.05, -1.3], [172, .84, 1.6, -.7], [210, 1.18, 1.8, -1.1], [250, .72, 1.45, -.35], [286, .98, 1.7, -.85]];
    const fs = spots.map((s) => `<g transform="translate(${s[0]} 396) scale(${s[1]})"><g class="flm" style="animation-duration:${s[2]}s;animation-delay:${s[3]}s"><path class="flo" d="${flame}"/><path class="fli" transform="scale(.62)" d="${flame}"/><path class="flc" transform="scale(.34)" d="${flame}"/></g></g>`).join("");
    return open + `<ellipse class="flg" cx="160" cy="378" rx="175" ry="22"/>` + fs + "</svg>";
  }
  if (el === "Earth") {
    const hs = [.8, 1.15, .65, 1.3, .9, 1.05, .7, 1.25, .85, 1.1, .75, 1.2, .95, .6, 1.28, .88, 1.08, .72, 1.18, .92, .68, 1.22, .82, 1.0];
    let bl = "";
    for (let i = 0; i < hs.length; i++) {
      bl += `<g transform="translate(${Math.round(6 + i * 13.4)} 396) scale(${hs[i]})"><path class="grb ${i % 2 ? "gr2" : "gr1"}" style="animation-duration:${(2.7 + (i % 5) * .38).toFixed(2)}s;animation-delay:${(-(i % 7) * .45).toFixed(2)}s" d="M0 0 C2.5 -30 1 -58 -7 -92 C5 -60 6.5 -28 5 0 Z"/></g>`;
    }
    return open + `<path class="grnd" d="M0 400 V378 Q80 364 160 376 T320 374 V400 Z"/>` + bl + "</svg>";
  }
  if (el === "Air") {
    const cloud = (y: number, s: number, dur: number, delay: number) => `<g transform="translate(0 ${y}) scale(${s})"><g class="cld" style="animation-duration:${dur}s;animation-delay:${delay}s"><ellipse cx="0" cy="0" rx="36" ry="15"/><ellipse cx="-26" cy="5" rx="25" ry="11"/><ellipse cx="27" cy="5" rx="27" ry="12"/><ellipse cx="5" cy="-9" rx="23" ry="13"/></g></g>`;
    return open + cloud(66, 1, 78, -22) + cloud(132, .68, 102, -64) + cloud(198, 1.22, 62, -44) + "</svg>";
  }
  return "";
}

// ---------- morph machinery (original morphD / morphTo) ----------
const morphNums = (d: string) => (d.match(/-?\d+\.?\d*/g) || []).map(Number);
function morphD(tpl: string, nums: number[]) {
  let i = 0;
  return tpl.replace(/-?\d+\.?\d*/g, () => String(Math.round(nums[i++] * 10) / 10));
}
function morphTo(alive: () => boolean, els: { ol: Element; g: Element; ln: Element }, from: { nums: number[]; xs: number; linesY: number }, to: { tpl: string; nums: number[]; xs: number; linesY: number }, dur: number) {
  return new Promise<void>((res) => {
    let done = false;
    const apply = (nums: number[], xs: number, ly: number) => {
      els.ol.setAttribute("d", morphD(to.tpl, nums));
      els.g.setAttribute("transform", `translate(160 0) scale(${Math.round(xs * 1000) / 1000} 1) translate(-160 0)`);
      els.ln.setAttribute("transform", `translate(0 ${Math.round(ly * 10) / 10})`);
    };
    const finish = () => { if (done) return; done = true; apply(to.nums, to.xs, to.linesY); res(); };
    setTimeout(finish, dur + 2600);
    const t0 = performance.now();
    const tick = () => {
      if (done) return;
      if (!alive()) { done = true; res(); return; }
      const t = Math.min(1, (performance.now() - t0) / dur);
      const e = t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
      apply(from.nums.map((v, i) => v + (to.nums[i] - v) * e), from.xs + (to.xs - from.xs) * e, from.linesY + (to.linesY - from.linesY) * e);
      if (t < 1) requestAnimationFrame(tick); else finish();
    };
    requestAnimationFrame(tick);
  });
}
const TYPE_MORPHS = [
  { key: "el-earth", out: "sqShort", xs: 1, linesY: 0, el: "Earth", cap: "Earth — square palm, short fingers" },
  { key: "el-air", out: "sqLong", xs: 1, linesY: -7, el: "Air", cap: "Air — square palm, long fingers" },
  { key: "el-fire", out: "sqShort", xs: 0.86, linesY: 0, el: "Fire", cap: "Fire — oblong palm, short fingers" },
  { key: "el-water", out: "sqLong", xs: 0.86, linesY: -7, el: "Water", cap: "Water — oblong palm, long fingers" },
];
function typeMorphSVG() {
  const mounts = IL_MOUNTS.map((m) => `<circle class="mountdot" cx="${m[1]}" cy="${m[2]}" r="${m[3]}"/>`).join("");
  const rasc = IL_RASC.map((d) => `<path class="ln" d="${d}"/>`).join("");
  const lines = ["girdle", "heart", "head", "life", "mars", "fate", "sun", "mercury"].map((id) => `<path class="ln" d="${IL_LINES[id]}"/>`).join("");
  return `<svg class="palm-svg" viewBox="0 0 320 400" role="img" aria-label="Hand chart changing shape between the elemental types"><g class="tm-g"><path class="outline tm-outline" d="${IL_OUT.sqShort}"/>${TEXTURE}${mounts}${rasc}<g class="tm-lines" opacity="0">${lines}</g></g></svg>`;
}

// ---------- finger morph (original fingerState / morphFingersTo) ----------
type FingerState = { key: string; tplO: string[]; numsO: number[][]; tplA: string[]; numsA: number[][]; acc: number; knot: number; creaseW: number; cap: string };
function fingerState(key: string, cap: string): FingerState {
  const MIXED = ["pointed", "square", "conic", "spatulate"];
  let tips = ["square", "square", "square", "square"], acc = 1, knot = 0, creaseW = 1.3;
  if (key.indexOf("sc-tips-") === 0) {
    const t = key.slice(8);
    tips = t === "mixed" ? MIXED.slice() : [t, t, t, t];
  } else if (key === "sc-joints-knotty") { acc = 0; knot = 1; creaseW = 2; }
  else if (key === "sc-joints-smooth") { acc = 0; }
  const tplO: string[] = [], numsO: number[][] = [], tplA: string[] = [], numsA: number[][] = [];
  FING_SLOTS.forEach((s, i) => {
    // Finger outlines are OPEN at the base (no closing segment), so
    // no stroke runs across the bottom of a finger: the finger fill
    // merges into the palm body instead of reading as a separate
    // piece with a seam. The fill still closes implicitly, and the
    // 18-number morph structure is unchanged (Z carries no numbers).
    const dO = fingPathU(s[0], s[1], s[2], s[3], tips[i], false);
    const dA = fingPathU(s[0], s[1], Math.round(s[2] - s[3] * 0.64), Math.round(s[3] * 0.36), tips[i], false);
    tplO.push(dO); numsO.push(morphNums(dO)); tplA.push(dA); numsA.push(morphNums(dA));
  });
  return { key, tplO, numsO, tplA, numsA, acc, knot, creaseW, cap };
}
function fingerMorphSVG(st0: FingerState) {
  let outlines = "", accents = "", creases = "", knots = "";
  FING_SLOTS.forEach((s, i) => {
    const [cx, w, base, len] = s;
    outlines += `<path class="outline fm-fing" d="${st0.tplO[i]}"/>`;
    [0.38, 0.66].forEach((f) => {
      const y = Math.round(base - len * f), hw = w * 0.36;
      creases += `<path class="fm-crease" d="M${cx - hw} ${y} Q${cx} ${y + 2} ${cx + hw} ${y}" fill="none" stroke="var(--line-strong)" stroke-width="${st0.creaseW}" stroke-linecap="round"/>`;
      knots += `<ellipse cx="${cx}" cy="${y}" rx="${Math.round(w * 0.68)}" ry="6" fill="none" stroke="var(--accent)" stroke-width="1.8"/>`;
    });
    accents += `<path class="fm-acc" d="${st0.tplA[i]}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"/>`;
  });
  const mounts = IL_MOUNTS.map((m) => `<circle class="mountdot" cx="${m[1]}" cy="${m[2]}" r="${m[3]}"/>`).join("");
  const rasc = IL_RASC.map((d) => `<path class="ln" d="${d}"/>`).join("");
  return `<svg class="palm-svg" viewBox="0 0 320 400" role="img" aria-label="Hand chart whose fingertips change shape between the types"><path class="outline" d="${PALM_BODY_D}"/>${TEXTURE}${outlines}${creases}<g class="fm-knots" opacity="${st0.knot}">${knots}</g><g class="fm-accs" opacity="${st0.acc}">${accents}</g>${mounts}${rasc}</svg>`;
}
function morphFingersTo(alive: () => boolean, els: { fings: Element[]; accs: Element[]; accG: Element; knotG: Element; creases: Element[] }, from: FingerState, to: FingerState, dur: number) {
  return new Promise<void>((res) => {
    let done = false;
    const apply = (e: number) => {
      els.fings.forEach((p, i) => p.setAttribute("d", morphD(to.tplO[i], from.numsO[i].map((v, j) => v + (to.numsO[i][j] - v) * e))));
      els.accs.forEach((p, i) => p.setAttribute("d", morphD(to.tplA[i], from.numsA[i].map((v, j) => v + (to.numsA[i][j] - v) * e))));
      els.accG.setAttribute("opacity", String(Math.round((from.acc + (to.acc - from.acc) * e) * 100) / 100));
      els.knotG.setAttribute("opacity", String(Math.round((from.knot + (to.knot - from.knot) * e) * 100) / 100));
      const cw = String(Math.round((from.creaseW + (to.creaseW - from.creaseW) * e) * 100) / 100);
      els.creases.forEach((p) => p.setAttribute("stroke-width", cw));
    };
    const finish = () => { if (done) return; done = true; apply(1); res(); };
    setTimeout(finish, dur + 2600);
    const t0 = performance.now();
    const tick = () => {
      if (done) return;
      if (!alive()) { done = true; res(); return; }
      const t = Math.min(1, (performance.now() - t0) / dur);
      const e = t < 0.5 ? 16 * t * t * t * t * t : 1 - Math.pow(-2 * t + 2, 5) / 2;
      apply(e);
      if (t < 1) requestAnimationFrame(tick); else finish();
    };
    requestAnimationFrame(tick);
  });
}

// ---------- marks on one palm (original MARK_SPOTS / marksPalmSVG) ----------
const MARK_SPOTS: Record<string, { hl: string[]; glyph: () => string; cap: string }> = {
  "mark-island": { hl: ["heart"], glyph: () => markGlyph("island", 196, 183), cap: "Island — the line splits and rejoins" },
  "mark-chain": { hl: ["heart"], glyph: () => markGlyph("chain", 196, 183), cap: "Chain — a series of linked loops" },
  "mark-star": { hl: ["heart"], glyph: () => markGlyph("star", 196, 183), cap: "Star — lines radiating from a point" },
  "mark-mystic": { hl: ["heart", "head"], glyph: () => markGlyph("cross", 180, 205), cap: "The Mystic Cross — in the palm's centre" },
  "mark-square": { hl: ["heart"], glyph: () => markGlyph("square", 196, 183), cap: "Square — protection" },
};
// One beat of the subtle-details stage: a glyph to bloom in on a line
// (or none, for a passed-over beat), the lines to highlight, and the
// caption. Showcase mode builds these from MARK_SPOTS; detected mode
// builds them from the analysis (detectedMarkBeats, below) — never
// all options as a tour.
type MarkBeat = { key: string; hl: string[]; glyph: string; cap: string };
function marksPalmSVG(beats: MarkBeat[]) {
  const mounts = IL_MOUNTS.map((m) => `<circle class="mountdot dm-mount" cx="${m[1]}" cy="${m[2]}" r="${m[3]}"/>`).join("");
  const rasc = IL_RASC.map((d) => `<path class="ln dm-line" d="${d}"/>`).join("");
  const lines = ["girdle", "heart", "head", "life", "mars", "fate", "sun", "mercury"].map((id) => `<path class="ln dm-line" data-line="${id}" d="${IL_LINES[id]}"/>`).join("");
  const marks = beats.map((b) => `<g class="dm-mark" data-mark="${b.key}" style="opacity:0;transform:scale(.65)">${b.glyph}</g>`).join("");
  return `<svg class="palm-svg" viewBox="0 0 320 400" role="img" aria-label="Hand chart on which the small markings appear one by one"><path class="outline" d="${IL_OUT.sqShort}"/>${TEXTURE}${mounts}${rasc}${lines}${marks}</svg>`;
}

// Anchor point on each generic illustration line, for placing a
// detected mark's glyph on the line it belongs to. Heart's anchor is
// the showcase's own spot (196, 183); the rest are midpoints of the
// same illustration paths.
const LINE_ANCHORS: Record<string, [number, number]> = {
  heart: [196, 183], head: [175, 226], life: [100, 300], fate: [175, 265],
  sun: [207, 235], mercury: [205, 290], girdle: [186, 143], mars: [113, 290],
};

// Detected-only marks beats: one beat per break/chain the scan
// actually traced, one beat for a forked Heart ending (Sen's trident
// note, carried in words — no trident glyph is invented), and, when
// nothing was traced, a single honest passed-over beat.
function detectedMarkBeats(a: PalmAnalysis): MarkBeat[] {
  const beats: MarkBeat[] = [];
  for (const m of a.markings) {
    const br = m.match(/^break on the (\w+) line$/);
    const ch = m.match(/^chained texture on the (\w+) line$/);
    if (br) {
      const id = br[1], [x, y] = LINE_ANCHORS[id] || [196, 183];
      beats.push({ key: `det-break-${id}`, hl: [id], glyph: markGlyph("break", x, y), cap: `Break on the ${id.charAt(0).toUpperCase() + id.slice(1)} line — the line is interrupted here.` });
    } else if (ch) {
      const id = ch[1], [x, y] = LINE_ANCHORS[id] || [196, 183];
      beats.push({ key: `det-chain-${id}`, hl: [id], glyph: markGlyph("chain", x, y), cap: `Chained texture on the ${id.charAt(0).toUpperCase() + id.slice(1)} line — a series of linked loops.` });
    }
  }
  if (a.chinha.length) beats.push({ key: "det-trident", hl: ["heart"], glyph: "", cap: "Forked Heart ending — a triple fork under the index finger is a magnificent sign." });
  if (!beats.length) beats.push({ key: "det-none", hl: [], glyph: "", cap: "No break or chain is clearly traced on the major lines in this photograph." });
  return beats;
}

// Short finger names for animation captions (the analysis names run
// long: "Jupiter (index)" etc.).
const SHORT_FINGER = ["Index", "Middle", "Ring", "Little"];

// The finger chart built ONLY from what the scan detected: each
// finger takes its detected tip shape, and knot rings appear only on
// fingers whose joints the scan found marked. Open at the base, like
// every other finger chart, so the fingers read as attached.
function detectedFingersSVG(a: PalmAnalysis) {
  let fingers = "";
  FING_SLOTS.forEach((s, i) => {
    const [cx, w, base, len] = s;
    const prof = a.fingerProfiles[i];
    const tip = prof ? prof.tip : "square";
    fingers += `<path class="outline" d="${fingPathP(cx, w, base, len, tip, false)}"/>`;
    [0.38, 0.66].forEach((f) => {
      const y = Math.round(base - len * f), hw = w * 0.36;
      fingers += `<path d="M${cx - hw} ${y} Q${cx} ${y + 2} ${cx + hw} ${y}" fill="none" stroke="var(--line-strong)" stroke-width="1.3" stroke-linecap="round"/>`;
      if (prof && prof.knots !== "smooth joints") fingers += `<ellipse cx="${cx}" cy="${y}" rx="${Math.round(w * 0.68)}" ry="6" fill="none" stroke="var(--accent)" stroke-width="1.8"/>`;
    });
    fingers += `<path d="${fingPathP(cx, w, Math.round(base - len * 0.64), Math.round(len * 0.36), tip, false)}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"/>`;
  });
  const mounts = IL_MOUNTS.map((m) => `<circle class="mountdot" cx="${m[1]}" cy="${m[2]}" r="${m[3]}"/>`).join("");
  const rasc = IL_RASC.map((d) => `<path class="ln" d="${d}"/>`).join("");
  return `<svg class="palm-svg" viewBox="0 0 320 400" role="img" aria-label="Hand chart with the detected fingertip shapes"><path class="outline" d="${PALM_BODY_D}"/>${fingers}${TEXTURE}${mounts}${rasc}</svg>`;
}

// ---------- measuring (original fingerMeasureSVG; gx = cx - w/2 - 9) ----------
// Measuring: the caller supplies the labels to print — calibrated
// millimetres, the scan's measured proportions, or (scan/hero mode,
// nothing detected yet) the schematic illustration values. The chart
// takes the detected tip shapes when an analysis exists, so the gauge
// never redraws the fingers as square after the finger stage showed
// them detected.
function fingerMeasureSVG(labels: string[], tipsByFinger?: string[] | null) {
  const guides = FING_SLOTS.map((s, i) => {
    const [cx, w, base, len] = s, tip = base - len, gx = cx - w / 2 - 9;
    const tipShape = tipsByFinger ? (tipsByFinger[i] || "square") : "square";
    return `<g class="meas" data-f="${i}"><path class="meas-hl" d="${fingPathP(cx, w, base, len, tipShape, false)}" fill="none" stroke="var(--accent)" stroke-width="2.6" stroke-linecap="round"/><line class="guide" x1="${gx}" y1="${base}" x2="${gx}" y2="${tip}" stroke="var(--gold)" stroke-width="2" stroke-dasharray="${len}" stroke-dashoffset="${len}"/><line class="tick" x1="${gx - 5}" y1="${base}" x2="${gx + 5}" y2="${base}" stroke="var(--gold)" stroke-width="2"/><line class="tick" x1="${gx - 5}" y1="${tip}" x2="${gx + 5}" y2="${tip}" stroke="var(--gold)" stroke-width="2"/><text class="meas-num" x="${cx}" y="${Math.round((base + tip) / 2) + 4}" text-anchor="middle">${labels[i]}</text></g>`;
  }).join("");
  const base = tipsByFinger ? palmFingIllus({ tipsByFinger, lines: false }) : palmFingIllus({ tips: "square", lines: false });
  return base.replace("</svg>", guides + "</svg>");
}

// ---------- thumb on the palm (original palmThumbSVG) ----------
function palmThumbSVG(spec: { size?: string; balance?: string; flex?: string }) {
  const paths: Record<string, string> = {
    straight: "M113 191 C111 201 107 199 99 191 C86 177 68 161 52 159 C37 157 27 169 31 184 C36 202 56 220 78 242 C90 252 100 258 106 260 C100 240 104 214 113 191 Z",
    supple: "M113 191 C111 201 107 199 99 191 C86 176 66 158 48 152 C32 147 20 158 24 174 C28 194 48 218 66 236 C80 249 94 257 106 260 C100 240 104 214 113 191 Z",
    stiff: "M113 191 C111 201 107 199 99 191 C88 179 74 166 60 162 C46 158 34 166 36 182 C39 200 56 220 78 242 C90 252 100 258 106 260 C100 240 104 214 113 191 Z",
  };
  const sc = spec.size === "large" ? 1.13 : spec.size === "small" ? 0.85 : 1;
  const f = spec.balance === "will" ? 0.55 : spec.balance === "logic" ? 0.31 : 0.43;
  const px = Math.round(42 + 46 * f), py = Math.round(166 + 72 * f);
  const overlay = `<g transform="translate(100 232) scale(${sc}) translate(-100 -232)">`
    + `<path d="${paths[spec.flex || "straight"]}" fill="var(--accent)" fill-opacity="0.13" stroke="var(--accent)" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>`
    + `<path d="M${px - 19} ${py + 12} Q${px} ${py + 3} ${px + 19} ${py - 12}" fill="none" stroke="var(--gold)" stroke-width="2.2" stroke-linecap="round"/></g>`
    + `<text class="lbl" x="34" y="138" text-anchor="middle">Will</text>`
    + `<text class="lbl" x="140" y="252" text-anchor="middle">Logic</text>`;
  return palmFingIllus({ tips: "square", lines: false })
    .replace(/aria-label="[^"]*"/, `aria-label="The thumb on the palm, under examination — the segments for drive and clear thinking"`)
    .replace("</svg>", overlay + "</svg>");
}
function svgInner(svg: string) {
  return svg.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
}

// Mirror an assembled showcase SVG for a right hand: wrap the whole
// chart in the flip group, but give every <text> its own counter-flip
// (translate(2x 0) scale(-1 1)) so it lands at the mirrored position
// READING NORMALLY instead of backwards — text inside a scale(-1 1)
// group would otherwise render mirrored. All texts here are
// anchor=middle, so mirroring x alone keeps each label over the
// right feature. Texts stay inside their original groups, so CSS
// selectors like .meas.on .meas-num keep working.
function mirrorWrap(svg: string) {
  const wrapped = svg.replace(/<text\b[^>]*>[^<]*<\/text>/g, (m) => {
    const xMatch = m.match(/x="([\d.]+)"/);
    if (!xMatch || /transform=/.test(m)) return m;
    const x = Number(xMatch[1]);
    return m.replace(/<text\b/, `<text transform="translate(${2 * x} 0) scale(-1 1)"`);
  });
  const head = wrapped.match(/^<svg[^>]*>/)?.[0] ?? "<svg>";
  const inner = wrapped.replace(/^<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "");
  return `${head}<g transform="translate(320 0) scale(-1 1)">${inner}</g></svg>`;
}

// ---------- the persistent stage chart ----------
function stageChartSVG(analysis: PalmAnalysis | null, mirror: boolean) {
  const ruling = (() => {
    if (!analysis) return null;
    const p = analysis.mounts.find((m) => m.level === "prominent");
    return p ? p.name.toLowerCase() : null;
  })();
  let fingers = "";
  FING_SLOTS.forEach((s) => {
    const [cx, w, base, len] = s;
    // Open at the base: no bottom-edge stroke across the finger bases.
    fingers += `<path class="outline" d="${fingPathP(cx, w, base, len, "square", false)}"/>`;
    [0.38, 0.66].forEach((f) => {
      const y = Math.round(base - len * f), hw = w * 0.36;
      fingers += `<path d="M${cx - hw} ${y} Q${cx} ${y + 2} ${cx + hw} ${y}" fill="none" stroke="var(--line-strong)" stroke-width="1.3" stroke-linecap="round"/>`;
    });
  });
  const handGroup = `<g class="ra-el" data-step="hand"><path class="outline" d="${PALM_BODY_D}"/>${fingers}${TEXTURE}</g>`;
  const mountsGroup = `<g class="ra-el" data-step="mounts">${IL_MOUNTS.map((m) => `<circle class="ra-mount${ruling === m[0] ? " ruling" : ""}" data-step="mounts" cx="${m[1]}" cy="${m[2]}" r="${ruling === m[0] ? 11 : 8.5}" fill="${ruling === m[0] ? "var(--accent)" : "var(--gold)"}"/>`).join("")}</g>`;
  const rasc = `<g class="ra-el" data-step="hand">${IL_RASC.map((d) => `<path class="ln" d="${d}"/>`).join("")}</g>`;
  let lines = "";
  if (analysis) {
    const colors: Record<string, string> = { heart: "#a33", head: "#1e4d3a", life: "#a97f22", fate: "#3a5a8c", sun: "#b8860b", mercury: "#6a4a8c", girdle: "#8c4a6a", mars: "#8c6a3a" };
    for (const [id, segs] of Object.entries(analysis.traceNorm)) {
      for (const seg of segs) {
        lines += `<path class="ra-el ra-line" data-step="${id}" d="${seg.map((p, j) => `${j ? "L" : "M"}${(p[0] * 320).toFixed(1)} ${(p[1] * 400).toFixed(1)}`).join(" ")}" stroke="${colors[id] || "var(--line-strong)"}" stroke-width="${TRACE_WIDTHS[id] || 2.6}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
    }
  } else {
    lines = ["girdle", "heart", "head", "life", "mars", "fate", "sun", "mercury"].map((id) => `<path class="ra-el ra-line" data-step="${id}" d="${IL_LINES[id]}" stroke="var(--line-strong)" stroke-width="2.2" fill="none" stroke-linecap="round"/>`).join("");
  }
  const inner = `${handGroup}${mountsGroup}${rasc}${lines}`;
  const wrapped = mirror ? `<g transform="translate(320 0) scale(-1 1)">${inner}</g>` : inner;
  return `<svg class="palm-svg" viewBox="0 0 320 400" role="img" aria-label="A drawn chart of the hand — outline and fingers following the proportions the scan measured — with the traced lines laid on it">${wrapped}</svg>`;
}

// ---------- intro SVGs (new sequence, same fixed frame) ----------
function introPhoneSVG() {
  return `<svg class="palm-svg intro-svg" viewBox="0 0 320 400" role="img" aria-label="A phone taking a picture of a hand"><g transform="translate(105 200) scale(0.45) translate(-160 -200)">${svgInner(palmFingIllus({ tips: "square", lines: false }))}</g><g stroke="var(--gold)" stroke-width="2" stroke-linecap="round"><path d="M200 108 L200 118 M190 124 L196 124 M200 130 L200 140 M204 124 L210 124"/></g><text x="200" y="132" text-anchor="middle" font-size="22" fill="var(--gold)">✦</text><rect x="212" y="118" width="84" height="168" rx="16" fill="#1d2b24" stroke="var(--gold)" stroke-width="3"/><rect x="240" y="126" width="28" height="4" rx="2" fill="var(--gold)"/><rect x="222" y="136" width="64" height="104" rx="6" fill="rgba(255,253,244,.12)" stroke="var(--gold)" stroke-width="1.5"/><g fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linecap="round"><path d="M232 160 V146 H246 M262 146 H276 V160 M232 216 V230 H246 M262 230 H276 V216"/></g><circle cx="254" cy="188" r="16" fill="none" stroke="var(--accent)" stroke-width="2"/><circle cx="254" cy="188" r="3" fill="var(--accent)"/><circle cx="254" cy="258" r="9" fill="none" stroke="var(--gold)" stroke-width="2.5"/></svg>`;
}
function introLensSVG() {
  return `<svg class="palm-svg intro-svg" viewBox="0 0 320 400" role="img" aria-label="A camera lens"><circle cx="160" cy="200" r="128" fill="none" stroke="var(--gold)" stroke-width="4"/><circle cx="160" cy="200" r="104" fill="none" stroke="var(--gold)" stroke-width="2"/><circle cx="160" cy="200" r="78" fill="rgba(20,40,32,.12)" stroke="var(--accent)" stroke-width="2.5"/><path d="M160 122 L196 168 L196 232 L160 278 L124 232 L124 168 Z" fill="none" stroke="var(--accent)" stroke-width="2.5"/><circle cx="160" cy="200" r="30" fill="none" stroke="var(--gold)" stroke-width="2"/><circle cx="160" cy="200" r="10" fill="var(--gold)"/><rect x="268" y="186" width="18" height="28" rx="4" fill="none" stroke="var(--gold)" stroke-width="2"/></svg>`;
}
function introPalmInLensSVG(blurred: boolean) {
  const palm = `<g class="intro-palm" style="filter:blur(${blurred ? 12 : 0}px);opacity:${blurred ? 0.35 : 1};transition:filter .8s ease,opacity .8s ease,transform .8s ease" transform="translate(160 200) scale(0.52) translate(-160 -200)">${svgInner(palmFingIllus({ tips: "square", lines: false }))}</g>`;
  return `<svg class="palm-svg intro-svg" viewBox="0 0 320 400" role="img" aria-label="A palm coming into focus inside a camera lens"><circle cx="160" cy="200" r="128" fill="none" stroke="var(--gold)" stroke-width="4"/><circle cx="160" cy="200" r="104" fill="rgba(255,253,244,.35)" stroke="var(--gold)" stroke-width="1.5"/>${palm}</svg>`;
}
function introZoomSVG() {
  return `<svg class="palm-svg intro-svg intro-zoom" viewBox="0 0 320 400" role="img" aria-label="The palm, zooming into full focus">${svgInner(palmFingIllus({ tips: "square" }))}</svg>`;
}

// ---------- driver component ----------
export type FaithfulMode = "scan" | "reading" | "hero";

export default function FaithfulAnimation({ mode, analysis, onDone, onPhase, startFinished }: { mode: FaithfulMode; analysis?: PalmAnalysis | null; onDone?: () => void; onPhase?: (phase: string) => void; startFinished?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const showRef = useRef<HTMLDivElement>(null);
  const showArtRef = useRef<HTMLDivElement>(null);
  // Second show layer for true crossfades: the next beat renders into
  // the hidden layer while the current layer is still visible, then
  // both fade in opposite directions — the frame is never empty.
  const showArtAltRef = useRef<HTMLDivElement>(null);
  const activeLayerRef = useRef(0);
  const tokenRef = useRef(0);
  const showStampRef = useRef(0);
  const inViewRef = useRef(true);
  // onDone fires once when a non-hero pass finishes, so the host page
  // can open the details tabs page. Held in a ref so the animation
  // effect's deps never restart the pass when the callback identity
  // changes; the guard resets on remount (replay), never mid-pass.
  const onDoneRef = useRef(onDone);
  const doneFiredRef = useRef(false);
  const onPhaseRef = useRef(onPhase);
  useEffect(() => { onDoneRef.current = onDone; onPhaseRef.current = onPhase; });
  const [stepText, setStepText] = useState("");
  const [badgeText, setBadgeText] = useState("");
  const [done, setDone] = useState(false);
  const [runId, setRunId] = useState(0);

  const a = analysis ?? null;
  // Right-hand flip (original: the chart is built thumb-left, so for
  // a right hand the whole assembled chart is mirrored at render
  // time and the thumb stands on the right; left hands as before).
  const mirror = a ? a.handSide === "right" : false;
  const keepEl: ElementName | null = a ? a.element : null;
  const endText =
    mode === "hero"
      ? "The hand, read in order — photograph yours below to begin."
      : "The hand, read in order — each step is taken up in the sections below.";
  const thumbSpec = (() => {
    if (!a) return { size: null as string | null, balance: null as string | null, flex: null as string | null };
    const size = a.thumb.size === "large" ? "large" : a.thumb.size === "small" ? "small" : "average";
    /* Back-photo segments, when present, decide the balance exactly;
       otherwise fall back to the front-photo balance wording. */
    const bal = a.thumbSegments
      ? a.thumbSegments.willPct >= 55 ? "will" : a.thumbSegments.logicPct >= 55 ? "logic" : "equal"
      : /near equal/i.test(a.thumb.balance) ? "equal" : /Will longer/i.test(a.thumb.balance) ? "will" : /Logic longer/i.test(a.thumb.balance) ? "logic" : "equal";
    const flex = /not judged/i.test(a.thumb.flexibility) ? null : /supple/i.test(a.thumb.flexibility) ? "supple" : /stiff/i.test(a.thumb.flexibility) ? "stiff" : null;
    return { size, balance: bal, flex };
  })();
  const lineIds = (() => {
    const order = ["heart", "head", "life", "fate", "sun", "mercury"];
    if (!a) return order;
    return order.filter((id) => a.traceNorm[id]);
  })();

  useEffect(() => {
    if (mode === "hero" && frameRef.current && "IntersectionObserver" in window) {
      const obs = new IntersectionObserver((es) => { inViewRef.current = !es.length || es[0].isIntersecting; }, { threshold: 0.12 });
      obs.observe(frameRef.current);
      return () => obs.disconnect();
    }
  }, [mode]);

  useEffect(() => {
    const stage = stageRef.current, showBox = showRef.current, showArt = showArtRef.current, showArtAlt = showArtAltRef.current, frame = frameRef.current;
    if (!stage || !showBox || !showArt || !showArtAlt || !frame) return;
    let cancelled = false;
    const myToken = ++tokenRef.current;
    const alive = () => !cancelled && tokenRef.current === myToken && !!rootRef.current?.isConnected;
    // Waits tick on real elapsed time, with the original hero
    // force-break: after the requested pause + 3000ms it moves on,
    // so a throttled/hidden page can never freeze the sitting on an
    // empty frame. Hero waits also pause while off screen / hidden.
    const wait = (ms: number) => new Promise<void>((res) => {
      const t0 = Date.now();
      let left = ms, last = t0;
      const iv = setInterval(() => {
        const now = Date.now();
        if (mode !== "hero" || (inViewRef.current && !document.hidden)) left -= now - last;
        last = now;
        if (left <= 0 || now - t0 > ms + 3000) { clearInterval(iv); res(); }
      }, 100);
    });
    // Badge swaps are textContent-only: no opacity dip, no resize.
    const setCap = (step: string, detail: string) => {
      if (!alive()) return;
      setStepText(step || "");
      setBadgeText(detail || "");
    };
    const hideStage = (hide: boolean) => { if (stage) stage.style.display = hide ? "none" : ""; };
    const setPhase = (p: string) => { if (rootRef.current) rootRef.current.dataset.phase = p; onPhaseRef.current?.(p); };
    const stageEls = (sel: string) => Array.from(stage.querySelectorAll(sel)) as HTMLElement[];
    const finish = () => {
      setPhase("done");
      hideStage(false);
      stageEls(".ra-el").forEach((e) => e.classList.add("on"));
      setStepText("");
      setBadgeText(endText);
      setDone(true);
      // Detection finished: tell the host page (reading mode only —
      // hero loops forever and must never fire this; scan mode is
      // driven by analysis completion, not animation completion).
      // Fires once per mount; a remount (replay) gets a fresh guard.
      if (mode !== "hero" && !doneFiredRef.current) {
        doneFiredRef.current = true;
        onDoneRef.current?.();
      }
    };
    // Paint the hand chart at once — outline only, no lines yet —
    // never an invisible first frame — then rest on it before the
    // pass re-walks it.
    const settle = () => {
      stage.innerHTML = stageChartSVG(a, mirror);
      hideStage(false);
      stage.style.opacity = "1";
      if (showBox) showBox.hidden = true;
      showArt.innerHTML = "";
      showArtAlt.innerHTML = "";
      showArt.style.opacity = "1";
      showArtAlt.style.opacity = "0";
      activeLayerRef.current = 0;
      // Only the hand itself: the lines stay hidden until the lines
      // stage reads them, one by one.
      stageEls('.ra-el[data-step="hand"]').forEach((e) => e.classList.add("on"));
      setStepText("");
      setBadgeText(mode === "scan" ? "Tracing your palm — measuring the hand and following its creases." : endText);
      setDone(false);
    };
    settle();
    const reduce = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || (startFinished && mode !== "hero")) { finish(); return () => { cancelled = true; }; }

    let themeStamp = 0;
    const setTheme = (name: string) => {
      if (!frame) return;
      const layers = Array.from(frame.querySelectorAll(".anim-bg")) as HTMLElement[];
      if (!layers.length) return;
      const off = layers.find((l) => !l.classList.contains("on")) || layers[0];
      off.setAttribute("data-el", name);
      if ((off as HTMLElement).dataset.scene !== name) {
        (off as HTMLElement).dataset.scene = name;
        const old = off.querySelector(".elscene");
        if (old) old.remove();
        off.insertAdjacentHTML("beforeend", elSceneSVG(name));
      }
      layers.forEach((l) => l.classList.toggle("on", l === off));
      frame.classList.add("themed");
    };

    const showOn = (html: string) => {
      /* Crossfade in: the stage fades out (its opacity transition is
         in globals.css) and is hidden once faded; the showcase fades
         in on the show box's own .5s transition. Double rAF so the
         faded-out state paints before the fade-in starts. A fresh
         showcase always starts on layer 0 with the alternate layer
         cleared, so no stale frame can flash through. */
      const stamp = ++showStampRef.current;
      stage.style.opacity = "0";
      setTimeout(() => { if (stamp === showStampRef.current) hideStage(true); }, 400);
      showBox.hidden = false;
      showBox.style.opacity = "0";
      showArt.innerHTML = html;
      showArt.style.opacity = "1";
      showArtAlt.innerHTML = "";
      showArtAlt.style.opacity = "0";
      activeLayerRef.current = 0;
      requestAnimationFrame(() => requestAnimationFrame(() => { showBox.style.opacity = "1"; }));
    };
    const showOff = () => {
      /* Crossfade out: the stage fades back in beneath the fading
         show box, which unmounts only after its fade completes —
         the outgoing showcase is never cut off mid-fade. */
      const stamp = ++showStampRef.current;
      showBox.style.opacity = "0";
      showArt.style.opacity = "0";
      showArtAlt.style.opacity = "0";
      hideStage(false);
      requestAnimationFrame(() => requestAnimationFrame(() => { stage.style.opacity = "1"; }));
      setTimeout(() => {
        if (stamp === showStampRef.current && alive()) {
          showBox.hidden = true;
          showArt.innerHTML = "";
          showArtAlt.innerHTML = "";
          showArt.style.opacity = "1";
          showArtAlt.style.opacity = "0";
          activeLayerRef.current = 0;
        }
      }, 520);
    };
    const swapShow = async (html: string) => {
      /* True crossfade between beats: the new beat renders into the
         hidden layer while the current layer is still visible, then
         both layers fade in opposite directions at once — the frame
         is never empty, so there is no blank-frame flash. (The old
         sequential fade-out, swap, fade-in left the frame on the bare
         themed background between beats, and the first beat cut the
         stage chart away instantly — that was the thumb-stage flash.)
         If the box is currently hidden, fall back to showOn, which
         crossfades against the fading stage chart instead. */
      if (showBox.hidden) { showOn(html); return true; }
      showStampRef.current++;
      const from = activeLayerRef.current === 0 ? showArt : showArtAlt;
      const to = activeLayerRef.current === 0 ? showArtAlt : showArt;
      to.innerHTML = html;
      to.style.opacity = "0";
      void to.offsetWidth; // commit the hidden state before fading
      from.style.opacity = "0";
      to.style.opacity = "1";
      await wait(520);
      if (!alive()) return false;
      from.innerHTML = "";
      activeLayerRef.current = activeLayerRef.current === 0 ? 1 : 0;
      return true;
    };

    // Mirror every showcase chart for a right hand, so the thumb
    // stands on the RIGHT on every slide — the stage chart already
    // mirrors, but the showcase builders (types, fingers, marks,
    // measure, thumb, intro palm) did not, which is why the thumb
    // flipped sides between slides. Left hands and hero mode pass
    // through unchanged.
    const M = (s: string) => (mirror ? mirrorWrap(s) : s);

    const playTypes = async (perMs: number) => {
      showOn(M(typeMorphSVG()));
      const els = {
        g: showArt.querySelector(".tm-g") as Element,
        ol: showArt.querySelector(".tm-outline") as Element,
        ln: showArt.querySelector(".tm-lines") as Element,
      };
      if (!els.g || !els.ol || !els.ln) return;
      const stamp = ++themeStamp;
      void stamp;
      const states = TYPE_MORPHS.map((t) => ({ ...t, tpl: IL_OUT[t.out], nums: morphNums(IL_OUT[t.out]) }));
      let cur = states[0];
      els.ol.setAttribute("d", cur.tpl);
      els.g.setAttribute("transform", `translate(160 0) scale(${cur.xs} 1) translate(-160 0)`);
      els.ln.setAttribute("transform", `translate(0 ${cur.linesY})`);
      try {
        if (a) {
          // Detected hand: morph straight to the detected type — no
          // tour through all four elemental forms.
          const target = states.find((s) => s.el === a.element) || states[0];
          setTheme(target.el);
          if (target !== cur) { await morphTo(alive, els, cur, target, 520); if (!alive()) return; cur = target; }
          setCap("Detecting the hand type", target.cap + ".");
          await wait(perMs);
        } else {
          for (let i = 0; i < states.length; i++) {
            if (!alive()) return;
            const st = states[i];
            setTheme(st.el);
            if (i > 0) { await morphTo(alive, els, cur, st, 520); if (!alive()) return; cur = st; }
            setCap("Detecting the hand type", st.cap + ".");
            if (!alive()) return;
            await wait(perMs);
          }
        }
      } finally {
        if (!alive()) { frame.classList.remove("themed"); }
        else if (keepEl) setTheme(keepEl);
      }
      showOff();
    };

    const playFingers = async (perMs: number) => {
      if (a) {
        // Detected hand: one chart with the detected tip shapes and
        // the detected joint states — no tour through all seven
        // finger states. Two caption beats on the same chart: the
        // tips, then the joints.
        showOn(M(detectedFingersSVG(a)));
        const prof = (i: number) => a.fingerProfiles[i] || { tip: "square", knots: "smooth joints" };
        const tipWord = (t: string) => (t === "conical" ? "conic" : t);
        setCap("Reading the finger types", "Fingertips — " + FING_SLOTS.map((_, i) => `${SHORT_FINGER[i]} ${tipWord(prof(i).tip)}`).join(" · ") + ".");
        await wait(perMs);
        if (!alive()) return;
        setCap("Reading the finger types", "Joints — " + FING_SLOTS.map((_, i) => `${SHORT_FINGER[i]}: ${prof(i).knots}`).join("; ") + ".");
        await wait(perMs);
        showOff();
        return;
      }
      const keys: Array<[string, string]> = [
        ["sc-tips-pointed", "Pointed fingertips"], ["sc-tips-conic", "Conic fingertips"],
        ["sc-tips-square", "Square fingertips"], ["sc-tips-spatulate", "Spatulate fingertips"],
        ["sc-tips-mixed", "Mixed fingertips"], ["sc-joints-knotty", "Knotty joints"],
        ["sc-joints-smooth", "Smooth joints"],
      ];
      const states = keys.map(([k, cap]) => fingerState(k, cap));
      showOn(M(fingerMorphSVG(states[0])));
      const els = {
        fings: Array.from(showArt.querySelectorAll(".fm-fing")) as Element[],
        accs: Array.from(showArt.querySelectorAll(".fm-acc")) as Element[],
        accG: showArt.querySelector(".fm-accs") as Element,
        knotG: showArt.querySelector(".fm-knots") as Element,
        creases: Array.from(showArt.querySelectorAll(".fm-crease")) as Element[],
      };
      if (!els.fings.length || !els.accG || !els.knotG) return;
      let cur = states[0];
      for (let i = 0; i < states.length; i++) {
        if (!alive()) return;
        const st = states[i];
        if (i > 0) { await morphFingersTo(alive, els, cur, st, 520); if (!alive()) return; cur = st; }
        setCap("Reading the finger types", st.cap + ".");
        if (!alive()) return;
        await wait(perMs);
      }
      showOff();
    };

    const playMarks = async (perMs: number) => {
      // Detected hand: only the marks the scan actually traced (or a
      // single passed-over beat); showcase modes cycle MARK_SPOTS.
      const beats: MarkBeat[] = a
        ? detectedMarkBeats(a)
        : Object.keys(MARK_SPOTS).map((k) => ({ key: k, hl: MARK_SPOTS[k].hl, glyph: MARK_SPOTS[k].glyph(), cap: MARK_SPOTS[k].cap }));
      showOn(M(marksPalmSVG(beats)));
      const markEls: Record<string, HTMLElement> = {};
      const lineEls: Record<string, HTMLElement> = {};
      showArt.querySelectorAll(".dm-mark").forEach((g) => { markEls[(g as HTMLElement).getAttribute("data-mark") || ""] = g as HTMLElement; });
      showArt.querySelectorAll(".dm-line").forEach((p) => { const id = (p as HTMLElement).getAttribute("data-line"); if (id) lineEls[id] = p as HTMLElement; });
      let prev: string | null = null;
      for (const beat of beats) {
        if (!alive()) return;
        const key = beat.key;
        if (prev && markEls[prev]) { markEls[prev].style.opacity = "0"; markEls[prev].style.transform = "scale(.65)"; }
        Object.keys(lineEls).forEach((id) => lineEls[id].classList.toggle("hl", beat.hl.indexOf(id) >= 0));
        if (markEls[key]) { markEls[key].style.opacity = "1"; markEls[key].style.transform = "scale(1)"; }
        prev = key;
        setCap("Finding the subtle details", a ? beat.cap : beat.cap + ".");
        if (!alive()) return;
        await wait(perMs);
      }
      showOff();
    };

    const playMeasure = async (perMs: number) => {
      // Measured values only: calibrated millimetres when a quarter
      // was detected, otherwise the scan's measured proportions
      // (finger length as a share of palm length). Nothing detected
      // yet (scan/hero) keeps the schematic illustration values.
      const calibrated = !!(a && a.fingerMM);
      const vals = calibrated ? a!.fingerMM!.map((v) => Math.round(v)) : null;
      const props = !calibrated && a && a.geometry?.fingerLenV ? a.geometry.fingerLenV : null;
      const labels = FING_SLOTS.map((s, i) => {
        if (calibrated) return `${vals![i]} mm`;
        if (props && isFinite(props[i])) return `${props[i].toFixed(2)}× palm`;
        return `${Math.round(FING_SLOTS[i][3] * 90 / 113)} mm`;
      });
      const tips = a ? a.fingerProfiles.map((f) => f.tip) : null;
      showOn(M(fingerMeasureSVG(labels, tips)));
      const groups = Array.from(showArt.querySelectorAll(".meas")) as HTMLElement[];
      for (let i = 0; i < groups.length; i++) {
        if (!alive()) return;
        groups[i].classList.add("on");
        // Longest/shortest from the same measured values — never
        // assumed from the illustration's slot lengths.
        const src = calibrated ? vals! : props || null;
        let note = "";
        if (src) {
          const mx = Math.max(...src), mn = Math.min(...src);
          note = src[i] === mx ? " — the longest of the four" : src[i] === mn ? " — the shortest of the four" : "";
        } else {
          note = i === 1 ? " — the longest of the four" : i === 3 ? " — the shortest of the four" : "";
        }
        const valText = calibrated ? `${vals![i]} mm` : props && isFinite(props[i]) ? `${props[i].toFixed(2)} of palm length` : labels[i];
        setCap("Measuring the fingers", MEAS_NAMES[i] + ": " + valText + note + ".");
        if (!alive()) return;
        await wait(perMs);
      }
      if (!alive()) return;
      await wait(350);
      showOff();
    };

    const playThumb = async (perMs: number) => {
      const t = thumbSpec;
      const size = t.size || "average", balance = t.balance || "equal", flex = t.flex || null;
      const known = !!t.size && !!a;
      const sizeName = ({ large: "a large thumb", small: "a small thumb", average: "a thumb of average build" } as Record<string, string>)[size];
      const balName = ({ will: "Will longer than Logic", logic: "Logic longer than Will", equal: "Will and Logic in balance" } as Record<string, string>)[balance];
      const balLow = balName.charAt(0).toLowerCase() + balName.slice(1);
      const beats: Array<{ svg: string; step: string; cap: string }> = [
        { svg: palmThumbSVG({ size, balance: "equal" }), step: "Reading the thumb", cap: known ? `Its size: ${sizeName}.` : "Its size, measured against the hand." },
        { svg: palmThumbSVG({ size, balance }), step: "Reading the thumb", cap: known ? `Its balance: ${balLow}.` : "Its balance: the phalange of Will against the phalange of Logic." },
      ];
      if (flex) {
        beats.push({ svg: palmThumbSVG({ size, balance, flex }), step: "Reading the thumb", cap: `Its flexibility: ${flex === "supple" ? "a supple, back-bending joint" : "a stiff, unbending joint"}.` });
      } else if (a) {
        // Detected hand, flexibility unjudgeable from a photograph:
        // pass it over with one honest beat — never show both the
        // supple and stiff versions as if either were detected.
        beats.push({ svg: palmThumbSVG({ size, balance, flex: "straight" }), step: "Reading the thumb", cap: "Its flexibility: a still photograph cannot judge it, so it is passed over." });
      } else {
        beats.push({ svg: palmThumbSVG({ size, balance, flex: "supple" }), step: "Reading the thumb", cap: "Its flexibility: supple, the joint bending back…" });
        beats.push({ svg: palmThumbSVG({ size, balance, flex: "stiff" }), step: "Reading the thumb", cap: "…or stiff — a still photograph cannot judge it, so it is passed over." });
      }
      beats.push({
        svg: palmThumbSVG({ size, balance, flex: flex || "straight" }),
        step: "The thumb, read",
        cap: known ? `${sizeName.charAt(0).toUpperCase() + sizeName.slice(1)}, ${balLow}${flex ? (flex === "supple" ? ", supple in the joint" : ", stiff in the joint") : ""}.` : "Size, balance and set, weighed before a single line is read.",
      });
      for (let bi = 0; bi < beats.length; bi++) {
        const b = beats[bi];
        if (!alive()) return;
        // First beat crossfades in from the stage chart (showOn);
        // later beats crossfade layer-to-layer (swapShow). Mirrored
        // for a right hand, like every other slide.
        if (bi === 0) showOn(M(b.svg));
        else if (!(await swapShow(M(b.svg)))) return;
        setCap(b.step, b.cap);
        if (!alive()) return;
        await wait(perMs);
      }
      showOff();
    };

    // New INTRO: a phone photographing the hand -> camera lens ->
    // palm fading in blurred inside the lens and sharpening ->
    // palm zooming into full focus -> the reading stages begin.
    const playIntro = async () => {
      setPhase("intro");
      showOn(M(introPhoneSVG()));
      setCap("A photograph of the hand", "The sitting starts with a photograph — a phone capturing the hand.");
      await wait(1100);
      if (!alive()) return;
      if (!(await swapShow(introLensSVG()))) return;
      setCap("Through the lens", "The lens finds the palm.");
      await wait(850);
      if (!alive()) return;
      if (!(await swapShow(M(introPalmInLensSVG(true))))) return;
      setCap("The palm comes into focus", "The palm fades in blurred inside the lens — then sharpens into focus.");
      await wait(120);
      if (!alive()) return;
      const palmLayer = activeLayerRef.current === 0 ? showArt : showArtAlt;
      const palmEl = palmLayer.querySelector(".intro-palm") as HTMLElement | null;
      if (palmEl) { palmEl.style.filter = "blur(0px)"; palmEl.style.opacity = "1"; }
      await wait(850);
      if (!alive()) return;
      if (!(await swapShow(M(introZoomSVG())))) return;
      setCap("The palm, in focus", "Close now, every line clear — and the reading begins.");
      await wait(900);
      if (!alive()) return;
      showOff();
    };

    const run = async () => {
      // The hand chart rests visibly 600ms before each pass
      // re-walks it (settle() already painted it on load).
      await wait(600);
      if (!alive()) return;
      setDone(false);
      setPhase("");
      stageEls(".ra-el").forEach((e) => e.classList.remove("on"));
      // The camera intro (phone -> lens -> palm in focus) plays
      // only in the homepage hero loop. The reading and scan
      // animations start with the palm itself (Adam, 2026-11-07).
      if (mode === "hero") { await playIntro(); if (!alive()) return; }
      const perType = mode === "hero" ? 560 : 460;
      const perFinger = mode === "hero" ? 520 : 460;
      const perMark = mode === "hero" ? 520 : 460;
      setPhase("types");
      await playTypes(perType);
      if (!alive()) return;
      // The hand itself.
      setPhase("hand");
      hideStage(false);
      stageEls('.ra-el[data-step="hand"]').forEach((e) => e.classList.add("on"));
      setCap("Detecting the hand type", a ? `Yours is ${a.handType}.` : "The hand itself: its shape sets the temperament.");
      await wait(mode === "hero" ? 1600 : 1500);
      if (!alive()) return;
      setPhase("mounts");
      stageEls('.ra-el[data-step="mounts"]').forEach((e) => e.classList.add("on"));
      setCap("The mounts", a ? `The mounts, weighed one against another — ${a.mounts.map((m) => `${m.name} ${m.level}`).join(", ")}.` : "The pads beneath the fingers, weighed one against another.");
      await wait(mode === "hero" ? 1600 : 1500);
      if (!alive()) return;
      setPhase("thumb");
      await playThumb(mode === "hero" ? 620 : 620);
      if (!alive()) return;
      // Finger type comes before measuring, in the detection order:
      // palm type, finger type, finger lengths, then lines and details.
      setPhase("fingers");
      await playFingers(perFinger);
      if (!alive()) return;
      setPhase("measure");
      await playMeasure(mode === "hero" ? 800 : 720);
      if (!alive()) return;
      // Lines, one by one, on the one persistent stage chart.
      for (const id of lineIds) {
        if (!alive()) return;
        setPhase("lines");
        hideStage(false);
        stageEls(`.ra-el[data-step="${id}"]`).forEach((e) => e.classList.add("on"));
        setCap("Locating the lines", `The ${id.charAt(0).toUpperCase() + id.slice(1)} line: ${LINE_THEMES[id] || "traced as the scan found it"}.`);
        await wait(mode === "hero" ? 1250 : 1150);
      }
      if (!alive()) return;
      setPhase("details");
      hideStage(false);
      ["sun", "mercury", "girdle", "mars"].forEach((id) => stageEls(`.ra-el[data-step="${id}"]`).forEach((e) => e.classList.add("on")));
      // Detected hand: name only the minor lines actually traced — or
      // pass them over honestly when none is traced.
      const tracedMinors = a ? ["sun", "mercury", "girdle", "mars"].filter((id) => a.traceNorm[id]) : [];
      const detailsCap = mode === "hero"
        ? "The minor lines: the Sun and Mercury lines, the Girdle of Venus, the union lines and the bracelets."
        : a
          ? (tracedMinors.length
            ? `The minor lines traced here: ${tracedMinors.map((id) => id.charAt(0).toUpperCase() + id.slice(1)).join(", ")}.`
            : "No minor line is clearly traced in this photograph — so they are passed over.")
          : "The minor lines and the small markings.";
      setCap("Finding the subtle details", detailsCap);
      await wait(mode === "hero" ? 1500 : 1200);
      if (!alive()) return;
      await playMarks(perMark);
      if (!alive()) return;
      finish();
      if (mode === "hero") {
        await wait(4200);
        if (!alive()) return;
        settle();
        run();
      }
    };
    run();
    return () => { cancelled = true; tokenRef.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, mode, a?.handType ?? null, a?.handSide ?? null]);

  return (
    <div className="reading-anim" ref={rootRef}>
      <span dangerouslySetInnerHTML={{ __html: PALM_DEFS }} />
      <div className="ra-frame" ref={frameRef}>
        <p className="anim-step" aria-hidden="true">{done ? "" : stepText}</p>
        <div className="anim-bgs" aria-hidden="true">
          <div className="anim-bg"><span /><span /><span /></div>
          <div className="anim-bg"><span /><span /><span /></div>
        </div>
        <div className="ra-stage" ref={stageRef} />
        <div className="ra-show" ref={showRef} hidden><div className="ra-show-art" ref={showArtRef} /><div className="ra-show-art ra-show-art-alt" ref={showArtAltRef} /></div>
      </div>
      <p className="anim-badge" aria-live="polite">{badgeText}</p>
      {done && mode !== "hero" && mode !== "scan" && (
        <button type="button" className="ra-replay" onClick={() => { setDone(false); setRunId((r) => r + 1); }}>
          Replay the reading of the palm
        </button>
      )}
    </div>
  );
}
