"use client";
import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import ReadingView from "../../../components/ReadingView";
import { getLastReading } from "../../../lib/palm/api";
import { queryParam, routeSegment } from "../../../lib/palm/pathSegment";

// Per-reading route used by the Stripe Checkout return URLs
// (/reading/[id]?checkout=success&session_id=...). Renders the same
// reading experience as /reading?id=..., with the id from the path.
// On static Pages hosting the id is read from the browser URL.
function ReadingByIdInner() {
  const params = useParams();
  const query = useSearchParams();
  const id = routeSegment("reading", params.id) || queryParam("id", query.get("id")) || (typeof window !== "undefined" ? getLastReading() : null);
  const sessionId = queryParam("session_id", query.get("session_id"));
  return (
    <section className="block" aria-label="Your reading">
      <ReadingView key={id ?? "none"} readingId={id} sessionId={sessionId} />
    </section>
  );
}

export default function ReadingByIdClient() {
  return (
    <Suspense fallback={<p className="scan-status">Opening your reading…</p>}>
      <ReadingByIdInner />
    </Suspense>
  );
}
