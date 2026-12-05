import { fingertipNoteFromRidges } from "./reading";
import {
  sortByConfidence,
  type ElementName,
  type Finding,
  type PalmAnalysis,
  type PalmBasicData,
  type PalmScanInputs,
  type ServerPreview,
  type ThumbSegments,
} from "./types";

/* Report text generation (Adam clarification, 2026-12-04):
 * scan analysis stores facts only. The functions in this
 * module turn those facts into report sentences and must be
 * called only after the server confirms the matching
 * entitlement: basic text after basic/full, full text and
 * full video narration after full. */

const ELEMENT_TEXT: Record<ElementName, string> = {
  Earth: "You are practical, grounded and reliable — happiest with work you can touch and finish, and slow to be moved once you've settled on a course. People trust you to follow through, and you value what's real over what's flashy.",
  Air: "You are quick with ideas and love to talk things through — analytical, curious, and at your best when a problem can be thought out and explained clearly. You need mental stimulation the way others need fresh air.",
  Fire: "You are energetic and enthusiastic — big-picture, confident and intuitive, keen to be busy and to lead. Your enthusiasms burn bright; the thing to watch is burning out when everything catches fire at once.",
  Water: "You are sensitive and imaginative — intuitive, empathetic and artistic, feeling deeply and noticing what others miss. Your palm's many fine lines go with that sensitivity: you pick up on atmosphere and feelings nobody says out loud.",
};

const MOUNT_LEAD: Record<string, string> = {
  Venus: "Warmth, energy and a love of life lead this reading",
  Jupiter: "Ambition, confidence and a wish to lead lead this reading",
  Saturn: "Seriousness, patience and a love of structure lead this reading",
  Apollo: "Creativity, beauty and a wish to be appreciated lead this reading",
  Mercury: "Communication, quick thinking and business sense lead this reading",
  Luna: "Imagination, intuition and sensitivity to mood lead this reading",
};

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

const lineWord = (s: string) => (s === "clear" ? "clearly" : "in a broken, patchy way");

export function thumbSegmentBalance(s: ThumbSegments): string {
  if (s.willPct >= 55)
    return `Measured from the back of your hand, your thumb's tip segment (Will — drive) is the longer one at about ${s.willPct}%, against ${s.logicPct}% for the second segment (Logic — clear thinking) — so drive leads, and thinking follows`;
  if (s.logicPct >= 55)
    return `Measured from the back of your hand, your thumb's second segment (Logic — clear thinking) is the longer one at about ${s.logicPct}%, against ${s.willPct}% for the tip segment (Will — drive) — so clear thinking leads, and drive follows`;
  return `Measured from the back of your hand, your thumb's two segments are near equal — about ${s.willPct}% tip (Will — drive) and ${s.logicPct}% second segment (Logic — clear thinking) — so drive and clear thinking balance each other`;
}

function lineDetail(id: string, state: string): string {
  switch (id) {
    case "heart": return state === "absent" ? "I can't make out a clear Heart line in your hand, so I'll say nothing about it rather than guess." : `You are warm and affectionate, and you show what you feel openly — I see that in your Heart line, running ${lineWord(state)} across the upper part of your palm.`;
    case "head": return state === "absent" ? "I can't make out a clear Head line in your hand, so I'll say nothing about it rather than guess." : `You make decisions with focus and clarity — I read that in your Head line, running ${lineWord(state)} across the middle of your palm.`;
    case "life": return state === "absent" ? "I can't make out a clear Life line in your hand. Where I can read it, it speaks to vitality and turning points." : `You have strong vitality, and your life turns at real turning points — I read that in your Life line, running ${lineWord(state)} around the pad at the base of your thumb.`;
    case "fate": return state === "absent" ? "I can't trace a clear Fate line in your hand — that usually means a self-directed life with no single fixed track, not a gap in the reading." : `You steer your own career, and your path feels chosen rather than given — I see that in your Fate line, running ${lineWord(state)} up the center of your palm.`;
    case "sun": return state === "absent" ? "I can't trace a clear Sun line in your hand — success for you would come through effort in your work and thinking, rather than a spotlight line." : `You are creative, and your work earns you recognition and appreciation — I look for that in your Sun line, running ${lineWord(state)} under your ring finger.`;
    case "mercury": return state === "absent" ? "I can't trace a clear Mercury line in your hand — that's a perfectly fine, neutral sign: this theme simply isn't dominant in your hand." : `You communicate well, think quickly, and have a head for business — I read that in your Mercury line, running ${lineWord(state)} toward your little finger.`;
    case "mars": return state === "absent" ? "I don't see a sister line running inside your Life line." : "An inner reserve — extra stamina and support when life gets hard. I see it here: a sister line running inside your Life line, the Line of Mars.";
    case "girdle": return state === "absent"
      ? "I don't see a Girdle line curving above your Heart line."
      : "Emotional sensitivity — feeling things deeply. I see a curved line above your Heart line, the Girdle of Venus, and I read it together with your Heart and Head lines. The old books read this line harshly, as excess; I read it simply as sensitivity.";
    default: return "";
  }
}

function tipBlend(inputs: PalmScanInputs): string {
  const counts = new Map<string, number>();
  for (const f of inputs.fingerProfiles) counts.set(f.tip, (counts.get(f.tip) || 0) + 1);
  const top = [...counts.entries()].sort((x, y) => y[1] - x[1])[0];
  if (!top) return "";
  return counts.size === 1
    ? `Every fingertip you show me is ${top[0]}.`
    : `Mostly ${top[0]} tips, with a mix — I read each finger on its own, never forcing one label.`;
}

function markingsText(inputs: PalmScanInputs): string[] {
  return inputs.markingFacts.map((m) => {
    const name = LINE_NAME[m.lineId] || m.lineId;
    const theme = LINE_THEME[m.lineId] || "that part of life";
    return m.kind === "break"
      ? `On your ${name} line I can see a break — the line stops and then starts again. I read that as an interruption or turning point in ${theme}; because the line continues after the break, I read recovery and a new start after it, not an ending.`
      : `On your ${name} line I can see a chained, link-like texture — instead of one smooth line, it looks like small links joined together. I read that as a stretch where ${theme} felt unsettled, tangled, or stop-and-start rather than steady.`;
  });
}

function passedOverText(inputs: PalmScanInputs): string[] {
  const out: string[] = [];
  for (const key of inputs.passedOverKeys) {
    if (key === "firmness" && !inputs.palmFirmness) out.push("How firm or soft your palm feels — I'd need your hand in mine for that, so I leave it out; how it looks, I note with low confidence.");
    if (key === "thumbSegments" && !inputs.thumbSegments) out.push("Your thumb's exact segment lengths — I judge those from the back of the hand, so here I have only its size and set.");
    if (key === "faint") out.push("Any line or mark too faint for me to trace — I pass it over rather than guess at it.");
  }
  return out;
}

function findingDetail(inputs: PalmScanInputs, key: string): string {
  const lines = Object.fromEntries(Object.entries(inputs.lines).map(([id, l]) => [id, lineDetail(id, l.state)]));
  const markings = markingsText(inputs);
  const chinha = inputs.heartFork
    ? ["A wonderful sign, this: your Heart line ends in a fork beneath your index finger, splitting toward three. I can see the fork clearly; a full three-way split I only claim where all three branches are unmistakable."]
    : [];
  switch (key) {
    case "element": return ELEMENT_TEXT[inputs.element];
    case "mount": return `${MOUNT_LEAD[inputs.dominantMountName] || "One theme leads this reading"}. I see it in your ${inputs.dominantMountName} pad — it stands out against the others, and it colours everything else I read. The quieter pads aren't lacking, just less dominant.`;
    case "thumb": return inputs.thumbSegments
      ? `Your thumb is ${inputs.thumbSize}. ${thumbSegmentBalance(inputs.thumbSegments)}.`
      : "Will (your drive) and Logic (your clear thinking) look near equal in your thumb — I'd judge the exact segment lengths from the back of your hand, so take this as a tendency, not a precise measure" + ` — and the thumb itself is ${inputs.thumbSize}.`;
    case "fingertips": {
      let detail = `${inputs.fingerProfiles.map((f) => `${f.name} leans toward ${f.worlds} — ${f.tip} tip, ${f.knots}`).join(". ")}. ${tipBlend(inputs)}`;
      if (inputs.backFingerAgrees) detail += " The back of your hand confirms the same tip shapes and joints.";
      if (inputs.backCloseupAgrees) detail += " The close-up of the backs of your fingers confirms the same tip shapes.";
      return detail;
    }
    case "ridges": return fingertipNoteFromRidges(inputs.ridgePatterns);
    case "heart": case "head": case "life": case "fate": case "sun": case "mercury": case "girdle": return lines[key] || "";
    case "markings": return markings.length ? `Traced markings: ${markings.join("; ")}.` : "No break or chain shows clearly on your major lines in this photo." + (chinha.length ? ` ${chinha.join(" ")}` : "");
    case "karma": return "I think of your hand in three layers. Your major lines are the slow-changing layer — the pattern already set in motion. Your smaller lines are the changeable layer — shaped by what you do now. And the pads of your palm are the deep storehouse, changed only by long, steady effort. That's why, if you show me your hand again in a later photograph, your smaller lines may have changed while the major ones hold their course.";
    default: return "";
  }
}

function generatedFindings(inputs: PalmScanInputs): Finding[] {
  return sortByConfidence(inputs.findingSeeds.map((s) => ({
    title: s.title,
    detail: findingDetail(inputs, s.key),
    confidence: s.confidence,
  })));
}

/** Preview only: detected facts and titles, no report meanings. */
export function previewFromInputs(inputs: PalmScanInputs): ServerPreview {
  const sorted = sortByConfidence(inputs.findingSeeds);
  const detected = Object.values(inputs.lines).filter((l) => l.state !== "absent").length;
  return {
    handType: inputs.handType,
    element: inputs.element,
    handSide: inputs.handSide,
    summary: `${inputs.element} hand · ${detected} traced line${detected === 1 ? "" : "s"} found`,
    topFindings: sorted.slice(0, 5).map((s) => ({
      title: s.title,
      detail: s.key in inputs.lines && inputs.lines[s.key]?.state === "absent"
        ? "Not clearly traced in this scan."
        : "Detected in your scan — unlock to read it.",
      confidence: s.confidence,
    })),
    findingCount: sorted.length,
    lockedTitles: sorted.slice(5).map((s) => s.title),
    traceNorm: inputs.traceNorm ?? null,
    skinTone: inputs.skinTone ?? null,
    photoOverlay: inputs.photoOverlay ?? null,
  };
}

/** Basic report generation. Call only after basic/full entitlement. */
export function generateBasicReport(inputs: PalmScanInputs): PalmBasicData {
  return {
    handType: inputs.handType,
    element: inputs.element,
    handSide: inputs.handSide,
    summary: ELEMENT_TEXT[inputs.element],
    findings: generatedFindings(inputs).slice(0, 5),
    traceNorm: inputs.traceNorm,
    skinTone: inputs.skinTone ?? null,
    photoOverlay: inputs.photoOverlay ?? null,
  };
}

/** Full report generation. Call only after full entitlement. */
export function generateFullReport(inputs: PalmScanInputs): PalmAnalysis {
  const lines: PalmAnalysis["lines"] = Object.fromEntries(
    Object.entries(inputs.lines).map(([id, l]) => [id, { state: l.state, confidence: l.confidence, detail: lineDetail(id, l.state) }]),
  );
  const markings = markingsText(inputs);
  const chinha = inputs.heartFork
    ? ["A wonderful sign, this: your Heart line ends in a fork beneath your index finger, splitting toward three. I can see the fork clearly; a full three-way split I only claim where all three branches are unmistakable."]
    : [];
  const nameList = (ids: string[]) => {
    const names = ids.map((id) => LINE_NAME[id] || id);
    return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
  };
  return {
    handType: inputs.handType,
    element: inputs.element,
    handSide: inputs.handSide,
    summary: ELEMENT_TEXT[inputs.element],
    findings: generatedFindings(inputs),
    palmShape: inputs.palmShape,
    fingerLen: inputs.fingerLen,
    palmRatio: inputs.palmRatio,
    midPct: inputs.midPct,
    calibrated: inputs.calibrated,
    quarterFound: inputs.quarterFound,
    palmMM: inputs.palmMM,
    mmPerPx: inputs.mmPerPx,
    fingerMM: inputs.fingerMM,
    thumb: {
      size: inputs.thumbSize,
      balance: inputs.thumbSegments
        ? thumbSegmentBalance(inputs.thumbSegments)
        : "Will (your drive) and Logic (your clear thinking) look near equal in your thumb — I'd judge the exact segment lengths from the back of your hand, so take this as a tendency, not a precise measure",
      flexibility: "How far your thumb bends back, I can't tell without your hand in mine — that takes touch — so I leave it out rather than guess",
    },
    fingerProfiles: inputs.fingerProfiles,
    mounts: inputs.mounts,
    lines,
    markings,
    chinha,
    unions: "Significant emotional bonds — never a literal count of relationships. The short lines on the edge of your palm under your little finger point to them; they're the hardest for me to judge from a photograph, so I read them lightly.",
    rascettes: "The bracelet lines at your wrist show how settled the base of your hand looks. Clear, even lines read as steadiness; chained or broken-looking lines read as a harder-earned, less settled stretch.",
    girdleNote: lineDetail("girdle", inputs.lines.girdle?.state || "absent"),
    karmaNote: findingDetail(inputs, "karma"),
    fingertipNote: fingertipNoteFromRidges(inputs.ridgePatterns),
    ridgePatterns: inputs.ridgePatterns,
    passedOver: passedOverText(inputs),
    photos: inputs.photos,
    ridgeSource: inputs.ridgeSource,
    thumbSegments: inputs.thumbSegments ?? null,
    backFingerNote: inputs.backFingerAgrees ? "The back of your hand confirms the same tip shapes and joints." : null,
    backCloseupNote: inputs.backCloseupAgrees ? "The close-up of the backs of your fingers confirms the same tip shapes." : null,
    closeupNote: inputs.closeupUnassigned
      ? "You added a close-up of your fingertips, but its ridges couldn't be separated finger by finger, so the patterns from your palm photo stand."
      : null,
    palmCloseupNote: inputs.photos?.palmClose
      ? inputs.palmCloseupRegistered
        ? "Your lines were read from the close-up of your palm — your first photo fixed the shape of your hand and where everything sits, and the close-up, matched to it point by point, drew the lines."
          + (inputs.palmCloseupFoundNew?.length ? ` It brought out your ${nameList(inputs.palmCloseupFoundNew)} line${inputs.palmCloseupFoundNew.length > 1 ? "s" : ""}, which the first photo couldn't show.` : "")
        : "Your palm close-up couldn't be matched to your first photo, so your lines stand as the first photo read them."
      : null,
    dominantHand: inputs.dominantHand ?? null,
    thumbFlexibility: inputs.thumbFlexibility ?? null,
    palmFirmness: inputs.palmFirmness ?? null,
    geometry: inputs.geometry,
    traceNorm: inputs.traceNorm,
    skinTone: inputs.skinTone ?? null,
    photoOverlay: inputs.photoOverlay ?? null,
  };
}

const KEY_BY_TITLE: Record<string, string> = {
  Thumb: "thumb",
  "Fingertips, tip by tip": "fingertips",
  "Fingertip ridge patterns": "ridges",
  "Heart line": "heart",
  "Head line": "head",
  "Life line — vitality, never lifespan": "life",
  "Fate line": "fate",
  "Sun line": "sun",
  "Mercury line": "mercury",
  "Girdle of Venus — sensitivity": "girdle",
  "Subtle details": "markings",
  "Three layers: what changes and what holds": "karma",
};

/** Import a legacy server-stored analysis into local scan facts,
 *  stripping generated report sentences. Legacy marking prose is
 *  reduced back to break/chain facts where it can be recognised. */
export function inputsFromLegacyAnalysis(a: PalmAnalysis): PalmScanInputs {
  const dominantMountName = [...(a.mounts || [])].sort((x, y) => (x.level === "prominent" ? -1 : y.level === "prominent" ? 1 : 0))[0]?.name || "Venus";
  const markingFacts: PalmScanInputs["markingFacts"] = [];
  for (const m of a.markings || []) {
    const lower = m.toLowerCase();
    const lineId = Object.keys(LINE_NAME).find((id) => lower.includes(`${LINE_NAME[id].toLowerCase()} line`));
    if (!lineId) continue;
    if (lower.includes("break")) markingFacts.push({ lineId, kind: "break" });
    if (lower.includes("chain")) markingFacts.push({ lineId, kind: "chain" });
  }
  return {
    handType: a.handType,
    element: a.element,
    handSide: a.handSide,
    palmShape: a.palmShape,
    fingerLen: a.fingerLen,
    palmRatio: a.palmRatio,
    midPct: a.midPct,
    calibrated: a.calibrated,
    quarterFound: a.quarterFound,
    palmMM: a.palmMM,
    mmPerPx: a.mmPerPx,
    fingerMM: a.fingerMM,
    thumbSize: a.thumb?.size || "well-proportioned",
    thumbConfidence: a.findings?.find((f) => f.title === "Thumb")?.confidence ?? 70,
    fingerProfiles: a.fingerProfiles || [],
    mounts: a.mounts || [],
    dominantMountName,
    lines: Object.fromEntries(Object.entries(a.lines || {}).map(([id, l]) => [id, { state: l.state, confidence: l.confidence }])),
    markingFacts,
    heartFork: (a.chinha || []).length > 0,
    ridgePatterns: a.ridgePatterns || [],
    passedOverKeys: ["firmness", "thumbSegments", "faint"],
    photos: a.photos,
    ridgeSource: a.ridgeSource,
    thumbSegments: a.thumbSegments ?? null,
    backFingerAgrees: Boolean(a.backFingerNote),
    backCloseupAgrees: Boolean(a.backCloseupNote),
    closeupUnassigned: Boolean(a.closeupNote),
    palmCloseupRegistered: Boolean(a.palmCloseupNote && !a.palmCloseupNote.includes("couldn't be matched")),
    palmCloseupFoundNew: [],
    dominantHand: a.dominantHand ?? null,
    thumbFlexibility: a.thumbFlexibility ?? null,
    palmFirmness: a.palmFirmness ?? null,
    geometry: a.geometry,
    traceNorm: a.traceNorm || {},
    skinTone: a.skinTone ?? null,
    photoOverlay: a.photoOverlay ?? null,
    findingSeeds: (a.findings || []).map((f) => ({
      key: KEY_BY_TITLE[f.title] || (f.title.endsWith(" hand") ? "element" : f.title.startsWith("Strongest pad:") ? "mount" : f.title.toLowerCase()),
      title: f.title,
      confidence: f.confidence ?? null,
    })),
  };
}
