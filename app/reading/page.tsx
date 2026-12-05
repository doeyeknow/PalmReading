"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import ReadingView from "../../components/ReadingView";
import { getLastReading } from "../../lib/palm/api";
import { queryParam } from "../../lib/palm/pathSegment";

function ReadingInner() {
  const params = useSearchParams();
  const id = queryParam("id", params.get("id")) || (typeof window !== "undefined" ? getLastReading() : null);
  const sessionId = queryParam("session_id", params.get("session_id"));
  const played = queryParam("played", params.get("played")) === "1";
  return (
    <section className="block" aria-label="Your reading">
      <ReadingView key={id ?? "none"} readingId={id} sessionId={sessionId} skipAnimation={played} />
    </section>
  );
}

export default function ReadingPage() {
  return (
    <Suspense fallback={<p className="scan-status">Opening your reading…</p>}>
      <ReadingInner />
    </Suspense>
  );
}
