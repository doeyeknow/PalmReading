"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { PhotoOverlayGeometry, ServerReading } from "../lib/palm/types";
import { fetchFullVideoShareUrl, uploadShareSnapshot } from "../lib/palm/api";
import { generateBasicReport, generateFullReport } from "../lib/palm/reportGen";
import { buildVideoScript, narrationSeconds, type VideoScene } from "../lib/palm/videoScript";
import { LINE_COLORS, OUTLINE } from "./PalmChart";

/** The reading as a video (Adam, 2026-11-30): an intro of a
 *  hand being scanned, the reader's own hand outlined, then
 *  the type, the fingers and tips, and the lines and signs —
 *  each part lighting up while the fortune-teller voice talks
 *  about it — and an outro that sends viewers to scan their
 *  own hand. Plays in the page and records to a shareable
 *  WebM with captions burned in; the voice is baked into the
 *  download when the voice service is configured
 *  (/api/voice), and spoken by the device otherwise. */

const W = 720;
const H = 1280;
const INTRO_SRC = "/video/intro-scan.mp4";
const INTRO_SECONDS = 5;
const GOLD = "#d3ab4a";
const FINGERS: Array<[number, number]> = [[131, 100], [171, 92], [209, 96], [241, 124]];
const TIPS: Array<[number, number]> = [[133, 50], [173, 42], [211, 46], [243, 90]];

function fortuneVoice(): SpeechSynthesisVoice | null {
  try {
    const vs = window.speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
    if (!vs.length) return null;
    const want = ["google uk english female", "sonia", "samantha", "kiera", "moira", "tessa", "karen", "female", "zira", "aria"];
    for (const w of want) {
      const hit = vs.find((v) => v.name.toLowerCase().includes(w));
      if (hit) return hit;
    }
    return vs[0];
  } catch { return null; }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) { lines.push(line); line = word; }
    else line = trial;
  }
  if (line) lines.push(line);
  return lines;
}

/** The reader's real hand silhouette from the scan mask:
 *  small threshold holes are filled, then the outer
 *  boundary is walked edge by edge with the hand always on
 *  the right and smoothed, so the outline follows the
 *  hand — fingers, thumb and all (Adam, 2026-12-01: the
 *  outline was a squiggle in the palm, not the hand).
 *  Returned in photo-normalised coordinates, the same
 *  mapping the photo view uses. */
function maskContour(geometry: PhotoOverlayGeometry): Array<[number, number]> {
  const mask = geometry.handMask;
  if (!mask || !mask.runs.length) return [];
  const { w, h } = mask;
  const grid = new Uint8Array(w * h);
  for (let i = 0; i + 2 < mask.runs.length; i += 3) {
    const y = mask.runs[i];
    if (y < 0 || y >= h) continue;
    for (let x = Math.max(0, mask.runs[i + 1]); x <= Math.min(w - 1, mask.runs[i + 2]); x++) grid[y * w + x] = 1;
  }
  // Fill only small holes (skin the threshold missed).
  // Large enclosed pockets — the gaps between fingers that
  // touch the frame edge — stay open, so the outline keeps
  // the finger separations (Adam, 2026-12-01: the outline
  // was a squiggle in the palm, not the hand).
  {
    const seen = new Uint8Array(w * h);
    const maxHole = Math.max(30, Math.floor(w * h * 0.008));
    for (let s = 0; s < w * h; s++) {
      if (grid[s] || seen[s]) continue;
      const comp: number[] = [];
      let touchesBorder = false;
      const stack = [s];
      seen[s] = 1;
      while (stack.length) {
        const q = stack.pop()!;
        comp.push(q);
        const x = q % w, y = Math.floor(q / w);
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touchesBorder = true;
        if (x > 0 && !grid[q - 1] && !seen[q - 1]) { seen[q - 1] = 1; stack.push(q - 1); }
        if (x < w - 1 && !grid[q + 1] && !seen[q + 1]) { seen[q + 1] = 1; stack.push(q + 1); }
        if (y > 0 && !grid[q - w] && !seen[q - w]) { seen[q - w] = 1; stack.push(q - w); }
        if (y < h - 1 && !grid[q + w] && !seen[q + w]) { seen[q + w] = 1; stack.push(q + w); }
      }
      if (!touchesBorder && comp.length <= maxHole) {
        for (const q of comp) grid[q] = 1;
      }
    }
  }
  // Trace the outer boundary by walking the grid edges
  // with the hand always on the right (crack following).
  // This always yields the hand's true outer contour in
  // order — no segment chaining to go wrong.
  const fg = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && grid[y * w + x] === 1;
  let sx = -1, sy = -1;
  outer: for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (fg(x, y)) { sx = x; sy = y; break outer; }
    }
  }
  if (sx < 0) return [];
  type Pt = [number, number];
  // Directions: 0=E, 1=S, 2=W, 3=N. Right/left cells of an
  // edge leaving vertex (vx,vy) in each direction.
  const DIRS: Array<[number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  const rightCell = (vx: number, vy: number, d: number): [number, number] =>
    d === 0 ? [vx, vy] : d === 1 ? [vx - 1, vy] : d === 2 ? [vx - 1, vy - 1] : [vx, vy - 1];
  const leftCell = (vx: number, vy: number, d: number): [number, number] =>
    d === 0 ? [vx, vy - 1] : d === 1 ? [vx, vy] : d === 2 ? [vx - 1, vy] : [vx - 1, vy - 1];
  const isEdge = (vx: number, vy: number, d: number) => {
    const [rx, ry] = rightCell(vx, vy, d);
    const [lx, ly] = leftCell(vx, vy, d);
    return fg(rx, ry) && !fg(lx, ly);
  };
  const boundary: Pt[] = [[sx, sy]];
  let vx = sx, vy = sy, dir = 0;
  const maxSteps = 4 * w * h + 16;
  for (let step = 0; step < maxSteps; step++) {
    // Prefer turning right, then straight, then left,
    // then back — keeps the hand on the right throughout.
    let nd = -1;
    for (const cand of [(dir + 1) % 4, dir, (dir + 3) % 4, (dir + 2) % 4]) {
      if (isEdge(vx, vy, cand)) { nd = cand; break; }
    }
    if (nd < 0) break;
    // Back at the start vertex about to retake the first
    // edge: the loop is closed.
    if (step > 0 && vx === sx && vy === sy && nd === 0) break;
    vx += DIRS[nd][0];
    vy += DIRS[nd][1];
    dir = nd;
    boundary.push([vx, vy]);
  }
  if (boundary.length < 12) return [];
  // Smooth the stair-steps with two Chaikin passes, then
  // decimate so the stroke stays light.
  let smooth: Pt[] = boundary.map(([x, y]) => [x - 0.5, y - 0.5] as Pt);
  for (let pass = 0; pass < 2; pass++) {
    const next: Pt[] = [];
    for (let i = 0; i < smooth.length; i++) {
      const [x1, y1] = smooth[i];
      const [x2, y2] = smooth[(i + 1) % smooth.length];
      next.push([x1 * 0.75 + x2 * 0.25, y1 * 0.75 + y2 * 0.25]);
      next.push([x1 * 0.25 + x2 * 0.75, y1 * 0.25 + y2 * 0.75]);
    }
    smooth = next;
  }
  const kept: Pt[] = [smooth[0]];
  for (let i = 1; i < smooth.length; i++) {
    const [lx, ly] = kept[kept.length - 1];
    if (Math.hypot(smooth[i][0] - lx, smooth[i][1] - ly) >= 1.1) kept.push(smooth[i]);
  }
  if (kept.length < 12) return [];
  const rot = geometry.rotAngle || 0;
  const toPhoto = (mx: number, my: number): [number, number] => {
    let px = ((mx + 0.5) / w) * Math.max(1, geometry.imageWidth - 1);
    let py = ((my + 0.5) / h) * Math.max(1, geometry.imageHeight - 1);
    if (rot) {
      const cxp = geometry.imageWidth / 2, cyp = geometry.imageHeight / 2;
      const dx = px - cxp, dy = py - cyp;
      const cos = Math.cos(-rot), sin = Math.sin(-rot);
      px = cxp + dx * cos - dy * sin;
      py = cyp + dx * sin + dy * cos;
    }
    const sx = px / Math.max(1, geometry.imageWidth - 1);
    const sy = py / Math.max(1, geometry.imageHeight - 1);
    return [geometry.flipH ? 1 - sx : sx, geometry.flipV ? 1 - sy : sy];
  };
  return kept.map(([x, y]) => toPhoto(x, y));
}

/** Stroke a closed outline as a smooth curve (quadratic
 *  through midpoints), drawing only the first `frac` of its
 *  length so the outline can trace itself on. */
function strokeSmoothOutline(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, frac: number) {
  if (pts.length < 3) return;
  const n = pts.length;
  const lens: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % n];
    const l = Math.hypot(x2 - x1, y2 - y1);
    lens.push(l);
    total += l;
  }
  let budget = total * Math.min(1, Math.max(0, frac));
  const draw: Array<[number, number]> = [pts[0]];
  for (let i = 0; i < n && budget > 0; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % n];
    if (lens[i] <= budget) {
      draw.push([x2, y2]);
      budget -= lens[i];
    } else {
      const t = lens[i] ? budget / lens[i] : 0;
      draw.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]);
      budget = 0;
    }
  }
  if (draw.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(draw[0][0], draw[0][1]);
  for (let i = 1; i < draw.length - 1; i++) {
    const mx = (draw[i][0] + draw[i + 1][0]) / 2;
    const my = (draw[i][1] + draw[i + 1][1]) / 2;
    ctx.quadraticCurveTo(draw[i][0], draw[i][1], mx, my);
  }
  ctx.lineTo(draw[draw.length - 1][0], draw[draw.length - 1][1]);
  ctx.stroke();
}

interface DrawOpts {
  mirror: boolean;
  skinTone: { base: string; light: string; dark: string } | null;
  traces: Record<string, Array<Array<[number, number]>>>;
  highlight: string;
  progress: number;
  pulse: number;
}

function drawHand(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, o: DrawOpts) {
  ctx.save();
  ctx.translate(x + (o.mirror ? 320 * scale : 0), y);
  ctx.scale(o.mirror ? -scale : scale, scale);
  const path = new Path2D(OUTLINE);
  const grad = ctx.createLinearGradient(0, 0, 0, 400);
  grad.addColorStop(0, o.skinTone?.light || "#f9e2bd");
  grad.addColorStop(0.5, o.skinTone?.base || "#eec194");
  grad.addColorStop(1, o.skinTone?.dark || "#cf925f");
  ctx.fillStyle = grad;
  ctx.fill(path);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = "rgba(90,55,20,.55)";
  ctx.stroke(path);
  ctx.save();
  ctx.clip(path);
  for (const [id, segs] of Object.entries(o.traces)) {
    const active = o.highlight === id;
    ctx.strokeStyle = LINE_COLORS[id] || "#173f31";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const seg of segs) {
      if (seg.length < 2) continue;
      ctx.globalAlpha = o.highlight && o.highlight !== "whole" && !active ? 0.4 : 0.92;
      ctx.lineWidth = active ? 6 : 3.2;
      if (active) { ctx.shadowColor = LINE_COLORS[id] || GOLD; ctx.shadowBlur = 10; } else ctx.shadowBlur = 0;
      ctx.beginPath();
      // The active line draws itself across most of the scene
      // (never finishing early and sitting still), then a
      // light keeps travelling along it.
      const drawFrac = Math.min(1, Math.max(0, (o.progress - 0.03) / 0.8));
      const upto = active ? Math.max(2, Math.floor(seg.length * drawFrac)) : seg.length;
      for (let i = 0; i < upto; i++) {
        const px = seg[i][0] * 320, py = seg[i][1] * 400;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
      if (active && seg.length >= 2) {
        const travel = drawFrac >= 1 ? (o.pulse * 0.22) % 1 : drawFrac;
        const pos = travel * (seg.length - 1);
        const i0 = Math.floor(pos);
        const i1 = Math.min(seg.length - 1, i0 + 1);
        const ft = pos - i0;
        const sx = (seg[i0][0] + (seg[i1][0] - seg[i0][0]) * ft) * 320;
        const sy = (seg[i0][1] + (seg[i1][1] - seg[i0][1]) * ft) * 400;
        ctx.globalAlpha = 0.95;
        ctx.fillStyle = "#fff3c4";
        ctx.shadowColor = LINE_COLORS[id] || GOLD;
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(sx, sy, 3.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  const zoneAlpha = 0.22 + 0.13 * Math.sin(o.pulse * 4);
  ctx.fillStyle = `rgba(211,171,74,${zoneAlpha.toFixed(3)})`;
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  if (o.highlight === "fingers" || o.highlight === "fingertips") {
    // One finger at a time, in step with the details being
    // shown — the rest stay faintly lit.
    const zones = o.highlight === "fingers" ? FINGERS : TIPS;
    const activeIdx = Math.min(zones.length - 1, Math.floor(o.progress * zones.length));
    zones.forEach(([cx, cy], i) => {
      const active = i === activeIdx;
      ctx.globalAlpha = active ? 1 : 0.35;
      ctx.beginPath();
      if (o.highlight === "fingers") ctx.ellipse(cx, cy, 15, 54, 0, 0, Math.PI * 2);
      else ctx.arc(cx, cy, active ? 15 + 2 * Math.sin(o.pulse * 5) : 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  if (o.highlight === "marks") {
    ctx.beginPath(); ctx.ellipse(176, 248, 52, 62, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
  if (o.highlight === "whole") {
    ctx.save();
    ctx.shadowColor = GOLD;
    ctx.shadowBlur = 16 + 8 * Math.sin(o.pulse * 3);
    ctx.lineWidth = 3;
    ctx.strokeStyle = GOLD;
    ctx.stroke(path);
    ctx.restore();
  }
  ctx.restore();
}

function drawBackground(ctx: CanvasRenderingContext2D, element: string) {
  // The whole frame wears the hand's type (Adam,
  // 2026-12-01: themed to their type of hand, not just
  // Earth) — the backdrop gradient itself changes with
  // the element, matching the reading page's themes.
  const stops = /fire/i.test(element)
    ? ["#2b120e", "#1d0b08", "#120604"]
    : /water/i.test(element)
      ? ["#0b2436", "#081a29", "#04101c"]
      : /earth/i.test(element)
        ? ["#26200f", "#1a150a", "#0e0a05"]
        : ["#1d2733", "#141c26", "#0a0f16"];
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, stops[0]);
  grad.addColorStop(0.55, stops[1]);
  grad.addColorStop(1, stops[2]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(255,240,200,.5)";
  let seed = 42;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 90; i++) {
    ctx.globalAlpha = 0.25 + rnd() * 0.6;
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, 0.8 + rnd() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "rgba(211,171,74,.16)";
  ctx.font = "600 26px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText(`✦ ${element} hand ✦`, W / 2, 64);
}

/** Per-scene backdrop motifs (Adam, 2026-12-01): the
 *  background changes with what is being talked about — a
 *  heart for the heart line, a rising sun for the sun line,
 *  and so on. Drawn behind the hand, soft and slow. */
function drawMotif(ctx: CanvasRenderingContext2D, scene: VideoScene, progress: number, t: number, element: string) {
  const cx = W / 2;
  ctx.save();
  const key = scene.highlight || "";
  const heart = (x: number, y: number, s: number, alpha: number) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#e5484d";
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.9);
    ctx.bezierCurveTo(x - s * 1.4, y, x - s * 0.7, y - s, x, y - s * 0.35);
    ctx.bezierCurveTo(x + s * 0.7, y - s, x + s * 1.4, y, x, y + s * 0.9);
    ctx.fill();
    ctx.restore();
  };
  if (key === "heart") {
    const pulse = 1 + 0.05 * Math.sin(t * 2.4);
    heart(cx, 620, 300 * pulse, 0.16);
    for (let i = 0; i < 6; i++) {
      const y = 1080 - ((t * 60 + i * 170) % 760);
      heart(120 + i * 105, y, 16 + (i % 3) * 6, 0.35);
    }
  } else if (key === "sun") {
    const horizon = 1010;
    const sunY = horizon - 40 - progress * 300;
    ctx.fillStyle = "rgba(255,170,60,.10)";
    ctx.fillRect(0, 0, W, horizon);
    ctx.save();
    ctx.translate(cx, sunY);
    ctx.rotate(t * 0.15);
    ctx.strokeStyle = "rgba(255,190,80,.5)";
    ctx.lineWidth = 7;
    for (let i = 0; i < 12; i++) {
      ctx.rotate(Math.PI / 6);
      ctx.beginPath(); ctx.moveTo(0, -120); ctx.lineTo(0, -185); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = "#ffb84d";
    ctx.beginPath(); ctx.arc(cx, sunY, 95, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(13,7,22,.85)";
    ctx.fillRect(0, horizon, W, H - horizon);
  } else if (key === "head") {
    ctx.strokeStyle = "rgba(140,200,255,.45)";
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const r = 90 + i * 70 + 10 * Math.sin(t * 2 + i);
      ctx.globalAlpha = 0.5 - i * 0.1;
      ctx.beginPath(); ctx.arc(cx, 430, r, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (key === "life") {
    ctx.strokeStyle = "rgba(120,220,140,.6)";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(cx - 170, 1080);
    ctx.bezierCurveTo(cx - 230, 800, cx - 120, 620, cx - 180, 380);
    ctx.stroke();
    ctx.fillStyle = "rgba(120,220,140,.55)";
    const leaves = Math.floor(progress * 7);
    for (let i = 0; i < leaves; i++) {
      const y = 1000 - i * 95;
      const x = cx - 190 + (i % 2 ? 34 : -30);
      ctx.beginPath(); ctx.ellipse(x, y, 30, 13, i % 2 ? -0.6 : 0.6, 0, Math.PI * 2); ctx.fill();
    }
  } else if (key === "fate") {
    ctx.strokeStyle = "rgba(255,240,200,.55)";
    ctx.lineWidth = 5;
    ctx.setLineDash([16, 14]);
    ctx.beginPath();
    ctx.moveTo(cx, 1120);
    ctx.lineTo(cx, 1120 - progress * 700);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#fff3c4";
    ctx.beginPath(); ctx.arc(cx, 330, 9, 0, Math.PI * 2); ctx.fill();
  } else if (key === "mercury") {
    ctx.strokeStyle = "rgba(170,230,255,.4)";
    ctx.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const r = 60 + ((t * 55 + i * 80) % 320);
      ctx.globalAlpha = Math.max(0.05, 0.5 - r / 700);
      ctx.beginPath(); ctx.arc(cx, 640, r, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  } else if (key === "mars") {
    ctx.strokeStyle = "rgba(255,120,80,.55)";
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(cx, 380);
    ctx.lineTo(cx + 130, 430);
    ctx.lineTo(cx + 130, 620);
    ctx.quadraticCurveTo(cx + 130, 780, cx, 860);
    ctx.quadraticCurveTo(cx - 130, 780, cx - 130, 620);
    ctx.lineTo(cx - 130, 430);
    ctx.closePath();
    ctx.stroke();
  } else if (key === "girdle" || key === "marriage") {
    ctx.strokeStyle = "rgba(255,215,130,.6)";
    ctx.lineWidth = 7;
    ctx.beginPath(); ctx.arc(cx - 45, 560, 95, 0, Math.PI * 2); ctx.stroke();
    if (key === "marriage") { ctx.beginPath(); ctx.arc(cx + 55, 560, 95, 0, Math.PI * 2); ctx.stroke(); }
  } else if (key === "rascettes") {
    ctx.strokeStyle = "rgba(255,215,130,.5)";
    ctx.lineWidth = 6;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath(); ctx.ellipse(cx, 1020 + i * 44, 200, 34, 0, 0, Math.PI * 2); ctx.stroke();
    }
  } else if (key === "fingertips" || key === "fingers") {
    ctx.strokeStyle = "rgba(255,240,200,.35)";
    ctx.lineWidth = 4;
    for (let i = 0; i < 6; i++) {
      ctx.beginPath(); ctx.arc(cx, 300, 40 + i * 34, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    }
  } else if (key === "marks") {
    ctx.fillStyle = "#ffe9a8";
    for (let i = 0; i < 10; i++) {
      const x = 90 + ((i * 167) % 540);
      const y = 260 + ((i * 211) % 640);
      const s = 4 + 3 * Math.abs(Math.sin(t * 2 + i));
      ctx.globalAlpha = 0.35 + 0.4 * Math.abs(Math.sin(t * 1.6 + i * 1.3));
      ctx.beginPath(); ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

/** The hand's element themes the whole video (Adam,
 *  2026-12-01): flames for a fire hand, grass and trees for
 *  earth, waves for water, drifting clouds for air. Drawn as
 *  the base layer under every scene; the per-line motifs sit
 *  on top of it. */
function drawElementTheme(ctx: CanvasRenderingContext2D, element: string, t: number) {
  ctx.save();
  if (/fire/i.test(element)) {
    const tint = ctx.createLinearGradient(0, H * 0.45, 0, H);
    tint.addColorStop(0, "rgba(255,90,40,0)");
    tint.addColorStop(1, "rgba(255,90,40,.30)");
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, W, H);
    for (let layer = 0; layer < 2; layer++) {
      ctx.fillStyle = layer ? "rgba(255,140,50,.30)" : "rgba(230,80,40,.22)";
      for (let i = 0; i < 9; i++) {
        const x = 30 + i * 82 + (layer ? 36 : 0);
        const hgt = (layer ? 120 : 190) + 55 * Math.sin(t * 3.2 + i * 1.9 + layer * 2);
        ctx.beginPath();
        ctx.moveTo(x - 46, H);
        ctx.quadraticCurveTo(x - 10, H - hgt * 0.6, x + 8 * Math.sin(t * 2 + i), H - hgt);
        ctx.quadraticCurveTo(x + 22, H - hgt * 0.55, x + 46, H);
        ctx.fill();
      }
    }
    ctx.fillStyle = "rgba(255,190,90,.7)";
    for (let i = 0; i < 14; i++) {
      const x = (i * 137 + Math.sin(t + i) * 22 + W) % W;
      const y = H - ((t * 90 + i * 150) % 900);
      ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill();
    }
  } else if (/earth/i.test(element)) {
    const tint = ctx.createLinearGradient(0, H * 0.5, 0, H);
    tint.addColorStop(0, "rgba(120,190,90,0)");
    tint.addColorStop(1, "rgba(120,190,90,.14)");
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, W, H);
    const tree = (x: number, s: number) => {
      ctx.fillStyle = "rgba(90,60,30,.55)";
      ctx.fillRect(x - 7 * s, H - 300 * s, 14 * s, 300 * s);
      ctx.fillStyle = "rgba(110,190,95,.32)";
      for (const [dx, dy, r] of [[0, -330, 95], [-62, -270, 62], [62, -270, 62], [0, -250, 74]] as const) {
        ctx.beginPath(); ctx.arc(x + dx * s, H + dy * s, r * s, 0, Math.PI * 2); ctx.fill();
      }
    };
    tree(84, 1);
    tree(W - 84, 0.82);
    ctx.strokeStyle = "rgba(130,210,105,.55)";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    for (let i = 0; i < 34; i++) {
      const x = 14 + i * 21;
      const sway = 9 * Math.sin(t * 1.8 + i * 0.9);
      const hgt = 46 + (i % 4) * 14;
      ctx.beginPath();
      ctx.moveTo(x, H);
      ctx.quadraticCurveTo(x + sway * 0.4, H - hgt * 0.6, x + sway, H - hgt);
      ctx.stroke();
    }
  } else if (/water/i.test(element)) {
    const tint = ctx.createLinearGradient(0, H * 0.45, 0, H);
    tint.addColorStop(0, "rgba(60,170,220,0)");
    tint.addColorStop(1, "rgba(60,170,220,.30)");
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, W, H);
    for (let layer = 0; layer < 3; layer++) {
      ctx.fillStyle = `rgba(80,180,235,${0.10 + layer * 0.05})`;
      ctx.beginPath();
      const base = H - 60 - layer * 55;
      ctx.moveTo(0, H);
      for (let x = 0; x <= W; x += 18) {
        ctx.lineTo(x, base + 16 * Math.sin(x / 70 + t * (1.6 + layer * 0.5) + layer * 2));
      }
      ctx.lineTo(W, H);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(180,230,255,.5)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const x = (i * 173 + 40) % W;
      const y = H - ((t * 70 + i * 190) % 850);
      ctx.beginPath(); ctx.arc(x, y, 3 + (i % 3) * 2, 0, Math.PI * 2); ctx.stroke();
    }
  } else {
    const tint = ctx.createLinearGradient(0, 0, 0, H * 0.5);
    tint.addColorStop(0, "rgba(200,225,255,.26)");
    tint.addColorStop(1, "rgba(200,225,255,0)");
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "rgba(235,244,255,.20)";
    for (let i = 0; i < 6; i++) {
      const x = ((t * (22 + i * 7) + i * 260) % (W + 320)) - 160;
      const y = 210 + i * 130;
      ctx.beginPath();
      ctx.ellipse(x, y, 95, 26, 0, 0, Math.PI * 2);
      ctx.ellipse(x + 55, y - 14, 62, 20, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = "rgba(220,238,255,.35)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.arc(150 + i * 210, 900 + i * 60, 46, t * 0.8 + i, t * 0.8 + i + 3.6);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Split a narration into short details — one idea at a
 *  time, never a block of text (Adam, 2026-12-01). */
function chunkNarration(text: string): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const chunks: string[] = [];
  for (const sentence of sentences) {
    const clauses = sentence.split(/[,;:]\s+/).map((s) => s.trim()).filter(Boolean);
    for (const clause of clauses) {
      const words = clause.split(/\s+/).filter(Boolean);
      if (words.length <= 8) { chunks.push(clause.replace(/[.!?]+$/, "")); continue; }
      for (let i = 0; i < words.length; i += 7) {
        chunks.push(words.slice(i, i + 7).join(" ").replace(/[.!?]+$/, ""));
      }
    }
  }
  return chunks.length ? chunks : [text];
}

/** The current detail stays in a fixed box at the bottom
 *  of the video — one short detail at a time (Adam,
 *  2026-12-01). The hand section still lights up above it. */
function drawDetailText(
  ctx: CanvasRenderingContext2D,
  scene: VideoScene,
  progress: number,
  _hand: { x: number; y: number; scale: number; mirror: boolean },
  _traces: Record<string, Array<Array<[number, number]>>>,
) {
  if (!scene.narration || scene.kind === "intro" || scene.kind === "outro") return;
  const chunks = chunkNarration(scene.narration);
  const idx = Math.min(chunks.length - 1, Math.floor(progress * chunks.length));
  const text = chunks[idx];
  if (!text) return;
  const boxX = 36;
  const boxW = W - 72;
  const boxH = 168;
  const boxY = H - 252;
  ctx.save();
  ctx.font = "600 30px Georgia, serif";
  const lines = wrapText(ctx, text, boxW - 56).slice(0, 3);
  ctx.fillStyle = "rgba(16,9,26,.9)";
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 18);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fdf6e3";
  ctx.textAlign = "center";
  const firstBaseline = boxY + boxH / 2 - ((lines.length - 1) * 36) / 2 + 10;
  lines.forEach((line, i) => ctx.fillText(line, W / 2, firstBaseline + i * 36));
  ctx.restore();
}

function drawCaption(ctx: CanvasRenderingContext2D, scene: VideoScene, progress: number) {
  // Minimal on-screen text (Adam, 2026-12-01): the scene
  // title only — the narration is spoken, not printed.
  ctx.textAlign = "center";
  ctx.fillStyle = GOLD;
  ctx.font = "700 46px Georgia, serif";
  ctx.shadowColor = "rgba(0,0,0,.6)";
  ctx.shadowBlur = 8;
  if (scene.title) ctx.fillText(scene.title, W / 2, 140);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "rgba(255,255,255,.18)";
  ctx.fillRect(60, H - 52, W - 120, 6);
  ctx.fillStyle = GOLD;
  ctx.fillRect(60, H - 52, (W - 120) * Math.min(1, progress), 6);
}

export default function ReadingVideo({ reading, photoUrl, onClose }: {
  reading: ServerReading;
  photoUrl: string | null;
  onClose: () => void;
}) {
  const tier = reading.unlocked ? "unlocked" : reading.basic ? "basic" : "locked";
  /* Full/basic report data is generated in this browser only
     when the reading already carries a verified entitlement
     (owner certificate, or a valid full-video share token on
     the public page). Locked previews never generate it. */
  const fullData = reading.data ?? (reading.unlocked && reading.localInputs ? generateFullReport(reading.localInputs) : undefined);
  const basicData = reading.basicData ?? (reading.basic && !reading.unlocked && reading.localInputs ? generateBasicReport(reading.localInputs) : undefined);
  const scenes = useMemo(() => buildVideoScript({
    handType: reading.preview.handType,
    element: reading.preview.element,
    handSide: reading.preview.handSide,
    summary: reading.preview.summary,
    tier,
    analysis: reading.unlocked ? fullData ?? null : null,
    findings: reading.unlocked && fullData
      ? fullData.findings
      : reading.basic && basicData
        ? basicData.findings
        : reading.preview.topFindings,
    traceNorm: (reading.unlocked && fullData?.traceNorm)
      || (reading.basic && basicData?.traceNorm)
      || reading.preview.traceNorm || null,
    lockedTitles: reading.preview.lockedTitles || [],
  }), [reading, tier]);
  const traces = (reading.unlocked && fullData?.traceNorm)
    || (reading.basic && basicData?.traceNorm)
    || reading.preview.traceNorm || {};
  // Only lines the scan actually found are ever drawn.
  const foundTraces = Object.fromEntries(
    Object.entries(traces).filter(([id, segs]) => {
      if (!segs.some((s) => s.length >= 2)) return false;
      const line = reading.unlocked ? fullData?.lines?.[id] : undefined;
      if (line && /not visible|absent|missing|unseen/i.test(line.state || "")) return false;
      return true;
    }),
  );
  // Lines appear only while that line is being talked
  // about, and on the social cover frame (Adam, 2026-12-01).
  // The locked preview builds up instead: detected lines
  // light one by one and stay lit, ending with the full
  // detected set on the unlock cliffhanger — meanings
  // still locked (Adam, 2026-12-04).
  const lockedLineOrder = scenes
    .filter((s) => s.kind === "line" && foundTraces[s.highlight])
    .map((s) => s.highlight);
  const tracesForScene = (scene: VideoScene) => {
    if (tier === "locked") {
      if (scene.kind === "line" && foundTraces[scene.highlight]) {
        const upto = lockedLineOrder.indexOf(scene.highlight);
        const ids = upto >= 0 ? lockedLineOrder.slice(0, upto + 1) : [scene.highlight];
        return Object.fromEntries(ids.map((id) => [id, foundTraces[id]]));
      }
      if (scene.kind === "outro") return foundTraces;
      return {};
    }
    if (scene.kind === "cover") return foundTraces;
    if (scene.kind === "line" && foundTraces[scene.highlight]) {
      return { [scene.highlight]: foundTraces[scene.highlight] };
    }
    return {};
  };
  const skinTone = (reading.unlocked && fullData?.skinTone)
    || (reading.basic && basicData?.skinTone)
    || reading.preview.skinTone || null;
  const geometry = (reading.unlocked && fullData?.photoOverlay)
    || (reading.basic && basicData?.photoOverlay)
    || reading.preview.photoOverlay || null;
  const mirror = reading.preview.handSide === "right";
  const contour = useMemo(() => (geometry ? maskContour(geometry) : []), [geometry]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const introRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef(0);
  const playingRef = useRef(false);
  const recordingRef = useRef(false);
  const sceneIdxRef = useRef(0);
  const sceneStartRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const buffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const outlineLenRef = useRef(1600);

  const [phase, setPhase] = useState<"preparing" | "ready" | "playing" | "recording" | "done">("preparing");
  const [sceneIdx, setSceneIdx] = useState(0);
  const [voiceService, setVoiceService] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const sceneDuration = (scene: VideoScene): number => {
    if (scene.kind === "cover") return tier === "locked" ? 1.2 : 1.6;
    if (scene.kind === "intro") return INTRO_SECONDS;
    const buf = buffersRef.current.get(scene.id);
    if (tier === "locked") {
      // The preview runs no longer than 15 seconds
      // (Adam, 2026-12-01): brisk pacing, voice sped up.
      if (buf) return buf.duration / 1.15 + 0.2;
      const words = scene.narration.trim().split(/\s+/).filter(Boolean).length;
      return Math.max(1.6, words / 3.0 + 0.2);
    }
    if (buf) return buf.duration + 0.4;
    return Math.max(scene.kind === "outline" ? 3.0 : 0, narrationSeconds(scene.narration));
  };

  useEffect(() => {
    let cancelled = false;
    try {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", OUTLINE);
      outlineLenRef.current = p.getTotalLength();
    } catch { /* fallback length stands */ }
    if (photoUrl) {
      const img = new Image();
      img.onload = () => { photoImgRef.current = img; };
      img.src = photoUrl;
    }
    const intro = document.createElement("video");
    intro.src = INTRO_SRC;
    intro.muted = true;
    intro.playsInline = true;
    intro.preload = "auto";
    introRef.current = intro;
    (async () => {
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const actx = new Ctx();
        audioCtxRef.current = actx;
        let got = 0;
        for (const scene of scenes) {
          if (!scene.narration) continue;
          try {
            const res = await fetch("/api/voice", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text: scene.narration }),
            });
            if (!res.ok) continue;
            const buf = await actx.decodeAudioData(await res.arrayBuffer());
            buffersRef.current.set(scene.id, buf);
            got += 1;
          } catch { /* device voice covers this scene */ }
        }
        if (!cancelled && got > 0) setVoiceService(true);
      } catch { /* no audio context: device voice only */ }
      if (!cancelled) setPhase("ready");
    })();
    drawScene(0, 0);
    return () => {
      cancelled = true;
      stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopAll = () => {
    playingRef.current = false;
    recordingRef.current = false;
    cancelAnimationFrame(rafRef.current);
    try { window.speechSynthesis?.cancel(); } catch { /* noop */ }
    try { introRef.current?.pause(); } catch { /* noop */ }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try { recorderRef.current.stop(); } catch { /* noop */ }
    }
  };

  const speakScene = (scene: VideoScene, audioDest?: MediaStreamAudioDestinationNode) => {
    if (!scene.narration) return;
    const buf = buffersRef.current.get(scene.id);
    const actx = audioCtxRef.current;
    if (buf && actx) {
      try {
        void actx.resume();
        const src = actx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = tier === "locked" ? 1.15 : 1;
        src.connect(actx.destination);
        if (audioDest) src.connect(audioDest);
        src.start();
        return;
      } catch { /* fall through to device voice */ }
    }
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(scene.narration.replace(/—/g, ", "));
      const voice = fortuneVoice();
      if (voice) u.voice = voice;
      u.rate = tier === "locked" ? 1.15 : 0.88;
      u.pitch = 0.82;
      synth.speak(u);
    } catch { /* captions carry it */ }
  };

  const drawScene = (idx: number, elapsed: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const scene = scenes[idx];
    if (!scene) return;
    const duration = sceneDuration(scene);
    const progress = Math.min(1, elapsed / duration);
    const totalProgress = (idx + progress) / scenes.length;

    if (scene.kind === "cover") {
      // The frame social sites show as the video's image:
      // the reader's own hand and element, big enough to
      // read at feed size.
      drawBackground(ctx, reading.preview.element);
      drawElementTheme(ctx, reading.preview.element, elapsed);
      const coverScale = 1.45 + 0.05 * progress;
      drawHand(ctx, (W - 320 * coverScale) / 2, 330, coverScale, {
        mirror, skinTone, traces: tracesForScene(scene), highlight: "whole", progress: 1, pulse: elapsed,
      });
      ctx.textAlign = "center";
      ctx.shadowColor = "rgba(0,0,0,.65)";
      ctx.shadowBlur = 12;
      ctx.fillStyle = "#fdf6e3";
      ctx.font = "700 62px Georgia, serif";
      const titleLines = wrapText(ctx, scene.title, W - 90);
      titleLines.forEach((line, i) => ctx.fillText(line, W / 2, 150 + i * 72));
      ctx.font = "italic 600 36px Georgia, serif";
      ctx.fillStyle = GOLD;
      ctx.fillText("See what's written in your palm…", W / 2, 1010);
      ctx.font = "700 30px Georgia, serif";
      ctx.fillStyle = "#fdf6e3";
      ctx.fillText("palm.eyeknow.app", W / 2, 1075);
      ctx.shadowBlur = 0;
      drawCaption(ctx, { ...scene, title: "", narration: "" }, totalProgress);
      return;
    }

    if (scene.kind === "intro") {
      drawBackground(ctx, reading.preview.element);
      const v = introRef.current;
      if (v && v.readyState >= 2 && v.videoWidth > 0) {
        const scale = Math.max(W / v.videoWidth, H / v.videoHeight);
        const dw = v.videoWidth * scale, dh = v.videoHeight * scale;
        ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
        ctx.fillStyle = "rgba(13,7,22,.35)";
        ctx.fillRect(0, 0, W, H);
      }
      ctx.globalAlpha = Math.min(1, elapsed / 1.2);
      ctx.textAlign = "center";
      ctx.fillStyle = "#fdf6e3";
      ctx.font = "700 64px Georgia, serif";
      ctx.shadowColor = "rgba(0,0,0,.7)";
      ctx.shadowBlur = 14;
      ctx.fillText("Palm Reading", W / 2, H - 260);
      ctx.font = "30px Georgia, serif";
      ctx.fillStyle = GOLD;
      ctx.fillText("your hand, read aloud", W / 2, H - 205);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      drawCaption(ctx, { ...scene, title: "", narration: "" }, totalProgress);
      return;
    }

    if (scene.kind === "outro") {
      drawBackground(ctx, reading.preview.element);
      drawElementTheme(ctx, reading.preview.element, elapsed);
      const parts = scene.parts || [];
      const outroScale = (parts.length ? 0.92 : 1.05) + 0.07 * progress;
      drawHand(ctx, (W - 320 * outroScale) / 2, (parts.length ? 215 : 300) - 14 * progress, outroScale, {
        mirror, skinTone, traces: tracesForScene(scene), highlight: "whole", progress: 1, pulse: elapsed,
      });
      ctx.textAlign = "center";
      ctx.fillStyle = "#fdf6e3";
      ctx.font = "700 54px Georgia, serif";
      ctx.fillText("Palm Reading", W / 2, parts.length ? 740 : 880);
      let ty = parts.length ? 740 : 880;
      if (parts.length) {
        // The parts this hand's full reading covers, named
        // one at a time — never what they say.
        ctx.font = "600 27px Georgia, serif";
        parts.forEach((part, i) => {
          ctx.globalAlpha = Math.min(1, Math.max(0, progress * (parts.length + 1) - i));
          ctx.fillStyle = i % 2 ? "#fdf6e3" : GOLD;
          ctx.fillText(`✦ ${part}`, W / 2, 795 + i * 38);
        });
        ctx.globalAlpha = 1;
        ty = 795 + parts.length * 38;
      }
      ctx.font = "32px Georgia, serif";
      ctx.fillStyle = GOLD;
      ctx.fillText(tier === "locked" ? "Unlock your full reading" : "Scan your hand free", W / 2, ty + 55);
      ctx.font = "700 40px Georgia, serif";
      ctx.fillStyle = "#fdf6e3";
      ctx.fillText("palm.eyeknow.app", W / 2, ty + 120);
      drawCaption(ctx, scene, totalProgress);
      return;
    }

    if (scene.kind === "outline" && photoImgRef.current && contour.length > 8) {
      drawBackground(ctx, reading.preview.element);
      drawElementTheme(ctx, reading.preview.element, elapsed);
      const img = photoImgRef.current;
      // The whole photo, never cropped: a cover fit cut the
      // hand (and its outline) off at the frame edges.
      const scale = Math.min(W / img.naturalWidth, H / img.naturalHeight) * (1 + 0.05 * progress);
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      const dx = (W - dw) / 2, dy = (H - dh) / 2;
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,.55)";
      ctx.shadowBlur = 30;
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();
      const pts = contour.map(([nx, ny]) => [dx + nx * dw, dy + ny * dh] as [number, number]);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(20,10,4,.55)";
      ctx.lineWidth = 7;
      strokeSmoothOutline(ctx, pts, progress * 1.12);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3.4;
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 8;
      strokeSmoothOutline(ctx, pts, progress * 1.12);
      ctx.shadowBlur = 0;
      if (progress * 1.12 >= 1) {
        // Drawn: keep a soft pulse travelling the outline.
        ctx.globalAlpha = 0.35 + 0.3 * Math.sin(elapsed * 3);
        ctx.lineWidth = 6;
        strokeSmoothOutline(ctx, pts, 1);
        ctx.globalAlpha = 1;
      }
      drawDetailText(ctx, scene, progress, { x: dx, y: dy, scale: dw / 320, mirror: false }, {});
      drawCaption(ctx, scene, totalProgress);
      return;
    }

    drawBackground(ctx, reading.preview.element);
    drawElementTheme(ctx, reading.preview.element, elapsed);
    drawMotif(ctx, scene, progress, elapsed, reading.preview.element);
    if (scene.kind === "outline" && contour.length > 8 && geometry) {
      // No photo on this device, but the scan's own silhouette
      // travels with the reading: outline the real hand,
      // fitted by its own bounding box so it fills the frame.
      const xs = contour.map(([nx]) => nx);
      const ys = contour.map(([, ny]) => ny);
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      const bw = Math.max(0.01, maxX - minX), bh = Math.max(0.01, maxY - minY);
      const fit = Math.min(560 / bw, 780 / bh);
      const ox = (W - bw * fit) / 2 - minX * fit;
      const oy = 210 + (780 - bh * fit) / 2 - minY * fit;
      const pts = contour.map(([nx, ny]) => [ox + nx * fit, oy + ny * fit] as [number, number]);
      ctx.beginPath();
      pts.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
      ctx.closePath();
      ctx.globalAlpha = Math.min(1, progress * 1.2) * 0.92;
      const grad = ctx.createLinearGradient(0, oy + minY * fit, 0, oy + maxY * fit);
      grad.addColorStop(0, skinTone?.light || "#f9e2bd");
      grad.addColorStop(1, skinTone?.dark || "#cf925f");
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "rgba(90,55,20,.5)";
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3.4;
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 8;
      strokeSmoothOutline(ctx, pts, progress * 1.12);
      ctx.shadowBlur = 0;
    } else if (scene.kind === "outline") {
      const scale = 1.75;
      ctx.save();
      ctx.translate((W - 320 * scale) / 2 + (mirror ? 320 * scale : 0), 230);
      ctx.scale(mirror ? -scale : scale, scale);
      const path = new Path2D(OUTLINE);
      const len = outlineLenRef.current;
      ctx.globalAlpha = Math.min(1, progress * 1.2) * 0.92;
      const grad = ctx.createLinearGradient(0, 0, 0, 400);
      grad.addColorStop(0, skinTone?.light || "#f9e2bd");
      grad.addColorStop(1, skinTone?.dark || "#cf925f");
      ctx.fillStyle = grad;
      ctx.fill(path);
      ctx.globalAlpha = 1;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2.4;
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 8;
      ctx.setLineDash([len * Math.min(1, progress * 1.1), len]);
      ctx.stroke(path);
      ctx.setLineDash([]);
      ctx.restore();
    } else {
      // The hand breathes — a slow zoom and drift — so no
      // scene ever sits still.
      const baseZoom = scene.highlight === "fingers" || scene.highlight === "fingertips" ? 2.0 : 1.75;
      const zoom = baseZoom * (1 + 0.02 * Math.sin(elapsed * 0.9));
      const hx = (W - 320 * zoom) / 2;
      const hy = (baseZoom > 1.75 ? 165 : 230) + 6 * Math.sin(elapsed * 0.7);
      drawHand(ctx, hx, hy, zoom, {
        mirror, skinTone, traces: tracesForScene(scene), highlight: scene.highlight, progress, pulse: elapsed,
      });
      drawDetailText(ctx, scene, progress, { x: hx, y: hy, scale: zoom, mirror }, foundTraces);
    }
    if (scene.kind === "outline") {
      drawDetailText(ctx, scene, progress, { x: (W - 320 * 1.75) / 2, y: 230, scale: 1.75, mirror }, foundTraces);
    }
    drawCaption(ctx, scene, totalProgress);
  };

  const runPlayback = (audioDest?: MediaStreamAudioDestinationNode) => {
    playingRef.current = true;
    sceneIdxRef.current = 0;
    setSceneIdx(0);
    const startScene = (idx: number) => {
      if (!playingRef.current) return;
      if (idx >= scenes.length) {
        playingRef.current = false;
        if (recordingRef.current) finishRecording();
        else setPhase("ready");
        return;
      }
      sceneIdxRef.current = idx;
      setSceneIdx(idx);
      sceneStartRef.current = performance.now();
      const scene = scenes[idx];
      if (scene.kind === "intro" && introRef.current) {
        try { introRef.current.currentTime = 0; void introRef.current.play(); } catch { /* still frame stands */ }
      }
      speakScene(scene, audioDest);
      const tick = () => {
        if (!playingRef.current) return;
        const elapsed = (performance.now() - sceneStartRef.current) / 1000;
        drawScene(idx, elapsed);
        if (elapsed >= sceneDuration(scene)) { startScene(idx + 1); return; }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    };
    startScene(0);
  };

  const play = () => {
    stopAll();
    setPhase("playing");
    runPlayback();
  };

  const finishRecording = () => {
    recordingRef.current = false;
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const record = () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === "undefined") {
      setNote("This browser can't record video — play it here instead.");
      return;
    }
    stopAll();
    setDownloadUrl(null);
    setNote(voiceService ? "Recording with voice-over…" : "Recording your video…");
    setPhase("recording");
    const stream = canvas.captureStream(30);
    let audioDest: MediaStreamAudioDestinationNode | undefined;
    if (voiceService && audioCtxRef.current) {
      audioDest = audioCtxRef.current.createMediaStreamDestination();
      for (const track of audioDest.stream.getAudioTracks()) stream.addTrack(track);
    }
    const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
      .find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } });
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorderRef.current = recorder;
    chunksRef.current = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: "video/webm" });
      setDownloadUrl(URL.createObjectURL(blob));
      setPhase("done");
      setNote(voiceService ? "Your video is ready — voice included." : "Your video is ready to save.");
    };
    recordingRef.current = true;
    recorder.start(250);
    runPlayback(audioDest);
  };

  /* Sharing sends the video's page, never a file the
     person must download first (Adam, 2026-12-01). A
     full reading shares as the full video (Adam,
     2026-12-03): its link carries the server-minted
     token that makes the page play the full video. */
  const shareVideo = async () => {
    const sharePath = tier === "unlocked"
      ? await fetchFullVideoShareUrl(reading.id)
      : await uploadShareSnapshot(reading.id, false);
    if (!sharePath) {
      setNote("Could not make the share link — try again.");
      return;
    }
    const url = sharePath.startsWith("http") ? sharePath : `${window.location.origin}${sharePath}`;
    const article = /^[aeiou]/i.test(reading.preview.element) ? "an" : "a";
    const title = `I have ${article} ${reading.preview.element} hand.`;
    const text = tier === "unlocked"
      ? "Watch my full palm reading video…"
      : "See what's written in your palm…";
    try {
      if (navigator.share) {
        await navigator.share({ title, text, url });
        return;
      }
      throw new Error("no share sheet");
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        setNote(tier === "unlocked"
          ? "Full-video link copied — paste it anywhere to share your full video."
          : "Link copied — paste it anywhere to share your video.");
      } catch {
        setNote(url);
      }
    }
  };

  const current = scenes[sceneIdx];
  // A popup modal above everything else (Adam,
  // 2026-12-01): portalled to the body so no page
  // stacking context can sit over it.
  return createPortal(
    <div className="video-overlay" role="dialog" aria-modal="true" aria-label="Your reading video">
      <div className="video-box">
        <canvas ref={canvasRef} width={W} height={H} className="video-canvas" role="img" aria-label={current?.narration || "Your reading video"} />
        <div className="video-controls">
          {phase === "preparing" && <span className="video-note">Preparing your video…</span>}
          {(phase === "ready" || phase === "done") && (
            <button type="button" className="btn primary" onClick={play}>▶ Play video</button>
          )}
          {phase === "playing" && (
            <button type="button" className="btn" onClick={() => { stopAll(); setPhase("ready"); }}>■ Stop</button>
          )}
          {(phase === "ready" || phase === "done") && (
            <button type="button" className="btn" onClick={record}>⬇ Download video</button>
          )}
          {(phase === "ready" || phase === "done") && (
            <button type="button" className="btn primary" onClick={() => void shareVideo()}>↗ {tier === "unlocked" ? "Share full video" : "Share video"}</button>
          )}
          {phase === "done" && downloadUrl && (
            <a className="btn" href={downloadUrl} download="palm-reading.webm">Save video</a>
          )}
          <button type="button" className="btn" onClick={() => { stopAll(); onClose(); }}>Close</button>
        </div>
        {note && <p className="video-note">{note}</p>}
        {!voiceService && phase !== "preparing" && (
          <p className="video-note">The voice plays aloud here; the shared video carries the pictures and titles.</p>
        )}
      </div>
    </div>,
    document.body,
  );
}
