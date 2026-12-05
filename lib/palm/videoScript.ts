import { sortByConfidence, type PalmAnalysis } from "./types";

/** The reading video's scene script (Adam, 2026-11-30): the
 *  hand is outlined first, then its type, then the fingers and
 *  tip shapes, then the lines and signs that were found — each
 *  scene narrated in the fortune-teller voice while the part
 *  being talked about lights up on the hand. Pure and
 *  testable: the player only renders what this returns. */

export interface VideoScene {
  id: string;
  kind: "cover" | "intro" | "outline" | "type" | "fingers" | "line" | "signs" | "outro";
  title: string;
  narration: string;
  /** Chart part to light up: whole, fingers, fingertips, marks,
   *  or a line id (heart, head, life, fate, sun, mercury…). */
  highlight: string;
  /** Locked outro only: the parts of this hand the full
   *  reading covers, named without their readings. */
  parts?: string[];
}

export interface VideoInput {
  handType: string;
  element: string;
  handSide: string;
  summary: string;
  tier: "locked" | "basic" | "unlocked";
  analysis?: PalmAnalysis | null;
  findings: Array<{ title: string; detail: string; confidence?: number | null }>;
  /** Traced lines actually found by the scan. A line scene is
   *  made only for a line with a real trace (Adam,
   *  2026-12-01: only show things that are found). */
  traceNorm?: Record<string, Array<Array<[number, number]>>> | null;
  /** Titles of findings beyond the free five (locked tier):
   *  names only, so the preview outro can say which parts of
   *  the hand the full reading covers. */
  lockedTitles?: string[];
}

const UNSEEN = /not visible|absent|missing|unseen|not seen|not found|not detected|not resolvable|unresolved|couldn['’]?t|could not|can['’]?t|cannot|don['’]?t see|do not see|isn['’]?t clear|not clear enough|too (faint|blurred|small|weak)|don['’]?t show clearly|doesn['’]?t show|no .* (line )?(shows|found|visible)|no pattern (is )?(guessed|claimed)|claim no pattern|never guessed|rather than guess|pass .* over/i;

function firstSeenSentence(text: string): string {
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  for (const sentence of sentences) {
    if (!UNSEEN.test(sentence)) return sentence;
  }
  return "";
}

/** Up to `n` sentences about what was seen, for the full
 *  reading's longer scenes. */
function seenSentences(text: string, n: number): string {
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
  const picked: string[] = [];
  for (const sentence of sentences) {
    if (UNSEEN.test(sentence)) continue;
    picked.push(sentence);
    if (picked.length >= n) break;
  }
  return picked.join(" ");
}

function lineFound(input: VideoInput, id: string): boolean {
  const a = input.analysis;
  if (a?.lines?.[id]) {
    const line = a.lines[id];
    if (!line.detail || UNSEEN.test(line.state || "") || !firstSeenSentence(line.detail)) return false;
  }
  if (input.traceNorm) {
    const segs = input.traceNorm[id];
    if (!segs || !segs.some((s) => s.length >= 2)) return false;
  }
  return true;
}

const LINE_ORDER = ["heart", "head", "life", "fate", "sun", "mercury", "mars", "girdle", "marriage", "rascettes"];
const LINE_LABEL: Record<string, string> = {
  heart: "The Heart line", head: "The Head line", life: "The Life line",
  fate: "The Fate line", sun: "The Sun line", mercury: "The Mercury line",
  mars: "The Line of Mars", girdle: "The Girdle line",
  marriage: "The relationship lines", rascettes: "The bracelet lines",
};

function lineIdForTitle(title: string): string | null {
  const t = title.toLowerCase();
  for (const id of LINE_ORDER) if (t.includes(id)) return id;
  if (t.includes("relationship") || t.includes("union")) return "marriage";
  if (t.includes("bracelet")) return "rascettes";
  return null;
}

function hasTrace(input: VideoInput, id: string): boolean {
  const segs = input.traceNorm?.[id];
  return !!segs?.some((s) => s.length >= 2);
}

/** Lines the locked preview may show: only lines with a
 *  found state and, when traces are present, a real trace.
 *  The preview names these lines as detected; it never
 *  narrates what they mean (Adam, 2026-12-04). */
function detectedLineIds(input: VideoInput): string[] {
  const a = input.analysis;
  if (a?.lines) {
    return LINE_ORDER
      .filter((id) => a.lines[id] && lineFound(input, id))
      .sort((x, y) => (a.lines[y].confidence || 0) - (a.lines[x].confidence || 0));
  }
  if (input.traceNorm) {
    return LINE_ORDER.filter((id) => {
      if (!hasTrace(input, id)) return false;
      const finding = input.findings.find((f) => lineIdForTitle(f.title) === id);
      return !finding || !!firstSeenSentence(finding.detail);
    });
  }
  return [];
}

const COUNT_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];

function countWord(n: number): string {
  return COUNT_WORDS[n] || String(n);
}

/** Locked-preview teasers (Adam, 2026-12-04): prediction-
 *  style questions tied only to a detected line, naming a
 *  traditional past/future life-event area without giving
 *  the line's meaning or a detailed prediction. The Life
 *  line teaser stays on vitality/energy only. */
const LOCKED_LINE_TEASER: Record<string, string> = {
  heart: "a past bond still echoes into your choices",
  head: "a decision ahead will test your clarity",
  life: "your energy is shifting toward a new season",
  fate: "a turn in your work is coming",
  sun: "recognition is closer than you think",
  mercury: "your words are about to open a door",
  mars: "you will need your reserve soon",
  girdle: "your sensitivity catches what others miss",
  marriage: "a bond is deepening",
  rascettes: "your footing is steadier than it feels",
};

function lockedLineNarration(id: string, index: number, total: number): string {
  const teaser = LOCKED_LINE_TEASER[id] || "its story is waiting";
  const label = LINE_LABEL[id] || id;
  const prefix = total > 1 && index === 0 ? "First, "
    : total > 1 && index === total - 1 ? "And " : "";
  const text = `${prefix}${label} — ${teaser}.`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function clean(text: string): string {
  return text.replace(/\s+/g, " ").replace(/—/g, ", ").trim();
}

/** What each found line leads with, so the video can be
 *  themed to what this person's reading actually shows
 *  (Adam, 2026-12-01: each video personalized from the
 *  reading). Only a found line can set the theme. */
const LINE_THEME: Record<string, string> = {
  heart: "love",
  head: "clarity of mind",
  life: "vitality",
  fate: "purpose",
  sun: "recognition",
  mercury: "expression",
  mars: "courage",
  girdle: "sensitivity",
  marriage: "partnership",
  rascettes: "grounding",
};

function themeLineId(input: VideoInput): string | null {
  const a = input.analysis ?? null;
  if (a && a.lines) {
    const present = LINE_ORDER
      .filter((id) => a.lines[id] && lineFound(input, id))
      .sort((x, y) => (a.lines[y].confidence || 0) - (a.lines[x].confidence || 0));
    return present[0] || null;
  }
  const found = sortByConfidence(input.findings)
    .map((f) => ({ f, id: lineIdForTitle(f.title) }))
    .find((x) => x.id && lineFound(input, x.id) && firstSeenSentence(x.f.detail));
  return found?.id || null;
}

export function buildVideoScript(input: VideoInput): VideoScene[] {
  const scenes: VideoScene[] = [];
  const a = input.analysis ?? null;
  const locked = input.tier === "locked";
  const detectedIds = locked ? detectedLineIds(input) : [];
  const detectedLabels = detectedIds.map((id) => LINE_LABEL[id] || id);

  // The cover frame social sites show as the video's image
  // (Adam, 2026-12-01): "I have an Earth hand. See what's
  // written in your palm…" — personalized to the reader's
  // own element, and first in the video so it is the frame
  // a feed picks up.
  const article = /^[aeiou]/i.test(input.element) ? "an" : "a";
  scenes.push({
    id: "cover", kind: "cover",
    title: `I have ${article} ${input.element} hand.`,
    narration: "", highlight: "whole",
  });

  // The preview is a 15-second teaser (Adam, 2026-12-01):
  // no intro clip, short narrations throughout.
  if (!locked) scenes.push({ id: "intro", kind: "intro", title: "Palm Reading", narration: "", highlight: "whole" });

  scenes.push({
    id: "outline", kind: "outline", title: "Your hand",
    narration: locked
      ? (detectedIds.length ? "Come close. Watch your lines being traced." : "Come close. See your hand.")
      : clean(`Come close, and let me see your hand. This is your ${input.handSide} hand, and it has a story to tell.`),
    highlight: "whole",
  });

  const themeId = themeLineId(input);
  const theme = themeId ? LINE_THEME[themeId] : null;

  scenes.push({
    id: "type", kind: "type", title: `${input.element} hand`,
    narration: locked
      ? (detectedIds.length
        ? `Your ${input.element} hand — ${countWord(detectedIds.length).toLowerCase()} ${detectedIds.length === 1 ? "line" : "lines"} traced. Here is what they hint at.`
        : `Your ${input.element} hand is ready.`)
      : clean(`${input.handType}. ${seenSentences(input.summary, 2)}${theme ? ` And the strongest thread in this hand is ${theme}.` : ""}`),
    highlight: "whole",
  });

  // Fingers and tip shapes — full readings only; the
  // preview stays on highlights (Adam, 2026-12-01).
  if (!locked && a && a.fingerProfiles.length) {
    const parts = a.fingerProfiles.map((f) => `the ${f.name} finger, ${f.tip} at the tip`);
    let narration = `Your fingers speak first: ${parts.join("; ")}.`;
    const ridges = (a.ridgePatterns || []).filter((r) => r.resolvable && r.pattern);
    if (ridges.length) {
      narration += ` Your fingertips carry ${ridges.map((r) => `a ${r.pattern} on the ${r.finger}`).join(", ")}.`;
    }
    scenes.push({ id: "fingers", kind: "fingers", title: "Fingers & tips", narration: clean(narration), highlight: "fingertips" });
  } else if (!locked) {
    const fingerFindings = input.findings.filter((f) => /finger|thumb|tip/i.test(f.title) && firstSeenSentence(f.detail));
    if (fingerFindings.length) {
      scenes.push({
        id: "fingers", kind: "fingers", title: "Fingers & tips",
        narration: clean(fingerFindings.slice(0, 2).map((f) => `${f.title}. ${firstSeenSentence(f.detail)}`).join(" ")),
        highlight: "fingertips",
      });
    }
  }

  // Lines, most confident first — five in a full reading
  // (1-2 minutes, Adam, 2026-12-01). The locked preview
  // builds up through detected lines one by one and
  // withholds every meaning until unlock (Adam,
  // 2026-12-04).
  const lineCap = locked ? 4 : input.tier === "unlocked" ? 5 : 4;
  const lineNarration = (label: string, detail: string): string =>
    clean(`${label}. ${seenSentences(detail, input.tier === "unlocked" ? 3 : 2)}`);
  if (locked) {
    const shownIds = detectedIds.slice(0, lineCap);
    shownIds.forEach((id, index) => {
      const label = LINE_LABEL[id] || id;
      scenes.push({
        id: `line-${id}`, kind: "line", title: label,
        narration: lockedLineNarration(id, index, shownIds.length),
        highlight: id,
      });
    });
  } else if (a && a.lines) {
    const present = LINE_ORDER
      .filter((id) => a.lines[id] && lineFound(input, id))
      .map((id) => ({ id, ...a.lines[id] }));
    const ranked = [...present].sort((x, y) => (y.confidence || 0) - (x.confidence || 0)).slice(0, lineCap);
    for (const line of ranked) {
      scenes.push({
        id: `line-${line.id}`, kind: "line", title: LINE_LABEL[line.id] || line.id,
        narration: lineNarration(LINE_LABEL[line.id] || line.id, line.detail),
        highlight: line.id,
      });
    }
  } else {
    const lineFindings = sortByConfidence(input.findings)
      .map((f) => ({ f, id: lineIdForTitle(f.title) }))
      .filter((x) => x.id && lineFound(input, x.id as string) && firstSeenSentence(x.f.detail))
      .slice(0, lineCap);
    for (const { f, id } of lineFindings) {
      scenes.push({
        id: `line-${id}`, kind: "line", title: f.title,
        narration: lineNarration(f.title, f.detail),
        highlight: id as string,
      });
    }
    if (!lineFindings.length) {
      // No line-named findings at this tier: narrate the top
      // findings over the whole hand instead.
      for (const f of sortByConfidence(input.findings)
        .filter((x) => firstSeenSentence(x.detail))
        .slice(0, 3)) {
        scenes.push({
          id: `finding-${f.title}`, kind: "line", title: f.title,
          narration: clean(`${f.title}. ${seenSentences(f.detail, 2)}`),
          highlight: "lines",
        });
      }
    }
  }

  // Signs. The locked preview stays on the detected-line
  // build-up; signs and their meanings wait for unlock.
  if (!locked && a && ((a.markings && a.markings.length) || (a.chinha && a.chinha.length))) {
    const bits: string[] = [];
    if (a.markings.length) bits.push(`the marks: ${a.markings.slice(0, 4).join(", ")}`);
    if (a.chinha.length) bits.push(`the shaped signs: ${a.chinha.slice(0, 4).join(", ")}`);
    scenes.push({
      id: "signs", kind: "signs", title: "Signs & marks",
      narration: clean(`And the signs written in the palm itself — ${bits.join("; ")}.`),
      highlight: "marks",
    });
  } else {
    const signFindings = input.findings.filter((f) => /mark|sign|cross|star|chinha|union/i.test(f.title)
      && firstSeenSentence(f.detail));
    // The 15-second preview has no room for a signs scene.
    if (signFindings.length && !locked) {
      scenes.push({
        id: "signs", kind: "signs", title: "Signs & marks",
        narration: clean(signFindings.slice(0, input.tier === "unlocked" ? 3 : 2)
          .map((f) => `${f.title}. ${seenSentences(f.detail, 2)}`).join(" ")),
        highlight: "marks",
      });
    }
  }

  if (input.tier === "locked") {
    // Cliffhanger: name only the detected lines that lit
    // up. Their meanings stay locked (Adam, 2026-12-04).
    const parts = [`Your ${input.element} hand`, ...detectedLabels].slice(0, 6);
    scenes.push({
      id: "outro", kind: "outro",
      title: detectedIds.length ? "Their story is waiting" : "What's inside",
      narration: detectedIds.length
        ? "Unlock what they mean."
        : "Unlock your full reading.",
      highlight: "whole",
      parts,
    });
  } else {
    scenes.push({
      id: "outro", kind: "outro", title: "Palm Reading",
      narration: `That is what your hand tells me${theme ? ` — a hand led by ${theme}` : ""}. Share your reading, and let someone you love scan theirs, free, at palm dot eye know dot app.`,
      highlight: "whole",
    });
  }

  return scenes;
}

/** Rough spoken duration for a narration line, seconds. */
export function narrationSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2.0, words / 2.3 + 0.4);
}
