import type { PalmAnalysis } from "./types";

const RIDGE_TENDENCY: Record<string, string> = {
  loop: "You tend to go with the flow — adaptable, sociable and responsive, bending with circumstances rather than fighting them",
  whorl: "You hold your own counsel — individualistic, immersed in your own ideas, and slow to change your mind once it is made up",
  arch: "You are practical and steady — reliable, hands-on and constant, and slow to open up to new people or changes",
  "tented arch": "You run intense and high-energy — passionate, competitive, and quick to catch fire about something",
  composite: "You see more than one side of things — open-minded and diplomatic, adaptable, though sometimes torn between two courses",
};

const RIDGE_SHAPE: Record<string, string> = {
  loop: "the ridges enter from one side, curve around, and leave from the same side",
  whorl: "the ridges circle around a center point",
  arch: "the ridges rise gently across the fingertip like a low hill",
  "tented arch": "the ridges rise to a sharper peak in the middle",
  composite: "two ridge patterns sit together on the same fingertip",
};

function ridgePatternLines(a: PalmAnalysis): string[] {
  return (a.ridgePatterns || []).map((r) =>
    r.resolvable && r.pattern
      ? `${r.finger}: I can see a ${r.pattern} pattern${r.source === "close-up" ? " in your fingertip close-up" : ""} — ${RIDGE_SHAPE[r.pattern] || "the ridge flow is clear enough to name"} (confidence ${r.confidence}%). ${RIDGE_TENDENCY[r.pattern]}. It colours the finger it sits on.`
      : `${r.finger}: couldn't be read from this photo (${r.note}) — no pattern is guessed for it.`
  );
}

/** Rebuild the fingertip-ridge summary line from merged ridge patterns.
 *  Used when close-up patterns replace whole-hand ones, so the stored
 *  summary never goes stale. Close-up-sourced fingers are marked. */
export function fingertipNoteFromRidges(ridges: PalmAnalysis["ridgePatterns"]): string {
  const entries = ridges.map((r) =>
    r.resolvable && r.pattern
      ? `${r.finger}: ${r.note}${r.source === "close-up" ? " (from your close-up)" : ""}`
      : `${r.finger}: couldn't be read (${r.note})`
  );
  const resolved = ridges.filter((r) => r.resolvable && r.pattern);
  if (resolved.length > 0)
    return `Your fingertip ridges, read finger by finger: ${entries.join("; ")}. No pattern is claimed for a finger whose ridges don't show clearly.`;
  return `No fingertip ridge pattern could be read (${entries.join("; ")}). No pattern is guessed here.`;
}

const MOUNT_POSITION: Record<string, string> = { Venus: "at the base of your thumb", Jupiter: "under your index finger", Saturn: "under your middle finger", Apollo: "under your ring finger", Mercury: "under your little finger", Luna: "on the outer edge of your palm" };
const MOUNT_MEANING: Record<string, string> = { Venus: "warmth, energy and love of life", Jupiter: "ambition, confidence and a wish to lead", Saturn: "seriousness, patience and love of structure", Apollo: "creativity, beauty and a wish to be appreciated", Mercury: "communication, quick thinking and business sense", Luna: "imagination, intuition and sensitivity to mood" };
const MOUNT_LEVEL: Record<string, string> = { prominent: "stands out strongly", "well-developed": "well developed", quiet: "quiet" };

/** Self-reported thumb flexibility, in the report's plain voice.
 *  Traditional tendencies only — never harsh old-book wording. */
const THUMB_FLEX_SENTENCE: Record<string, string> = {
  flexible: "Your thumb bends back easily, which traditionally goes with an adaptable nature — generous, and open to others' influence",
  some: "Your thumb bends a little, which traditionally goes with a balance of give and hold — adaptable when it matters, steady when it counts",
  stiff: "Your thumb barely bends, which traditionally goes with a determined nature — cautious, and holding your ground once you've decided",
};

/** Self-reported palm firmness, in the report's plain voice. */
const PALM_FIRM_SENTENCE: Record<string, string> = {
  firm: "Your palm feels firm, which traditionally goes with an energetic, resilient and practical nature.",
  medium: "Your palm feels in between firm and soft, which traditionally goes with a balance of energy and sensitivity.",
  soft: "Your palm feels soft, which traditionally goes with a sensitive, refined nature — and a more restful pace.",
};

/** Prefix of the stored firmness passed-over item, filtered out at
 *  render time (and by the PATCH merge) once firmness is answered. */
const FIRMNESS_PASSED_OVER_PREFIX = "How firm or soft your palm feels";

/** One finger's detail box (Adam, 2026-11-30): the fingertip
 *  type icon plus the detailed text, tappable to flash that
 *  specific finger on the hand guide. */
export interface FingerCard {
  name: string;
  tip: string;
  detail: string;
  part: string;
}

export interface Section { kicker: string; title: string; body: string[]; fingerCards?: FingerCard[] }

/** Adam, 2026-11-30: the lifespan disclaimer wording is removed
 *  from the reading. New scans no longer generate it; this strips
 *  it from readings stored before the change. */
export function stripRemovedWording(s: string): string {
  return (s || "")
    .replace(/\s*—\s*never (?:to )?how long you will live\s*—\s*/g, " — ")
    .replace(/\s*—\s*never (?:to )?how long you will live\./g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

/** A finding's meaning with the anatomy stripped out (Adam,
 *  2026-11-08): details are written meaning-first ("Warmth,
 *  affection… — I see them in your Heart line…"), so the meaning
 *  is what stands before the attribution. Returns null when the
 *  meaning cannot be separated from the part it was read from —
 *  absences and pure descriptions never enter the prediction. */
const ANATOMY = /\b(heart|head|life|fate|sun|mercury|mars) line\b|\bmount\b|\bthumb\b|\bfinger|\bpalm\b|\bwrist\b|\bridge|\bbracelet|\bknuckle/i;
export function meaningOf(detail: string): string | null {
  let s = stripRemovedWording(detail || "");
  if (!s) return null;
  const firstSentence = (s.match(/^[^.!?]+[.!?]/) || [s])[0].trim();
  s = firstSentence;
  const attr = s.indexOf(" — I ");
  if (attr > 0) s = s.slice(0, attr);
  if (ANATOMY.test(s)) {
    const lead = (firstSentence.split(" — ")[0].split(": ")[0] || "").trim();
    if (lead.length >= 18 && !ANATOMY.test(lead)) s = lead; else return null;
  }
  s = s.replace(/\s+/g, " ").trim();
  if (s.length < 18) return null;
  if (!/[.!?…]$/.test(s)) s += ".";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const LEVEL_RANK: Record<string, number> = { prominent: 3, "well-developed": 2, quiet: 1 };

/** The whole reading combined into one general prediction
 *  (Adam, 2026-11-08): every detail the reading found — mounts,
 *  lines, fingertips, the findings themselves — woven together
 *  as statements about the person and what lies ahead, with no
 *  mention of the parts they were read from. */
export function combinedPrediction(a: PalmAnalysis): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const cores: string[] = [];
  const push = (raw: string | null | undefined) => {
    if (!raw) return;
    const key = raw.toLowerCase().replace(/[^a-z ]/g, "").split(" ").slice(0, 5).join(" ");
    if (seen.has(key)) return;
    if (cores.some((c) => raw.toLowerCase().includes(c))) return;
    if (a.summary && a.summary.toLowerCase().includes(raw.toLowerCase().slice(0, 30))) return;
    seen.add(key);
    out.push(raw);
  };
  const topMount = [...(a.mounts || [])].sort((x, y) => (LEVEL_RANK[y.level] || 0) - (LEVEL_RANK[x.level] || 0))[0];
  if (topMount && MOUNT_MEANING[topMount.name]) { push(`At your core, you run on ${MOUNT_MEANING[topMount.name]}.`); cores.push(MOUNT_MEANING[topMount.name].toLowerCase()); }
  const findings = [...(a.findings || [])].sort((x, y) => (y.confidence ?? 0) - (x.confidence ?? 0));
  for (const f of findings.slice(0, 6)) push(meaningOf(f.detail));
  for (const id of ["heart", "head", "life", "fate", "sun", "mercury", "mars"]) push(meaningOf(a.lines[id]?.detail || ""));
  let ridges = 0;
  for (const r of a.ridgePatterns || []) {
    if (ridges >= 2) break;
    if (r.resolvable && r.pattern && RIDGE_TENDENCY[r.pattern]) { push(`${RIDGE_TENDENCY[r.pattern]}.`); ridges++; }
  }
  return out.slice(0, 10);
}

export function buildSections(a: PalmAnalysis): Record<"overview" | "hand" | "lines" | "signs", Section[]> {
  const overview: Section[] = [
    { kicker: "The Hand", title: `${a.handType}`, body: [a.summary, ...(a.dominantHand ? [a.dominantHand === a.handSide ? "This is your dominant hand — the hand that shows the life you've built." : "This is your non-dominant hand, so I'm reading the pattern you started with — have your dominant hand read too, for the life you've built on it."] : [])] },
    { kicker: "The whole picture", title: "Your reading, taken together", body: (() => { const p = combinedPrediction(a); const half = Math.ceil(p.length / 2); return ["One golden rule runs through everything I read: I never judge a sign on its own. So here is the whole of it taken together — everything I found, woven into one picture of you and of what lies ahead.", p.slice(0, half).join(" "), p.slice(half).join(" "), a.karmaNote].filter((x) => x && x.trim().length > 0); })() },
  ];
  const hand: Section[] = [
    { kicker: "Measure", title: a.calibrated ? "Your hand, measured true" : "Measured by proportion", body: [a.calibrated ? `You laid a quarter flat beside your palm, so I can give your finger lengths in real millimetres: ${(a.fingerMM || []).join(" mm, ")} mm (index, middle, ring, little fingers). A quarter is exactly 24.26 mm across — that's what turns the photograph's proportions into true measures.` : "Next time you have your hand read, lay a US quarter flat beside it, fully in frame, and I'll be able to give you millimetres (a quarter is exactly 24.26 mm across). This time, every measure is a proportion of your own hand — the reading itself is unchanged, only the scale is relative."] },
    { kicker: "Hand type", title: a.handType, body: [`Your element is where I start for temperament — not a destiny, and nothing to do with your star sign.`, `Your palm runs about ${a.palmRatio} times as long as it is wide, and your middle finger is ${a.midPct}% of your palm's length. As a rough guide, I count fingers long at about 80–85% or more, and short at about 75% or less — and a hand near the boundary, I read as a blend of its two nearest types.`, ...(a.palmFirmness ? [PALM_FIRM_SENTENCE[a.palmFirmness]] : [])] },
    { kicker: "The mounts", title: "The pads of your hand", body: ["One of these pads colours everything else I see in your hand — let me take you through them.", ...a.mounts.map((m) => `${m.name} (${MOUNT_POSITION[m.name] || "on your palm"}) — ${MOUNT_LEVEL[m.level] || m.level}: ${MOUNT_MEANING[m.name] || "part of the hand's overall balance"}.`), "Those are the mounts — the raised pads of your palm."] },
    { kicker: "The thumb", title: "Your thumb: drive and clear thinking", body: ["I think of your thumb as the engine: your lines show direction, but your thumb shows follow-through. Even the clearest lines don't get far without the drive to act on them.", `Your thumb is ${a.thumb.size}. ${a.thumb.balance}. ${a.thumbFlexibility ? THUMB_FLEX_SENTENCE[a.thumbFlexibility] : a.thumb.flexibility}.`] },
    { kicker: "The fingers, tip by tip", title: "Your fingers, one by one", body: ["Each finger, I read in three stretches: the fingertip for ideas and ideals, the middle for practical everyday life, and the base for physical needs and comfort.", a.fingerProfiles.map((f) => `${f.name} leans toward ${f.worlds} — ${f.tip} tip, ${f.knots}.`).join(" "), "Finger shapes come in seven broad types, but most real hands are a blend — I read yours finger by finger, never forcing one label on the whole hand.", ...(a.backFingerNote ? [a.backFingerNote] : []), ...(a.backCloseupNote ? [a.backCloseupNote] : [])],
      fingerCards: a.fingerProfiles.map((f, i) => {
        const r = a.ridgePatterns[i];
        const ridge = r && r.resolvable && r.pattern
          ? ` Fingertip pattern: ${r.pattern} (confidence ${r.confidence}%). ${RIDGE_TENDENCY[r.pattern]}.`
          : r ? ` Fingertip pattern: couldn't be read from this photo (${r.note}).` : "";
        return { name: f.name, tip: f.tip, part: `finger-${i}`, detail: `${f.name} leans toward ${f.worlds} — ${f.tip} tip, ${f.knots}.${ridge}` };
      }) },
    { kicker: "Fingertip patterns", title: a.ridgePatterns.some((r) => r.resolvable) ? "What your fingertips tell me" : "Some I can't make out", body: [...ridgePatternLines(a), ...(a.ridgeSource === "close-up" ? ["These patterns were read from a close-up of your fingertips, which shows the ridges more clearly than the whole-hand photo."] : a.ridgeSource === "mixed" ? ["These patterns were read from a close-up of your fingertips where it was clear; the rest still come from your palm photo."] : []), ...(a.closeupNote ? [a.closeupNote] : []), "Take these as tendencies, weighed with everything else I see in your hand — never a verdict, and never a diagnosis. And where I can't make out a finger's ridges in this photograph, I claim no pattern for it."],
      fingerCards: a.ridgePatterns.map((r, i) => ({
        name: r.finger,
        tip: a.fingerProfiles[i]?.tip || "conical",
        part: `fingertip-${i}`,
        detail: ridgePatternLines(a)[i] || `${r.finger}: couldn't be read from this photo (${r.note}).`,
      })) },
  ];
  const lineOrder = ["heart", "head", "life", "fate", "sun", "mercury", "mars"] as const;
  const lineTitles: Record<string, string> = { heart: "Heart line", head: "Head line", life: "Life line", fate: "Fate line", sun: "Sun line", mercury: "Mercury line", mars: "Line of Mars" };
  const lines: Section[] = lineOrder.map((id) => ({
    kicker: "Major & minor lines",
    title: lineTitles[id],
    body: [stripRemovedWording(a.lines[id]?.detail || "") || "No clear line could be traced here in this photograph."],
  }));
  if (a.palmCloseupNote) lines.unshift({ kicker: "Close-up", title: "Your palm, up close", body: [a.palmCloseupNote] });
  lines.push({ kicker: "Timing", title: "When things fall — the ages I read", body: ["When I give you an age, take it as a rough guide, never an exact date. I work it out from where a mark sits along the line: the start of a line is childhood, the far end is later life. Along your Life line, I divide the run into seven-year stretches, or use set markers at ages 6, 12, 18, 24, 30, 36, 43, 51, 60 and 70. Along your Fate line, the wrist is around age 5, where it crosses your Head line is around 35, where it crosses your Heart line is around 50 (some readers say 55 — there's no agreement, and I use 50), and the base of your middle finger is around 70. A second check, counting years along the finger segments, I only use as a 'period to watch', checked against the palm lines — never as a dated event. And always check any date I give you against something you already know happened, before you trust it."] });
  const signs: Section[] = [
    { kicker: "Markings", title: "Breaks, chains and the small signs", body: ["Here is how I read the small marks. A break is where a line stops and starts again: I read it as an interruption or turning point on that line's theme, and if the line runs clear afterward, I read recovery after the break. A chain is where a line looks like small links joined together instead of one smooth line: I read that as a stretch where that part of life felt unsettled, tangled, or stop-and-start. An island is a small split in a line that rejoins: I read it as energy divided for a while. A fork is where a line splits into two: I read it as two directions or two outlets opening up. A square around a break is read as protection around a difficult stretch. For every mark I check three things: which line it is on, roughly where along the line it falls, and whether the line looks clear or troubled after it.", ...(a.markings.length ? a.markings : ["On your major lines, I don't see a break or chain clearly enough to claim one, so I am not inventing a small sign where the photograph does not show it."])] },
    ...(a.chinha.length ? [{ kicker: "Shaped marks", title: "Shaped marks that can outrank lines", body: a.chinha }] : []),
    { kicker: "Sensitivity", title: "The Girdle line", body: [a.girdleNote] },
    { kicker: "Relationships", title: "Love lines and wrist lines", body: [a.unions, (a.rascettes || "").includes("Never a count of years") ? "The bracelet lines at your wrist show how settled the base of your hand looks. Clear, even lines read as steadiness; chained or broken-looking lines read as a harder-earned, less settled stretch." : a.rascettes, "These lines are read last on purpose, so the whole reading doesn't collapse into just one topic."] },
  ];
  return { overview, hand, lines, signs };
}

export function comparisonText(left: PalmAnalysis | null, right: PalmAnalysis | null): string {
  if (!left || !right) return "Scan both hands and the comparison appears here. The hand you use most shows the life you've built; the other shows what you started with. Left or right as such means nothing — which hand leads is what matters.";
  const dom = left.dominantHand ?? right.dominantHand ?? null;
  const domSentence = dom ? ` Your dominant hand is your ${dom} hand — the life you've built.` : "";
  if (left.element === right.element) return `Both your hands share a ${left.element} frame — a life lived close to the pattern you started with. The interesting part is in the differences between your hands, not what they share.${domSentence}`;
  return `Your hands differ in frame — your ${left.handSide} hand is ${left.element}, your ${right.handSide} hand is ${right.element}. Think of it this way: one hand shows what you started with, the other shows what you've made of it. A sign that appears only on your more developed hand is something you've built through your own actions. A sign only on the other hand is a tendency not yet expressed — or one you've already overcome.${domSentence}`;
}
