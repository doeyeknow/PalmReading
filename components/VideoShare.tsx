"use client";
import { useState } from "react";
import ReadingVideo from "./ReadingVideo";
import type { ServerPreview, ServerReading } from "../lib/palm/types";

/** The shareable video page (Adam, 2026-12-01): sharing
 *  sends people here instead of making them download a
 *  file. The page plays the reading's preview video and
 *  invites the visitor to scan their own palm. Only
 *  free-preview data ever reaches this page. */
export default function VideoShare({ readingId, preview }: {
  readingId: string;
  preview: ServerPreview;
}) {
  const [showVideo, setShowVideo] = useState(false);
  const article = /^[aeiou]/i.test(preview.element) ? "an" : "a";
  const reading: ServerReading = {
    id: readingId,
    createdAt: 0,
    unlocked: false,
    preview,
  };
  return (
    <section className="block" aria-label="A palm reading video">
      <h1>I have {article} {preview.element} hand.</h1>
      <p>See what's written in your palm…</p>
      <p>
        <button type="button" className="btn primary" onClick={() => setShowVideo(true)}>
          ▶ Watch the video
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
