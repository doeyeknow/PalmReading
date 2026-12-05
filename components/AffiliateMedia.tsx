"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { fetchAffiliateMedia, type AffiliateMedia as AffiliateMediaData } from "../lib/palm/api";
import { REFMARK_KEY, injectPngText } from "../lib/palm/refmark";

interface Template {
  id: string;
  name: string;
  headline: string;
  copy: string;
  shareText: string;
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines: number): number {
  const words = text.split(/\s+/).filter(Boolean);
  let line = "";
  let lines = 0;
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
      lines += 1;
      if (lines >= maxLines) return y + lines * lineHeight;
      line = word;
    } else {
      line = test;
    }
  }
  if (line && lines < maxLines) {
    ctx.fillText(line, x, y + lines * lineHeight);
    lines += 1;
  }
  return y + lines * lineHeight;
}

async function stampedPng(canvas: HTMLCanvasElement, code: string): Promise<Blob | null> {
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/png"));
  if (!blob) return null;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const stamped = injectPngText(bytes, REFMARK_KEY, code);
  return new Blob([stamped as unknown as BlobPart], { type: "image/png" });
}

export default function AffiliateMedia({ code, slug, priceCents }: { code: string; slug: string | null; priceCents: number }) {
  const link = slug ? `https://palm.eyeknow.app/r/${slug}` : `https://palm.eyeknow.app/?ref=${code}`;
  const fallbackTemplates: Template[] = useMemo(() => [
    {
      id: "preview",
      name: "Free preview",
      headline: "See what's written in your palm",
      copy: `Share your palm reading to open the free preview, then unlock the full report. The full reading is ${money(priceCents)} through my link.`,
      shareText: `See what's written in your palm — free preview first, full reading ${money(priceCents)} through my link: ${link}`,
    },
    {
      id: "lines",
      name: "Lines traced",
      headline: "Watch your lines being traced",
      copy: `Heart, Head, Life, Fate and more — traced from your own palm photo, with a brief summary before you unlock. Full reading ${money(priceCents)} through my link.`,
      shareText: `Watch your palm lines being traced — full reading ${money(priceCents)} through my link: ${link}`,
    },
    {
      id: "two-hands",
      name: "Both palms",
      headline: "One reading for both palms",
      copy: `Scan one hand, then the other — one unlock opens both palms in a paired reading. Full reading ${money(priceCents)} through my link.`,
      shareText: `One palm reading for both hands — full reading ${money(priceCents)} through my link: ${link}`,
    },
  ], [link, priceCents]);
  const [media, setMedia] = useState<AffiliateMediaData | null>(null);
  const templates = media?.templates?.length ? media.templates : fallbackTemplates;
  const [selectedId, setSelectedId] = useState("preview");
  const selected = templates.find((t) => t.id === selectedId) ?? templates[0];
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetchAffiliateMedia().then((m) => { if (alive) setMedia(m); }).catch(() => {});
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    let alive = true;
    const canvas = document.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1080;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const grad = ctx.createLinearGradient(0, 0, 1080, 1080);
    grad.addColorStop(0, "#171321");
    grad.addColorStop(0.55, "#251a2e");
    grad.addColorStop(1, "#0f1c22");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 1080);
    ctx.strokeStyle = "rgba(211,171,74,.35)";
    ctx.lineWidth = 3;
    for (let i = 0; i < 5; i++) {
      ctx.beginPath();
      ctx.arc(540, 430, 150 + i * 62, Math.PI * 0.15, Math.PI * 0.9);
      ctx.stroke();
    }
    ctx.strokeStyle = "#d3ab4a";
    ctx.lineWidth = 10;
    ctx.lineCap = "round";
    const lines: Array<[number, number, number, number, number, number]> = [
      [300, 430, 470, 360, 790, 390],
      [310, 520, 500, 470, 760, 520],
      [350, 610, 480, 700, 650, 790],
      [540, 360, 540, 560, 540, 760],
    ];
    for (const [x1, y1, cx, cy, x2, y2] of lines) {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(cx, cy, x2, y2);
      ctx.stroke();
    }
    ctx.fillStyle = "#d3ab4a";
    ctx.font = "700 34px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("PALM READING", 540, 120);
    ctx.fillStyle = "#f4f1e8";
    ctx.font = "800 72px Georgia, serif";
    wrapText(ctx, selected.headline, 540, 210, 900, 82, 2);
    ctx.font = "400 36px system-ui, sans-serif";
    ctx.fillStyle = "#e8e2d4";
    wrapText(ctx, selected.copy, 540, 830, 900, 48, 3);
    ctx.fillStyle = "#d3ab4a";
    ctx.font = "700 30px system-ui, sans-serif";
    ctx.fillText(link.replace(/^https?:\/\//, ""), 540, 1000);
    ctx.font = "600 24px system-ui, sans-serif";
    ctx.fillStyle = "#b9c0cf";
    ctx.fillText(`Referral ${code}`, 540, 1038);
    canvasRef.current = canvas;
    stampedPng(canvas, code).then((blob) => {
      if (!alive || !blob) return;
      const url = URL.createObjectURL(blob);
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = url;
      setPreviewUrl(url);
    }).catch(() => {});
    return () => { alive = false; };
  }, [selected, code, link]);

  useEffect(() => () => {
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
  }, []);

  async function download() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await stampedPng(canvas, code);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `palm-affiliate-${selected.id}-${code}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setMsg("Ad image downloaded — your referral ID is printed on it and stored in the PNG.");
  }

  async function share() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const blob = await stampedPng(canvas, code);
    if (blob && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      const file = new File([blob], `palm-affiliate-${selected.id}-${code}.png`, { type: "image/png" });
      const data = { files: [file], title: selected.headline, text: selected.shareText };
      try {
        if (typeof navigator.canShare !== "function" || navigator.canShare(data)) {
          await navigator.share(data);
          setMsg("Shared with your referral image attached.");
          return;
        }
      } catch {
        /* fall through to copy */
      }
    }
    try {
      await navigator.clipboard.writeText(selected.shareText);
      setMsg("Post copied — download the image to attach it.");
    } catch {
      setMsg("Download the image and attach it to your post.");
    }
  }

  return (
    <div className="card">
      <h3>Ad media</h3>
      <p>Generate ready-to-post images for your link. Each PNG prints your link and referral code, and stores the referral ID inside the image file.</p>
      <label className="field">
        Post
        <select value={selected.id} onChange={(e) => setSelectedId(e.target.value)}>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      {previewUrl ? (
        <img src={previewUrl} alt={`Palm Reading ad for ${selected.name}`} style={{ width: "100%", maxWidth: 420, borderRadius: 12, marginTop: 12 }} />
      ) : (
        <p className="soft">Preparing your ad image…</p>
      )}
      <p className="soft" style={{ wordBreak: "break-word" }}>{selected.shareText}</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn primary" onClick={() => void share()}>Share ad</button>
        <button type="button" className="btn" onClick={() => void download()}>Download PNG</button>
      </div>
      {msg && <p className="soft">{msg}</p>}
    </div>
  );
}
