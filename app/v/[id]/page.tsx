import type { Metadata } from "next";
import { notFound } from "next/navigation";
import VideoShare from "../../../components/VideoShare";
import { dbConfigured, derivePreview, ensureSchema, query } from "@/lib/db";
import type { ServerPreview } from "@/lib/palm/types";

export const dynamic = "force-dynamic";

/** A generated page for one scan's video (Adam,
 *  2026-12-01): the share button shares this page, so
 *  nobody has to download a video file to pass it on.
 *  Only the free preview is served here. */
async function loadPreview(id: string): Promise<ServerPreview | null> {
  if (!dbConfigured()) return null;
  await ensureSchema();
  const rows = await query<{ data: unknown }>(
    `SELECT data FROM palm_readings WHERE reading_id = $1`,
    [id],
  ).catch(() => []);
  if (!rows[0]) return null;
  const p = derivePreview(rows[0].data);
  if (!p.element) return null;
  return {
    handType: typeof p.handType === "string" ? p.handType : "",
    element: String(p.element),
    handSide: typeof p.handSide === "string" ? p.handSide : "left",
    summary: typeof p.summary === "string" ? p.summary : "",
    topFindings: (p.topFindings ?? []) as ServerPreview["topFindings"],
    findingCount: p.findingCount,
    lockedTitles: p.lockedTitles,
    traceNorm: p.traceNorm as ServerPreview["traceNorm"],
    skinTone: p.skinTone as ServerPreview["skinTone"],
    photoOverlay: p.photoOverlay as ServerPreview["photoOverlay"],
  };
}

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const preview = await loadPreview(params.id).catch(() => null);
  if (!preview) return { title: "Palm Reading" };
  const article = /^[aeiou]/i.test(preview.element) ? "an" : "a";
  const title = `I have ${article} ${preview.element} hand.`;
  const description = "See what's written in your palm… Scan your palm free at palm.eyeknow.app";
  return {
    title,
    description,
    openGraph: { title, description, type: "website" },
    twitter: { card: "summary", title, description },
  };
}

export default async function VideoSharePage({ params }: { params: { id: string } }) {
  const preview = await loadPreview(params.id);
  if (!preview) notFound();
  return <VideoShare readingId={params.id} preview={preview} />;
}
