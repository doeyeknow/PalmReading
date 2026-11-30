import type { ElementName, PhotoOverlayGeometry } from "../lib/palm/types";

export const OUTLINE =
  "M118 396 L112 322 C107 288 100 264 78 242 C56 220 36 202 31 184 C27 169 37 157 52 159 C68 161 86 177 99 191 C107 199 111 201 113 191 L117 152 L119 68 C119 50 147 50 147 68 L149 150 L155 148 L157 46 C157 28 185 28 185 46 L187 150 L193 150 L195 62 C195 44 221 44 221 62 L223 154 L229 160 L231 102 C231 86 253 86 253 102 L254 214 C255 282 248 344 240 396 Z";

const LINES: Record<string, string> = {
  heart: "M252 200 C214 182 172 178 140 168",
  head: "M110 210 C150 216 198 226 240 244",
  life: "M112 202 C84 252 90 312 128 356 C148 379 176 386 204 380",
  mars: "M120 238 C106 274 109 314 133 345",
  fate: "M178 374 C176 306 173 238 175 158",
  sun: "M208 306 C207 252 206 204 207 162",
  mercury: "M170 368 C192 322 218 268 236 216",
  girdle: "M141 152 C172 140 204 140 231 152",
  marriage: "M254 178 L233 176 M254 189 L238 187",
  rascettes: "M121 381 C152 373 204 373 235 381 M123 392 C153 385 203 385 233 392",
};

const MOUNTS: Array<[string, number, number, number, string]> = [
  ["Jupiter", 133, 134, 12, "Jupiter"],
  ["Saturn", 171, 132, 12, "Saturn"],
  ["Apollo", 208, 136, 12, "Apollo"],
  ["Mercury", 240, 144, 11, "Mercury"],
  ["Venus", 150, 292, 15, "Venus"],
  ["Luna", 225, 316, 13, "Luna"],
];

/* Same realistic paint as the animation charts: warm skin gradients,
   a soft raised-pad gradient for mounts, and a turbulence filter for
   slightly irregular, organic line edges. */
const PALM_DEFS = (
  <defs>
    <radialGradient id="skin-grad" cx="50%" cy="42%" r="72%">
      <stop offset="0%" stopColor="#f9e2bd" /><stop offset="45%" stopColor="#eec194" />
      <stop offset="75%" stopColor="#dfa878" /><stop offset="100%" stopColor="#cf925f" />
    </radialGradient>
    <radialGradient id="mount-grad" cx="50%" cy="42%" r="65%">
      <stop offset="0%" stopColor="rgba(255,232,200,.55)" /><stop offset="70%" stopColor="rgba(255,232,200,.12)" /><stop offset="100%" stopColor="rgba(255,232,200,0)" />
    </radialGradient>
    <filter id="organic" x="-5%" y="-5%" width="110%" height="110%">
      <feTurbulence type="fractalNoise" baseFrequency="0.015" numOctaves={2} seed="7" result="n" />
      <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" />
    </filter>
  </defs>
);
/* Faint secondary creases on the palm body — skin texture, not lines. */
const TEXTURE = (
  <g className="texture" aria-hidden="true">
    <path d="M138 268 Q168 274 196 268" /><path d="M150 310 Q176 318 200 312" />
    <path d="M128 230 Q146 236 160 232" /><path d="M196 292 Q216 298 228 292" />
    <path d="M118 330 Q134 340 150 336" /><path d="M168 210 Q186 214 200 210" />
  </g>
);
/* Traced lines taper like real creases: Life heaviest, fine minors lightest. */
const TRACE_WIDTHS: Record<string, number> = {
  heart: 3, head: 2.8, life: 3.2, fate: 2.6, sun: 2.2, mercury: 2.2, girdle: 2, mars: 2.4,
};

export function elementGlyph(name: ElementName | string) {
  return name === "Earth" ? "■" : name === "Air" ? "≋" : name === "Fire" ? "▲" : name === "Water" ? "≈" : "✋";
}

/** Schematic chart of a right palm, 320×400, lines + mounts. */
export function PalmDiagram({ highlight, className }: { highlight?: string | null; className?: string }) {
  return (
    <svg className={className || "palm-svg"} viewBox="0 0 320 400" role="img" aria-label="Schematic chart of a right palm showing the major lines and mounts">
      {PALM_DEFS}
      <path className="outline" d={OUTLINE} />
      {TEXTURE}
      {MOUNTS.map(([id, cx, cy, r, label]) => (
        <g key={id}>
          <circle className={`mountdot ${highlight === "mounts" || highlight === id.toLowerCase() ? "hl" : ""}`} cx={cx} cy={cy} r={r} />
          {label && <text className="lbl" x={cx} y={cy - r - 4} textAnchor="middle">{label}</text>}
        </g>
      ))}
      {Object.entries(LINES).map(([id, d]) => (
        <path key={id} className={`ln ${highlight === id ? "hl" : ""}`} d={d} />
      ))}
      <text className="lbl" x="250" y="190" textAnchor="end">Heart</text>
      <text className="lbl" x="243" y="262" textAnchor="middle">Head</text>
      <text className="lbl" x="84" y="302" textAnchor="end">Life</text>
      <text className="lbl" x="165" y="258" textAnchor="end">Fate</text>
      <text className="lbl" x="208" y="324" textAnchor="middle">Sun</text>
    </svg>
  );
}

/** The reader's own skin tones as a gradient (Adam, 2026-11-08):
 *  sampled from their palm photo by the scan, painted with unique
 *  ids so several charts on one page can each wear their own skin. */
export function SkinDefs({ id, tone }: { id: string; tone: { base: string; light: string; dark: string } }) {
  return (
    <defs>
      <radialGradient id={`skin-${id}`} cx="50%" cy="42%" r="72%">
        <stop offset="0%" stopColor={tone.light} />
        <stop offset="45%" stopColor={tone.base} />
        <stop offset="100%" stopColor={tone.dark} />
      </radialGradient>
    </defs>
  );
}

/** Mini hand for the scroll guide (Adam, 2026-11-07): the reader's
 *  hand outline, fixed at the foot of the report page, highlighting
 *  whichever part the section currently in view is talking about.
 *  Parts: whole, mounts, thumb, fingers, fingertips, marks, lines,
 *  any line id (heart, head, life, fate, sun, mercury, mars,
 *  girdle, marriage, rascettes). */
export function MiniHand({ part, mirror, traceNorm, skinTone }: { part: string; mirror?: boolean; traceNorm?: Record<string, Array<Array<[number, number]>>> | null; skinTone?: { base: string; light: string; dark: string } | null }) {
  /* Adam, 2026-11-08: when the reader's own traced lines exist,
     draw THOSE — segment for segment, exactly as the scan traced
     them from their photo. The schematic line is only a fallback
     for a line the scan could not trace. */
  const line = (id: string) => {
    const cls = `mini-line${part === id || part === "lines" ? " hl" : ""}`;
    const segs = traceNorm?.[id];
    if (segs && segs.length) {
      return segs.map((seg, i) => (
        <path key={`${id}-${i}`} className={cls} strokeWidth={TRACE_WIDTHS[id] || 2.6}
          d={seg.map((pt, j) => `${j ? "L" : "M"}${(pt[0] * 320).toFixed(1)} ${(pt[1] * 400).toFixed(1)}`).join(" ")} />
      ));
    }
    return <path key={id} className={cls} d={LINES[id]} />;
  };
  const zone = (key: string, el: React.ReactNode) => (part === key ? <g key={key}>{el}</g> : null);
  return (
    <svg className="palm-svg mini-hand" viewBox="0 0 320 400" aria-hidden="true">
      {PALM_DEFS}
      <defs><clipPath id="mini-outline-clip"><path d={OUTLINE} /></clipPath></defs>
      {skinTone ? <SkinDefs id="mini" tone={skinTone} /> : null}
      <g transform={mirror ? "translate(320 0) scale(-1 1)" : undefined}>
        <path className="outline" d={OUTLINE} style={skinTone ? { fill: "url(#skin-mini)" } : undefined} />
        {zone("thumb", <ellipse className="mini-zone" cx="70" cy="208" rx="40" ry="80" transform="rotate(16 70 208)" />)}
        {zone("fingers", <>{[[131, 100], [171, 92], [209, 96], [241, 124]].map(([x, y]) => <ellipse key={x} className="mini-zone" cx={x} cy={y} rx="14" ry="52" />)}</>)}
        {zone("fingertips", <>{[[133, 50], [173, 42], [211, 46], [243, 90]].map(([x, y]) => <circle key={x} className="mini-zone" cx={x} cy={y} r="12" />)}</>)}
        {/* One specific finger (Adam, 2026-11-30): tapping a
            finger's detail box flashes that finger alone. */}
        {[[131, 100], [171, 92], [209, 96], [241, 124]].map(([x, y], i) => zone(`finger-${i}`, <ellipse className="mini-zone" cx={x} cy={y} rx="15" ry="54" />))}
        {[[133, 50], [173, 42], [211, 46], [243, 90]].map(([x, y], i) => zone(`fingertip-${i}`, <circle className="mini-zone" cx={x} cy={y} r="13" />))}
        {zone("marks", <ellipse className="mini-zone" cx="176" cy="248" rx="52" ry="62" />)}
        {MOUNTS.map(([name, cx, cy, r]) => (
          <circle key={name} className={`mini-mount${part === "mounts" ? " hl" : ""}`} cx={cx} cy={cy} r={r} />
        ))}
        <g clipPath="url(#mini-outline-clip)">
          {["heart", "head", "life", "mars", "fate", "sun", "mercury", "girdle", "marriage", "rascettes"].map(line)}
        </g>
      </g>
    </svg>
  );
}

/* One colour per line, shared by the illustration and the photo
 * view so a line keeps its colour when the reader flips between
 * them (Adam, 2026-11-30). */
export const LINE_COLORS: Record<string, string> = {
  heart: "#d43d2a", head: "#0e7c61", life: "#e08a00", fate: "#2563eb",
  sun: "#c026d3", mercury: "#7c3aed", girdle: "#db2777", mars: "#92400e",
  marriage: "#0891b2", rascettes: "#4d7c0f",
};
export const LINE_NAMES: Record<string, string> = {
  heart: "Heart line", head: "Head line", life: "Life line", fate: "Fate line",
  sun: "Sun line", mercury: "Mercury line", girdle: "Girdle line", mars: "Line of Mars",
  marriage: "Relationship lines", rascettes: "Bracelet lines",
};
/* A tiny glyph in the shape of each line, worn as a badge on the
 * line itself in the photo view. */
const LINE_GLYPHS: Record<string, string> = {
  heart: "M3 15 C8 8 16 8 21 12",
  head: "M3 12 C8 10 16 13 21 16",
  life: "M8 3 C4 10 6 17 12 21",
  fate: "M12 21 L12 4",
  sun: "M15 21 L15 5",
  mercury: "M7 21 C11 14 16 9 20 4",
  girdle: "M3 9 C8 5 16 5 21 9",
  mars: "M7 4 C5 11 7 17 11 20",
  marriage: "M4 10 L14 10 M4 15 L12 15",
  rascettes: "M4 14 C9 11 15 11 20 14 M4 19 C9 16 15 16 20 19",
};

function LineGlyph({ id }: { id: string }) {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
      <path d={LINE_GLYPHS[id] || LINE_GLYPHS.head} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

/** The reader's actual palm photograph with the traced lines drawn
 *  over it (Adam, 2026-11-30): chart-space traces are mapped back
 *  through the scan's crop/flip record onto the photo, each line
 *  in its own colour with a line-shaped badge sitting on it. */
export function PhotoLineOverlay({
  photo, traceNorm, geometry, activePart,
}: {
  photo: string;
  traceNorm: Record<string, Array<Array<[number, number]>>>;
  geometry: PhotoOverlayGeometry;
  activePart?: string | null;
}) {
  const cw = Math.max(1, geometry.crop.x1 - geometry.crop.x0 + 1);
  const ch = Math.max(1, geometry.crop.y1 - geometry.crop.y0 + 1);
  const rot = geometry.rotAngle || 0;
  const straightToPhoto = (xn: number, yn: number): [number, number] => {
    let px = xn * Math.max(1, geometry.imageWidth - 1);
    let py = yn * Math.max(1, geometry.imageHeight - 1);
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
  const mapPoint = (pt: [number, number]): [number, number] => {
    const cx = pt[0] * 320, cy = pt[1] * 400;
    const fy = (cy - 130) / 270;
    const cropX = geometry.palmXFrac
      ? (geometry.palmXFrac[0] + ((cx - 110) / 145) * (geometry.palmXFrac[1] - geometry.palmXFrac[0])) * (cw - 1)
      : ((cx - 30) / 260) * (cw - 1);
    const xn = (geometry.crop.x0 + cropX) / Math.max(1, geometry.imageWidth - 1);
    const yn = (geometry.crop.y0 + (geometry.webFrac + fy * (1 - geometry.webFrac)) * (ch - 1)) / Math.max(1, geometry.imageHeight - 1);
    const [xo, yo] = straightToPhoto(xn, yn);
    return [Math.max(0, Math.min(100, xo * 100)), Math.max(0, Math.min(100, yo * 100))];
  };
  const entries = Object.entries(traceNorm).filter(([, segs]) => segs.some((s) => s.length >= 2));
  /* Clip to the measured hand silhouette so no trace can draw
     off the hand in the photo view (Adam, 2026-11-30). */
  const mask = geometry.handMask && geometry.handMask.runs.length ? geometry.handMask : null;
  const maskPolys: string[] = [];
  if (mask) {
    const corner = (mx: number, my: number): string => {
      const [xo, yo] = straightToPhoto(mx / mask.w, my / mask.h);
      return `${(xo * 100).toFixed(2)},${(yo * 100).toFixed(2)}`;
    };
    for (let i = 0; i + 2 < mask.runs.length; i += 3) {
      const y = mask.runs[i], x0 = mask.runs[i + 1], x1 = mask.runs[i + 2];
      maskPolys.push([corner(x0, y), corner(x1 + 1, y), corner(x1 + 1, y + 1), corner(x0, y + 1)].join(" "));
    }
  }
  const onHand = (x: number, y: number): boolean => {
    if (!mask) return true;
    let px = (geometry.flipH ? 1 - x / 100 : x / 100) * Math.max(1, geometry.imageWidth - 1);
    let py = (geometry.flipV ? 1 - y / 100 : y / 100) * Math.max(1, geometry.imageHeight - 1);
    if (rot) {
      const cxp = geometry.imageWidth / 2, cyp = geometry.imageHeight / 2;
      const dx = px - cxp, dy = py - cyp;
      const cos = Math.cos(rot), sin = Math.sin(rot);
      px = cxp + dx * cos - dy * sin;
      py = cyp + dx * sin + dy * cos;
    }
    const mx = Math.floor((px / Math.max(1, geometry.imageWidth - 1)) * mask.w);
    const my = Math.floor((py / Math.max(1, geometry.imageHeight - 1)) * mask.h);
    for (let i = 0; i + 2 < mask.runs.length; i += 3) {
      if (mask.runs[i] === my && mx >= mask.runs[i + 1] && mx <= mask.runs[i + 2]) return true;
    }
    return false;
  };
  return (
    <div>
      <div className="photo-overlay">
        <img src={photo} alt="Your palm photograph with the traced lines drawn over it" />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {mask && (
            <defs>
              <clipPath id="photo-hand-clip">
                {maskPolys.map((pts, i) => <polygon key={i} points={pts} />)}
              </clipPath>
            </defs>
          )}
          <g clipPath={mask ? "url(#photo-hand-clip)" : undefined}>
          {entries.map(([id, segs]) =>
            segs.map((seg, i) => {
              const d = seg.map((p, j) => { const [x, y] = mapPoint(p); return `${j ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`; }).join(" ");
              const active = activePart === id || activePart === "lines";
              return (
                <g key={`${id}-${i}`}>
                  <path d={d} fill="none" stroke="rgba(255,255,255,.85)" strokeWidth={active ? 6 : 5} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                  <path className={`photo-line${active ? " flash" : ""}`} d={d} fill="none" stroke={LINE_COLORS[id] || "#173f31"} strokeWidth={active ? 4 : 3} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                </g>
              );
            })
          )}
          </g>
        </svg>
        {entries.map(([id, segs]) => {
          const longest = [...segs].sort((a, b) => b.length - a.length)[0];
          if (!longest || longest.length < 2) return null;
          const [x, y] = mapPoint(longest[Math.floor(longest.length / 2)]);
          if (!onHand(x, y)) return null;
          const active = activePart === id || activePart === "lines";
          return (
            <span key={id} className={`photo-line-icon${active ? " flash" : ""}`} title={LINE_NAMES[id] || id}
              style={{ left: `${x}%`, top: `${y}%`, background: LINE_COLORS[id] || "#173f31" }}>
              <LineGlyph id={id} />
            </span>
          );
        })}
      </div>
      <div className="photo-legend">
        {entries.map(([id]) => (
          <span key={id} className="photo-legend-chip"><span className="photo-legend-dot" style={{ background: LINE_COLORS[id] || "#173f31" }} />{LINE_NAMES[id] || id}</span>
        ))}
      </div>
    </div>
  );
}

/** The measured hand chart: traced lines from the scan on a clean chart. */
export function HandChart({
  traceNorm, mirror, activeStep, skinTone,
}: {
  traceNorm: Record<string, Array<Array<[number, number]>>>;
  mirror?: boolean;
  activeStep?: string | null;
  skinTone?: { base: string; light: string; dark: string } | null;
}) {
  const colors = LINE_COLORS;
  const inner = (
    <>
      {PALM_DEFS}
      <defs><clipPath id="chart-outline-clip"><path d={OUTLINE} /></clipPath></defs>
      {skinTone ? <SkinDefs id="chart" tone={skinTone} /> : null}
      <path className="outline" d={OUTLINE} style={skinTone ? { fill: "url(#skin-chart)" } : undefined} />
      {TEXTURE}
      {MOUNTS.map(([id, cx, cy, r]) => (
        <circle key={id} className={`mountdot ${activeStep === "mounts" ? "hl" : ""}`} cx={cx} cy={cy} r={r} />
      ))}
      {/* Traces are clipped to the hand outline so a traced
          line can never draw off the hand (Adam, 2026-11-30). */}
      <g clipPath="url(#chart-outline-clip)">
        {Object.entries(traceNorm).map(([id, segs]) =>
          segs.map((seg, i) => (
            <path
              key={`${id}-${i}`}
              className={`ln ${activeStep === id ? "hl" : ""}`}
              d={seg.map((p, j) => `${j ? "L" : "M"}${(p[0] * 320).toFixed(1)} ${(p[1] * 400).toFixed(1)}`).join(" ")}
              stroke={colors[id] || undefined}
              strokeWidth={TRACE_WIDTHS[id] || 2.6}
            />
          ))
        )}
        {Object.entries(LINES).map(([id, d]) => {
          if (traceNorm[id]) return null;
          return <path key={id} className="ln faint" d={d} />;
        })}
      </g>
    </>
  );
  return (
    <svg className="palm-svg" viewBox="0 0 320 400" role="img" aria-label="A drawn chart of the hand — outline and fingers following the proportions the scan measured — with the traced lines laid on it">
      {mirror ? <g transform="translate(320 0) scale(-1 1)">{inner}</g> : inner}
    </svg>
  );
}

/** Animated elemental scene (original elSceneSVG, verbatim specs):
 * fixed 320x400, bottom-anchored. Water = three rolling wave bands,
 * path spans -160..480 with 7 smooth segments, seamless -160px loop.
 * Fire = eight flickering three-layer flames along the foot + base
 * glow. Earth = twenty-four swaying grass blades over a ground band.
 * Air = three clouds drifting the full width. */
export function ElementScene({ element, cover, parallax }: { element: ElementName | string; cover?: boolean; parallax?: boolean }) {
  const el = String(element).toLowerCase();
  /* Parallax depth layer (2026-11-07): the reading page background
     wraps each depth band in a .plx-layer group; a scroll driver in
     ReadingView sets --plx (px scrolled) and each layer drifts at
     its own rate -- far .02, mid .045, near .07 -- so the element
     scene gains real depth. The elements' own loop animations live
     on the children and compose with the group transform. */
  const layer = (d: number, children: React.ReactNode, cls?: string) =>
    parallax ? <g className={`plx-layer${cls ? ` ${cls}` : ""}`} style={{ "--d": d } as React.CSSProperties}>{children}</g> : <>{children}</>;
  const plxCls = parallax ? " plx-on" : "";
  if (el === "water") {
    const wave = (y: number, amp: number) => {
      let d = `M-160 ${y} q40 ${-amp} 80 0`;
      for (let i = 0; i < 7; i++) d += " t80 0";
      return d + " V400 H-160 Z";
    };
    return (
      <svg className={`elscene elscene-water${plxCls}`} viewBox="0 0 320 400" preserveAspectRatio={cover ? "xMidYMax slice" : "xMidYMax meet"} aria-hidden="true">
        {layer(0.02, <path className="wv wv3" d={wave(278, 12)} />)}
        {layer(0.045, <path className="wv wv2" d={wave(304, 15)} />)}
        {layer(0.07, <path className="wv wv1" d={wave(330, 18)} />)}
      </svg>
    );
  }
  if (el === "fire") {
    const flame = "M0 0 C15 -13 23 -29 17 -50 C14 -61 9 -71 3 -90 C2 -94 1 -97 0 -102 C-2 -94 -5 -86 -9 -76 C-17 -56 -19 -29 -11 -13 C-7 -5 -3 -1 0 0 Z";
    const spots: Array<[number, number, number, number]> = [[14, .78, 1.5, -.2], [52, 1.12, 1.9, -.9], [94, .68, 1.35, -.5], [132, 1.28, 2.05, -1.3], [172, .84, 1.6, -.7], [210, 1.18, 1.8, -1.1], [250, .72, 1.45, -.35], [286, .98, 1.7, -.85]];
    const flameAt = (sp: [number, number, number, number]) => (
      <g key={sp[0]} transform={`translate(${sp[0]} 396) scale(${sp[1]})`}>
        <g className="flm" style={{ animationDuration: `${sp[2]}s`, animationDelay: `${sp[3]}s` }}>
          <path className="flo" d={flame} />
          <path className="fli" transform="scale(.62)" d={flame} />
          <path className="flc" transform="scale(.34)" d={flame} />
        </g>
      </g>
    );
    return (
      <svg className={`elscene elscene-fire${plxCls}`} viewBox="0 0 320 400" preserveAspectRatio={cover ? "xMidYMax slice" : "xMidYMax meet"} aria-hidden="true">
        {layer(0.02, <ellipse className="flg" cx="160" cy="378" rx="175" ry="22" />)}
        {layer(0.045, <>{spots.filter((sp) => sp[1] < 0.95).map(flameAt)}</>)}
        {layer(0.07, <>{spots.filter((sp) => sp[1] >= 0.95).map(flameAt)}</>)}
      </svg>
    );
  }
  if (el === "earth") {
    const hs = [.8, 1.15, .65, 1.3, .9, 1.05, .7, 1.25, .85, 1.1, .75, 1.2, .95, .6, 1.28, .88, 1.08, .72, 1.18, .92, .68, 1.22, .82, 1.0];
    const blade = (h: number, i: number) => (
      <g key={i} transform={`translate(${Math.round(6 + i * 13.4)} 396) scale(${h})`}>
        <path className={`grb ${i % 2 ? "gr2" : "gr1"}`} style={{ animationDuration: `${(2.7 + (i % 5) * .38).toFixed(2)}s`, animationDelay: `${(-(i % 7) * .45).toFixed(2)}s` }} d="M0 0 C2.5 -30 1 -58 -7 -92 C5 -60 6.5 -28 5 0 Z" />
      </g>
    );
    return (
      <svg className={`elscene elscene-earth${plxCls}`} viewBox="0 0 320 400" preserveAspectRatio={cover ? "xMidYMax slice" : "xMidYMax meet"} aria-hidden="true">
        {layer(0.02, <path className="grnd" d="M0 400 V378 Q80 364 160 376 T320 374 V400 Z" />)}
        {layer(0.045, <>{hs.map((h, i) => (h < 0.95 ? blade(h, i) : null))}</>, "plx-grow")}
        {layer(0.07, <>{hs.map((h, i) => (h >= 0.95 ? blade(h, i) : null))}</>, "plx-grow")}
      </svg>
    );
  }
  const clouds: Array<[number, number, number, number]> = [[66, 1, 78, -22], [132, .68, 102, -64], [198, 1.22, 62, -44]];
  const cloudAt = ([y, sc, d, dl]: [number, number, number, number]) => (
    <g key={y} transform={`translate(0 ${y}) scale(${sc})`}>
      <g className="cld" style={{ animationDuration: `${d}s`, animationDelay: `${dl}s` }}>
        <ellipse cx="0" cy="0" rx="36" ry="15" /><ellipse cx="-26" cy="5" rx="25" ry="11" /><ellipse cx="27" cy="5" rx="27" ry="12" /><ellipse cx="5" cy="-9" rx="23" ry="13" />
      </g>
    </g>
  );
  const depthOf = (sc: number) => (sc < 0.85 ? 0.02 : sc < 1.1 ? 0.045 : 0.07);
  return (
    <svg className={`elscene elscene-air${plxCls}`} viewBox="0 0 320 400" preserveAspectRatio={cover ? "xMidYMax slice" : "xMidYMax meet"} aria-hidden="true">
      {parallax
        ? [0.02, 0.045, 0.07].map((d) => layer(d, <>{clouds.filter((c) => depthOf(c[1]) === d).map(cloudAt)}</>))
        : clouds.map(cloudAt)}
    </svg>
  );
}

/** Fingertip shape illustration. */
export function FingerTips({ tip }: { tip: string }) {
  const shapes: Record<string, string> = {
    pointed: "M60 10 C48 30 44 60 44 100 L76 100 C76 60 72 30 60 10 Z",
    conic: "M60 8 C46 24 42 60 42 100 L78 100 C78 60 74 24 60 8 Z",
    conical: "M60 8 C46 24 42 60 42 100 L78 100 C78 60 74 24 60 8 Z",
    square: "M44 14 L76 14 L76 100 L44 100 Z",
    spatulate: "M46 100 L38 26 Q38 20 44 20 L76 20 Q82 20 82 26 L74 100 Z",
  };
  return (
    <svg className="palm-svg" viewBox="0 0 120 120" role="img" aria-label={`${tip} fingertip`}>
      <path className="outline" d={shapes[tip] || shapes.conic} />
      <text className="lbl" x="60" y="116" textAnchor="middle">{tip}</text>
    </svg>
  );
}

/** Thumb diagram: Will (nail phalanx) over Logic. */
export function ThumbDiagram() {
  return (
    <svg className="palm-svg" viewBox="0 0 130 182" role="img" aria-label="Thumb diagram — the segments for drive and clear thinking">
      <path className="outline" d="M40 8 C28 30 28 70 34 110 C38 140 44 170 52 178 L84 178 C92 170 96 140 92 110 C86 70 84 30 72 8 C62 0 50 0 40 8 Z" />
      <path className="ln" d="M34 92 C50 88 74 88 92 92" />
      <text className="lbl" x="65" y="60" textAnchor="middle">Will</text>
      <text className="lbl" x="65" y="140" textAnchor="middle">Logic</text>
    </svg>
  );
}

/** Chinha (Samudrika shaped mark) illustrations — line drawings, never glyphs. */
export function ChinhaFigure({ kind }: { kind: string }) {
  const art: Record<string, React.ReactNode> = {
    fish: <><path className="ln" d="M20 60 C45 30 85 30 105 60 C85 90 45 90 20 60 Z" /><path className="ln" d="M105 60 L122 44 M105 60 L122 76" /><circle cx="38" cy="54" r="3" fill="var(--gold)" /></>,
    conch: <><path className="ln" d="M60 20 C85 20 100 45 92 70 C84 95 60 105 40 95 C25 86 22 60 35 45 C45 32 60 28 70 38" /><path className="ln" d="M60 105 L60 118" /></>,
    lotus: <><path className="ln" d="M60 25 C50 45 50 65 60 85 C70 65 70 45 60 25 Z" /><path className="ln" d="M30 45 C35 65 48 80 60 85 C72 80 85 65 90 45 C75 55 45 55 30 45 Z" /><path className="ln" d="M25 85 Q60 105 95 85" /></>,
    trident: <><path className="ln" d="M60 110 L60 40" /><path className="ln" d="M30 55 C30 35 38 22 42 18 M60 55 L60 15 M90 55 C90 35 82 22 78 18" /><path className="ln" d="M30 55 Q60 75 90 55" /></>,
    flag: <><path className="ln" d="M35 110 L35 20" /><path className="ln" d="M35 20 L95 32 L35 48 Z" /></>,
    pitcher: <><path className="ln" d="M50 20 L70 20 L70 35 C85 50 85 85 60 105 C35 85 35 50 50 35 Z" /></>,
    temple: <><path className="ln" d="M30 95 L30 55 L60 25 L90 55 L90 95 Z" /><path className="ln" d="M45 95 L45 65 L75 65 L75 95" /></>,
    tree: <><path className="ln" d="M60 110 L60 60" /><path className="ln" d="M60 80 L35 55 M60 80 L85 55 M60 65 L45 40 M60 65 L75 40" /></>,
  };
  return (
    <figure className="illus">
      <div className="illusbox">
        <svg className="palm-svg" viewBox="0 0 140 130" role="img" aria-label={`${kind} mark illustration`}>{art[kind] || art.fish}</svg>
      </div>
      <figcaption>{kind}</figcaption>
    </figure>
  );
}

/** Jaquin fingertip ridge patterns — library diagrams; scanned hands report a pattern only where ridges resolve. */
export function RidgePattern({ kind }: { kind: string }) {
  const loops = kind === "loop" || kind === "composite";
  return (
    <figure className="illus">
      <div className="illusbox">
        <svg className="palm-svg" viewBox="0 0 120 120" role="img" aria-label={`${kind} ridge pattern diagram`}>
          {kind === "whorl" && <><circle className="ln" cx="60" cy="60" r="34" /><circle className="ln" cx="60" cy="60" r="22" /><circle className="ln" cx="60" cy="60" r="10" /></>}
          {loops && <><path className="ln" d="M20 100 C20 50 40 30 60 30 C80 30 100 50 100 100" /><path className="ln" d="M32 100 C32 60 44 44 60 44 C76 44 88 60 88 100" /></>}
          {kind === "arch" && <><path className="ln" d="M15 100 Q60 35 105 100" /><path className="ln" d="M28 100 Q60 55 92 100" /></>}
          {kind === "tented arch" && <><path className="ln" d="M15 100 Q60 30 105 100" /><path className="ln" d="M60 100 L60 38" /></>}
          {kind === "composite" && <path className="ln" d="M20 100 C20 50 40 30 60 30 C80 30 100 50 100 100 M100 20 C100 70 80 90 60 90 C40 90 20 70 20 20" />}
        </svg>
      </div>
      <figcaption>{kind} — library diagram. Scanned hands report a pattern only where the photograph's ridges resolve; otherwise none is claimed.</figcaption>
    </figure>
  );
}
