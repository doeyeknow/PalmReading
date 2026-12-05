"use client";
import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import VideoShare from "../../../components/VideoShare";
import type { ServerReading } from "@/lib/palm/types";
import { queryParam, routeSegment } from "../../../lib/palm/pathSegment";

/** Static share page (free-hosting target, Adam 2026-12-04):
 *  no server rendering — the browser fetches the share
 *  payload from the API and generates the video client-side.
 *  Preview by default; a valid full-video token plays the
 *  full video. On Pages the id comes from the browser URL. */
function VideoShareInner() {
  const params = useParams();
  const query = useSearchParams();
  const id = routeSegment("v", params.id);
  const token = queryParam("s", query.get("s")) || "";
  const [reading, setReading] = useState<ServerReading | null>(null);
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    if (!id) return;
    let alive = true;
    const q = token ? `?s=${encodeURIComponent(token)}` : "";
    fetch(`/api/readings/${encodeURIComponent(id)}/video-share${q}`)
      .then(async (res) => {
        if (!res.ok) throw new Error("not found");
        return (await res.json()) as ServerReading;
      })
      .then((r) => { if (alive) setReading(r); })
      .catch(() => { if (alive) setMissing(true); });
    return () => { alive = false; };
  }, [id, token]);
  if (missing) return <p className="scan-status">This reading video is not available.</p>;
  if (!reading) return <p className="scan-status">Opening the video…</p>;
  return <VideoShare reading={reading} />;
}

export default function VideoShareClient() {
  return (
    <Suspense fallback={<p className="scan-status">Opening the video…</p>}>
      <VideoShareInner />
    </Suspense>
  );
}
