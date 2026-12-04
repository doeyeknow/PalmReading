import type { Metadata } from "next";
import { notFound } from "next/navigation";
import VideoShare from "../../../components/VideoShare";
import { dbConfigured, derivePreview, ensureSchema, query } from "@/lib/db";
import type { PalmAnalysis, ServerPreview, ServerReading } from "@/lib/palm/types";
import { verifyVideoShareToken } from "@/lib/videoShare";

export const dynamic = "force-dynamic";

/** A generated page for one scan's video (Adam,
 *  2026-12-01): the share button shares this page, so
 *  nobody has to download a video file to pass it on.
 *  By default only the free preview is served here. A
 *  full reading shared with its minted token plays the
 *  full video (Adam, 2026-12-03). */
async function loadReading(id: string, shareToken: string): Promise<ServerReading | null> {
  if (!dbConfigured()) return null;
  await ensureSchema();
  const rows = await query<{ data: unknown; unlocked: boolean; created_at: number }>(
    `SELECT data, unlocked, created_at FROM palm_readings WHERE reading_id = $1`,
    [id],
  ).catch(() => []);
  if (!rows[0]) return null;
  const p = derivePreview(rows[0].data);
  if (!p.element) return null;
  const preview: ServerPreview = {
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
  const full = rows[0].unlocked === true && verifyVideoShareToken(id, shareToken);
  return {
    id,
    createdAt: typeof rows[0].created_at === "number" ? rows[0].created_at : 0,
    unlocked: full,
    preview,
    ...(full ? { data: rows[0].data as PalmAnalysis } : {}),
  };
}

export async function generateMetadata({ params }: { params: { id: string } }): Promise<Metadata> {
  const reading = await loadReading(params.id, "").catch(() => null);
  if (!reading) return { title: "Palm Reading" };
  const preview = reading.preview;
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

export default async function VideoSharePage({ params, searchParams }: {
  params: { id: string };
  searchParams?: { s?: string | string[] };
}) {
  const token = typeof searchParams?.s === "string" ? searchParams.s : "";
  const reading = await loadReading(params.id, token);
  if (!reading) notFound();
  return <VideoShare reading={reading} />;
}
