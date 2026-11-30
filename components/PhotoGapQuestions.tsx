"use client";
import { useState } from "react";
import type { PhotoGapAnswers } from "../lib/palm/types";

/* The ONLY questions the app asks a person directly — the three
 * details no photograph can show: which hand is dominant, how the
 * thumb bends, and how the palm feels. Everything else the reading
 * needs comes from the photos. Every question is optional: leave
 * any blank, answer "Not sure", or skip the whole step — the
 * reading is never blocked on self-report. */

const LS_KEYS = {
  dominantHand: "palm-gap-dominantHand",
  thumbFlexibility: "palm-gap-thumbFlexibility",
  palmFirmness: "palm-gap-palmFirmness",
} as const;

function readStored<K extends keyof PhotoGapAnswers>(key: K): PhotoGapAnswers[K] | null {
  try {
    const v = localStorage.getItem(LS_KEYS[key]);
    return (v as PhotoGapAnswers[K] | null) ?? null;
  } catch {
    return null;
  }
}

function storeAnswers(a: PhotoGapAnswers) {
  try {
    (Object.keys(LS_KEYS) as Array<keyof PhotoGapAnswers>).forEach((k) => {
      if (a[k] === null) localStorage.removeItem(LS_KEYS[k]);
      else localStorage.setItem(LS_KEYS[k], a[k] as string);
    });
  } catch {
    /* Prefill is a convenience; a failed write changes nothing. */
  }
}

type Option = { label: string; value: string | null };

function Question({
  heading,
  howTo,
  options,
  value,
  nullPicked,
  onPick,
}: {
  heading: string;
  howTo?: string;
  options: Option[];
  value: string | null;
  nullPicked: boolean;
  onPick: (v: string | null, nullOption: boolean) => void;
}) {
  return (
    <fieldset style={{ border: 0, margin: "0 0 20px", padding: 0 }}>
      <legend style={{ fontWeight: 600, fontSize: 18, marginBottom: 4 }}>{heading}</legend>
      {howTo && <p className="soft" style={{ marginTop: 0 }}>{howTo}</p>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {options.map((o) => {
          const selected = o.value === null ? nullPicked : value === o.value;
          return (
            <button
              key={o.label}
              type="button"
              aria-pressed={selected}
              className="btn"
              style={selected ? { background: "#d3ab4a", color: "#173f31", fontWeight: 600 } : undefined}
              onClick={() => onPick(selected ? null : o.value, o.value === null)}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

export default function PhotoGapQuestions({
  initial,
  onContinue,
  onBack,
  backLabel,
  continueLabel,
}: {
  /** Prefill from a stored reading when editing later; otherwise
   *  the device's previous answers (localStorage) are used. */
  initial?: Partial<PhotoGapAnswers>;
  onContinue: (answers: PhotoGapAnswers) => void;
  onBack?: () => void;
  backLabel?: string;
  continueLabel?: string;
}) {
  const [dominantHand, setDominantHand] = useState<"left" | "right" | null>(
    initial?.dominantHand ?? readStored("dominantHand")
  );
  const [thumbFlexibility, setThumbFlexibility] = useState<PhotoGapAnswers["thumbFlexibility"]>(
    initial?.thumbFlexibility ?? readStored("thumbFlexibility")
  );
  const [palmFirmness, setPalmFirmness] = useState<PhotoGapAnswers["palmFirmness"]>(
    initial?.palmFirmness ?? readStored("palmFirmness")
  );
  const [nullPicked, setNullPicked] = useState({ dominantHand: false, thumbFlexibility: false, palmFirmness: false });
  const pickNull = (field: keyof typeof nullPicked, v: string | null, nullOpt: boolean) => {
    // "Not sure" (value null) must only look picked when explicitly
    // tapped — an untouched question is null too, and must not glow.
    // Re-tapping a picked "Not sure" clears it: nullOpt is true but
    // the flag is already set, so the toggle lands on false.
    setNullPicked((p) => ({ ...p, [field]: v === null && nullOpt && !p[field] }));
  };

  function cont() {
    const answers: PhotoGapAnswers = { dominantHand, thumbFlexibility, palmFirmness };
    storeAnswers(answers);
    onContinue(answers);
  }

  return (
    <div className="card scan-card gap-questions" aria-live="polite">
      <p className="kicker">A few things a photo can&rsquo;t tell us</p>
      <h3 className="display" style={{ fontSize: 26, fontWeight: 600 }}>A few things a photo can&rsquo;t tell us</h3>
      <p>
        A photograph can&rsquo;t show these three details, and they sharpen the reading — so we ask, just this once.
        Every question is optional: leave any blank, answer &ldquo;Not sure&rdquo;, and continue. Nothing here holds up your reading.
      </p>
      <Question
        heading="Which hand do you use most?"
        options={[
          { label: "Left", value: "left" },
          { label: "Right", value: "right" },
        ]}
        value={dominantHand}
        nullPicked={nullPicked.dominantHand}
        onPick={(v, nullOpt) => { setDominantHand(v as "left" | "right" | null); pickNull("dominantHand", v, nullOpt); }}
      />
      <Question
        heading="How flexible is your thumb?"
        howTo="Hold your thumb up and gently push the tip back with your other hand, without forcing it."
        options={[
          { label: "Bends back easily", value: "flexible" },
          { label: "Bends a little", value: "some" },
          { label: "Stiff, barely bends", value: "stiff" },
          { label: "Not sure", value: null },
        ]}
        value={thumbFlexibility}
        nullPicked={nullPicked.thumbFlexibility}
        onPick={(v, nullOpt) => { setThumbFlexibility(v as PhotoGapAnswers["thumbFlexibility"]); pickNull("thumbFlexibility", v, nullOpt); }}
      />
      <Question
        heading="How firm does your palm feel?"
        howTo="Press the center of your palm."
        options={[
          { label: "Firm", value: "firm" },
          { label: "In between", value: "medium" },
          { label: "Soft", value: "soft" },
          { label: "Not sure", value: null },
        ]}
        value={palmFirmness}
        nullPicked={nullPicked.palmFirmness}
        onPick={(v, nullOpt) => { setPalmFirmness(v as PhotoGapAnswers["palmFirmness"]); pickNull("palmFirmness", v, nullOpt); }}
      />
      <div className="cam-actions">
        <button type="button" className="btn primary" onClick={cont}>{continueLabel ?? "Continue to my reading"}</button>
        {onBack && (
          <button type="button" className="btn" onClick={onBack}>{backLabel ?? "Back"}</button>
        )}
      </div>
    </div>
  );
}
