import { firstSentence, sortByConfidence, type PalmAnalysis } from "./types";

/** The reading video's scene script (Adam, 2026-11-30): the
 *  hand is outlined first, then its type, then the fingers and
 *  tip shapes, then the lines and signs that were found — each
 *  scene narrated in the fortune-teller voice while the part
 *  being talked about lights up on the hand. Pure and
 *  testable: the player only renders what this returns. */

export interface VideoScene {
  id: string;
  kind: "intro" | "outline" | "type" | "fingers" | "line" | "signs" | "outro";
  title: string;
  narration: string;
  /** Chart part to light up: whole, fingers, fingertips, marks,
   *  or a line id (heart, head, life, fate, sun, mercury…). */
  highlight: string;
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
}

const ABSENT = /not visible|absent|missing|unseen|could not be (seen|found|traced)|no .* (line )?(shows|found|visible)/i;

function lineFound(input: VideoInput, id: string): boolean {
  const a = input.analysis;
  if (a?.lines?.[id]) {
    const line = a.lines[id];
    if (!line.detail || ABSENT.test(line.state || "") || ABSENT.test(line.detail)) return false;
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

function clean(text: string): string {
  return text.replace(/\s+/g, " ").replace(/—/g, ", ").trim();
}

export function buildVideoScript(input: VideoInput): VideoScene[] {
  const scenes: VideoScene[] = [];
  const a = input.analysis ?? null;

  scenes.push({ id: "intro", kind: "intro", title: "Palm Reading", narration: "", highlight: "whole" });

  scenes.push({
    id: "outline", kind: "outline", title: "Your hand",
    narration: clean(`Come close, and let me see your hand. This is your ${input.handSide} hand, exactly as the scan found it.`),
    highlight: "whole",
  });

  scenes.push({
    id: "type", kind: "type", title: `${input.element} hand`,
    narration: clean(`${input.handType}. ${firstSentence(input.summary)}`),
    highlight: "whole",
  });

  // Fingers and tip shapes.
  if (a && a.fingerProfiles.length) {
    const parts = a.fingerProfiles.map((f) => `the ${f.name} finger, ${f.tip} at the tip`);
    let narration = `Your fingers speak first: ${parts.join("; ")}.`;
    const ridges = (a.ridgePatterns || []).filter((r) => r.resolvable && r.pattern);
    if (ridges.length) {
      narration += ` And where the ridges resolve, they form ${ridges.map((r) => `a ${r.pattern} on the ${r.finger}`).join(", ")}.`;
    } else if (a.fingertipNote) {
      narration += ` ${firstSentence(a.fingertipNote)}`;
    }
    scenes.push({ id: "fingers", kind: "fingers", title: "Fingers & tips", narration: clean(narration), highlight: "fingertips" });
  } else {
    const fingerFindings = input.findings.filter((f) => /finger|thumb|tip/i.test(f.title));
    if (fingerFindings.length) {
      scenes.push({
        id: "fingers", kind: "fingers", title: "Fingers & tips",
        narration: clean(fingerFindings.slice(0, 2).map((f) => `${f.title}. ${firstSentence(f.detail)}`).join(" ")),
        highlight: "fingertips",
      });
    }
  }

  // Lines, most confident first, at most four.
  if (a && a.lines) {
    const present = LINE_ORDER
      .filter((id) => a.lines[id] && lineFound(input, id))
      .map((id) => ({ id, ...a.lines[id] }));
    const ranked = [...present].sort((x, y) => (y.confidence || 0) - (x.confidence || 0)).slice(0, 4);
    for (const line of ranked) {
      scenes.push({
        id: `line-${line.id}`, kind: "line", title: LINE_LABEL[line.id] || line.id,
        narration: clean(`${LINE_LABEL[line.id] || line.id}. ${firstSentence(line.detail)}`),
        highlight: line.id,
      });
    }
  } else {
    const lineFindings = sortByConfidence(input.findings)
      .map((f) => ({ f, id: lineIdForTitle(f.title) }))
      .filter((x) => x.id && lineFound(input, x.id as string) && !ABSENT.test(x.f.detail))
      .slice(0, 4);
    for (const { f, id } of lineFindings) {
      scenes.push({
        id: `line-${id}`, kind: "line", title: f.title,
        narration: clean(`${f.title}. ${firstSentence(f.detail)}`),
        highlight: id as string,
      });
    }
    if (!lineFindings.length) {
      // No line-named findings at this tier: narrate the top
      // findings over the whole hand instead.
      for (const f of sortByConfidence(input.findings).slice(0, 3)) {
        scenes.push({
          id: `finding-${f.title}`, kind: "line", title: f.title,
          narration: clean(`${f.title}. ${firstSentence(f.detail)}`),
          highlight: "lines",
        });
      }
    }
  }

  // Signs.
  if (a && ((a.markings && a.markings.length) || (a.chinha && a.chinha.length))) {
    const bits: string[] = [];
    if (a.markings.length) bits.push(`the marks: ${a.markings.slice(0, 4).join(", ")}`);
    if (a.chinha.length) bits.push(`the shaped signs: ${a.chinha.slice(0, 4).join(", ")}`);
    scenes.push({
      id: "signs", kind: "signs", title: "Signs & marks",
      narration: clean(`And the signs written in the palm itself — ${bits.join("; ")}.`),
      highlight: "marks",
    });
  } else {
    const signFindings = input.findings.filter((f) => /mark|sign|cross|star|chinha|union/i.test(f.title));
    if (signFindings.length) {
      scenes.push({
        id: "signs", kind: "signs", title: "Signs & marks",
        narration: clean(signFindings.slice(0, 2).map((f) => `${f.title}. ${firstSentence(f.detail)}`).join(" ")),
        highlight: "marks",
      });
    }
  }

  scenes.push({
    id: "outro", kind: "outro",
    title: input.tier === "locked" ? "What's inside" : "Palm Reading",
    narration: input.tier === "locked"
      ? "That is the quick look. Unlock the full reading for the mounts, the thumb and finger profiles, every line in full, and the signs and unions, all on your hand chart."
      : "That is what your hand tells me. Share your reading, and let someone you love scan theirs, free, at palm dot eye know dot app.",
    highlight: "whole",
  });

  return scenes;
}

/** Rough spoken duration for a narration line, seconds. */
export function narrationSeconds(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(2.2, words / 2.1 + 0.8);
}
