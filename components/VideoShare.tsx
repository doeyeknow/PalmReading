"use client";
import { useState } from "react";
import ReadingVideo from "./ReadingVideo";
import type { ServerReading } from "../lib/palm/types";

/** The shareable video page (Adam, 2026-12-01): sharing
 *  sends people here instead of making them download a
 *  file. The page plays the reading's video and invites
 *  the visitor to scan their own palm. A full reading
 *  shared with its minted token plays the full video
 *  (Adam, 2026-12-03); without it, only free-preview
 *  data ever reaches this page. */
export default function VideoShare({ reading }: { reading: ServerReading }) {
  const [showVideo, setShowVideo] = useState(false);
  const preview = reading.preview;
  const full = reading.unlocked === true;
  const article = /^[aeiou]/i.test(preview.element) ? "an" : "a";
  return (
    <section className="block" aria-label="A palm reading video">
      <h1>I have {article} {preview.element} hand.</h1>
      <p>{full ? "Watch my full palm reading video." : "See what's written in your palm…"}</p>
      <p>
        <button type="button" className="btn primary" onClick={() => setShowVideo(true)}>
          ▶ {full ? "Watch the full video" : "Watch the video"}
        </button>
      </p>
      {showVideo && (
        <ReadingVideo reading={reading} photoUrl={null} onClose={() => setShowVideo(false)} />
      )}
      <p>
        <a className="btn primary" href="/scan">Scan your palm free</a>
      </p>
    </section>
  );
}
