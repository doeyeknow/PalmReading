"use client";
import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import ReadingView from "../../../components/ReadingView";

// Per-reading route used by the Stripe Checkout return URLs
// (/reading/[id]?checkout=success&session_id=...). Renders the same
// reading experience as /reading?id=..., with the id from the path.
function ReadingByIdInner() {
  const params = useParams();
  const query = useSearchParams();
  const id = typeof params.id === "string" ? params.id : null;
  const sessionId = query.get("session_id");
  return (
    <section className="block" aria-label="Your reading">
      <ReadingView readingId={id} sessionId={sessionId} />
    </section>
  );
}

export default function ReadingByIdPage() {
  return (
    <Suspense fallback={<p className="scan-status">Opening your reading…</p>}>
      <ReadingByIdInner />
    </Suspense>
  );
}
