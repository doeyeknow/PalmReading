export type ElementName = "Earth" | "Air" | "Fire" | "Water";
export type HandSide = "left" | "right";

export interface Finding {
  title: string;
  detail: string;
  confidence?: number | null;
}

export interface FingerProfile {
  name: string;
  tip: string;
  knots: string;
  worlds: string;
}

export interface RidgePattern {
  finger: string;
  pattern: "loop" | "whorl" | "arch" | "tented arch" | "composite" | null;
  confidence: number | null;
  resolvable: boolean;
  note: string;
  /** Where this pattern was read from. Absent on old readings = whole-hand photo. */
  source?: "whole-hand" | "close-up";
}

/** Thumb segment proportions measured from the back of the hand.
 *  Tip segment = Will (drive); second segment = Logic (clear thinking). */
export interface ThumbSegments {
  willPct: number;
  logicPct: number;
  source: "back-photo";
}

/** Answers to the three questions a photograph cannot answer.
 *  All optional, all self-reported, all nullable (null = unanswered).
 *  Never blocks a reading; derived into sentences at render time. */
export interface PhotoGapAnswers {
  dominantHand: "left" | "right" | null;
  thumbFlexibility: "flexible" | "some" | "stiff" | null;
  palmFirmness: "firm" | "medium" | "soft" | null;
}

/** Geometry that maps chart-space traced lines back onto the
 *  reader's own palm photograph (Adam, 2026-11-30). The photo
 *  itself never leaves the device; only this crop/flip record
 *  travels with the analysis so the report can draw the traced
 *  lines over the locally kept photo. */
export interface PhotoOverlayGeometry {
  imageWidth: number;
  imageHeight: number;
  crop: { x0: number; y0: number; x1: number; y1: number };
  webFrac: number;
  flipH: boolean;
  flipV: boolean;
  /** Straightening rotation (radians) applied to the normalised
   *  frame before cropping, so a tilted hand is read upright.
   *  Absent/0 on readings made before straightening existed. */
  rotAngle?: number;
  /** Measured palm-body left/right edges as fractions of the
   *  crop width; chart x 110..255 maps between them. Absent on
   *  older readings (full-crop mapping). */
  palmXFrac?: [number, number];
  /** The measured hand silhouette as row runs on the normalised
   *  mask grid (flat [y, x0, x1, ...]), so the photo view can
   *  clip traced lines to the hand itself and never draw them
   *  off it (Adam, 2026-11-30). */
  handMask?: { w: number; h: number; runs: number[] } | null;
}

export interface PalmAnalysis {
  handType: string;
  element: ElementName;
  handSide: HandSide;
  summary: string;
  findings: Finding[];
  palmShape: string;
  fingerLen: string;
  palmRatio: number;
  midPct: number;
  calibrated: boolean;
  quarterFound: boolean;
  palmMM: number | null;
  mmPerPx: number | null;
  fingerMM: number[] | null;
  thumb: { size: string; balance: string; flexibility: string };
  fingerProfiles: FingerProfile[];
  mounts: { name: string; level: string }[];
  lines: Record<string, { state: string; detail: string; confidence: number }>;
  markings: string[];
  chinha: string[];
  unions: string;
  rascettes: string;
  girdleNote: string;
  karmaNote: string;
  fingertipNote: string;
  ridgePatterns: RidgePattern[];
  passedOver: string[];
  /** Multi-photo scan record. Absent on old single-photo readings,
   *  which are treated as front-only with whole-hand ridge patterns. */
  photos?: { front: boolean; back: boolean; fingersFront: boolean; fingersBack: boolean; palmClose?: boolean };
  ridgeSource?: "whole-hand" | "close-up" | "mixed";
  thumbSegments?: ThumbSegments | null;
  /** Back-of-hand confirmation of the front tip shapes, when it agrees. */
  backFingerNote?: string | null;
  /** Back finger close-up confirmation of the tip shapes, when it agrees. */
  backCloseupNote?: string | null;
  /** Note when a provided finger close-up could not be assigned finger by finger. */
  closeupNote?: string | null;
  /** What the palm close-up confirmed or replaced (2026-11-08). */
  palmCloseupNote?: string | null;
  /** Self-reported answers to the three questions a photograph cannot
   *  answer (dominant hand, thumb flexibility, palm firmness).
   *  Absent/null on old readings = unanswered. Rendered into plain
   *  sentences by buildSections; never blocks the reading. */
  dominantHand?: "left" | "right" | null;
  thumbFlexibility?: "flexible" | "some" | "stiff" | null;
  palmFirmness?: "firm" | "medium" | "soft" | null;
  geometry: { fingerLenV: number[]; webV: number[]; fU: number[] };
  traceNorm: Record<string, Array<Array<[number, number]>>>;
  /** The reader's skin colour sampled from their palm photo
   *  (Adam, 2026-11-08); null/absent on older readings, whose
   *  illustrations keep the classic tones. */
  skinTone?: { base: string; light: string; dark: string } | null;
  /** Chart-to-photo mapping for the report's photo view. Absent
   *  on readings made before the photo flip existed. */
  photoOverlay?: PhotoOverlayGeometry | null;
}

export interface ServerPreview {
  handType: string;
  element: string;
  handSide: string;
  summary: string;
  topFindings: Finding[];
  /** Total findings in the reading (restructure, 2026-11-05). */
  findingCount?: number;
  /** Titles of the findings beyond the free five — shown as a
   *  locked list so the visitor sees what the report holds. */
  lockedTitles?: string[];
  /** The reader's own traced lines (Adam, 2026-11-08): the scroll
   *  guide draws THESE, exactly as traced from their photo, so the
   *  illustration is their hand — not a generic chart. */
  traceNorm?: Record<string, Array<Array<[number, number]>>> | null;
  /** Sampled skin tones for the scroll guide's hand (all tiers). */
  skinTone?: { base: string; light: string; dark: string } | null;
  /** Crop/flip/mask record so every tier's video can outline
   *  the reader's real hand (Adam, 2026-12-01). */
  photoOverlay?: PhotoOverlayGeometry | null;
}

/** The basic tier's data (restructure, 2026-11-05): the top 5
 *  findings IN FULL plus the hand chart — nothing else. Mirrors
 *  eyeKnow's basic tier, which is server-shaped the same way. */
export interface PalmBasicData {
  handType: string;
  element: ElementName;
  handSide: HandSide;
  summary: string;
  findings: Finding[];
  traceNorm: PalmAnalysis["traceNorm"];
  skinTone?: { base: string; light: string; dark: string } | null;
  photoOverlay?: PhotoOverlayGeometry | null;
}

export interface PalmLineInput {
  state: string;
  confidence: number;
}

export interface PalmFindingSeed {
  key: string;
  title: string;
  confidence: number | null;
}

/** Scan facts stored on the device. This deliberately carries
 *  measurements, detected-line states/confidences, traces and
 *  preview seeds only — no generated report sentences. Report
 *  text is generated later, client-side, after the server
 *  confirms the matching entitlement. */
export interface PalmScanInputs {
  handType: string;
  element: ElementName;
  handSide: HandSide;
  palmShape: string;
  fingerLen: string;
  palmRatio: number;
  midPct: number;
  calibrated: boolean;
  quarterFound: boolean;
  palmMM: number | null;
  mmPerPx: number | null;
  fingerMM: number[] | null;
  thumbSize: string;
  thumbConfidence: number;
  fingerProfiles: FingerProfile[];
  mounts: { name: string; level: string }[];
  dominantMountName: string;
  lines: Record<string, PalmLineInput>;
  markingFacts: Array<{ lineId: string; kind: "break" | "chain" }>;
  heartFork: boolean;
  ridgePatterns: RidgePattern[];
  passedOverKeys: Array<"firmness" | "thumbSegments" | "faint">;
  photos?: { front: boolean; back: boolean; fingersFront: boolean; fingersBack: boolean; palmClose?: boolean };
  ridgeSource?: "whole-hand" | "close-up" | "mixed";
  thumbSegments?: ThumbSegments | null;
  backFingerAgrees?: boolean;
  backCloseupAgrees?: boolean;
  closeupUnassigned?: boolean;
  palmCloseupRegistered?: boolean;
  palmCloseupFoundNew?: string[];
  dominantHand?: "left" | "right" | null;
  thumbFlexibility?: "flexible" | "some" | "stiff" | null;
  palmFirmness?: "firm" | "medium" | "soft" | null;
  geometry: { fingerLenV: number[]; webV: number[]; fU: number[] };
  traceNorm: Record<string, Array<Array<[number, number]>>>;
  skinTone?: { base: string; light: string; dark: string } | null;
  photoOverlay?: PhotoOverlayGeometry | null;
  findingSeeds: PalmFindingSeed[];
}

export interface ServerReading {
  id: string;
  createdAt: number;
  /** The other palm of this one reading, when scanned. */
  pairId?: string;
  unlocked: boolean;
  /** Basic tier ($3): top 5 findings in full + the hand chart. */
  basic?: boolean;
  /** Supporter-gift discount flag: 10% off the full unlock. */
  giftDiscount?: boolean;
  preview: ServerPreview;
  data?: PalmAnalysis;
  basicData?: PalmBasicData;
  /** On-device scan facts for local readings and explicit
   *  share snapshots. Report text is generated from these
   *  only after server entitlement confirms the tier. */
  localInputs?: PalmScanInputs;
  localOnly?: boolean;
}

/** Confidence-first ordering (restructure, 2026-11-05): the
 *  reading is conducted from its most confident points. Descending
 *  by confidence, stable, with unrated (null) findings last in
 *  their original relative order. Returns a new array. */
export function sortByConfidence<T extends { confidence?: number | null }>(items: T[]): T[] {
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => {
      const ca = typeof a.item.confidence === "number" ? a.item.confidence : -1;
      const cb = typeof b.item.confidence === "number" ? b.item.confidence : -1;
      if (cb !== ca) return cb - ca;
      return a.i - b.i;
    })
    .map((w) => w.item);
}

/** First sentence of a finding's detail — the free preview trims
 *  each top finding to this; the full text waits for a tier. */
export function firstSentence(detail: string): string {
  const t = detail.trim();
  const m = t.match(/^[^.!?]+[.!?]/);
  return m ? m[0].trim() : t;
}

export function topFindingsFrom(a: PalmAnalysis): Finding[] {
  return sortByConfidence(a.findings).slice(0, 5);
}
