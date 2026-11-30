"use client";

import { useEffect, useState } from "react";

/**
 * Homepage teaser (2026-11-07 redesign): example findings, written
 * exactly the way the reading writes them, rotating — so a visitor
 * feels the product before they scan. Clearly labelled as examples.
 * Reduced motion: no auto-rotation; the dots still work.
 */
const SAMPLES: Array<{ label: string; text: string }> = [
  {
    label: "The Heart line",
    text: "Yours ends beneath the index mount — Jupiter. The tradition reads that as loving deliberately: all in, but never blind. You don't fall for people. You choose them — and then you don't un-choose them lightly.",
  },
  {
    label: "The Fate line",
    text: "Yours rises from the Moon side of the wrist — a direction found through imagination and other people, not handed down. Lines like this rarely run straight, and the lives behind them rarely run dull.",
  },
  {
    label: "The Life line",
    text: "Yours sweeps in a wide arc around the thumb, claiming a big territory for living. The tradition reads that breadth as appetite: strength spent gladly, on a life with room in it.",
  },
  {
    label: "The Head line",
    text: "Yours slopes gently down toward the Moon. You think in pictures first and words second — decisions arrive whole, and only afterwards do you work backwards to explain them.",
  },
  {
    label: "A Samudrika mark",
    text: "A fish mark, clear in the palm. In the Samudrika tradition the fish is the sign of the provider — the one who ends up feeding more people than they ever planned to.",
  },
];

export default function SampleFindings() {
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => setIdx((v) => (v + 1) % SAMPLES.length), 5600);
    return () => window.clearInterval(t);
  }, []);

  const s = SAMPLES[idx];
  return (
    <div className="sample-card">
      <div key={idx} className="sample-fade">
        <p className="sample-label">{s.label}</p>
        <p className="sample-text">{s.text}</p>
      </div>
      <div className="sample-dots" role="tablist" aria-label="Example findings">
        {SAMPLES.map((it, i) => (
          <button
            key={it.label}
            type="button"
            role="tab"
            aria-selected={i === idx}
            aria-label={it.label}
            className={`sample-dot${i === idx ? " on" : ""}`}
            onClick={() => setIdx(i)}
          />
        ))}
      </div>
    </div>
  );
}
