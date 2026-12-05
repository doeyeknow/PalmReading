"use client";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import ScanExperience from "../../components/ScanExperience";
import { queryParam } from "../../lib/palm/pathSegment";

function ScanInner() {
  const params = useSearchParams();
  const side = queryParam("side", params.get("side")) === "left" ? "left" : "right";
  const pair = queryParam("pair", params.get("pair"));
  const pairId = pair ? pair : null;
  return (
    <section className="block scan-page" id="scan">
      <ScanExperience key={`${side}:${pairId ?? ""}`} initialSide={side} pairId={pairId} />
    </section>
  );
}

export default function ScanPage() {
  return (
    <Suspense fallback={<p className="scan-status">Opening the scan…</p>}>
      <ScanInner />
    </Suspense>
  );
}
