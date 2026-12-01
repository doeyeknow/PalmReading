"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PhotoOverlayGeometry, ServerReading } from "../lib/palm/types";
import { buildVideoScript, narrationSeconds, type VideoScene } from "../lib/palm/videoScript";
import { LINE_COLORS, OUTLINE } from "./PalmChart";

/** The reading as a video (Adam, 2026-11-30): an intro of a
 *  hand being scanned, the reader's own hand outlined, then
 *  the type, the fingers and tips, and the lines and signs —
 *  each part lighting up while the fortune-teller voice talks
 *  about it — and an outro that sends viewers to scan their
 *  own hand. Plays in the page and records to a shareable
 *  WebM with captions burned in; the voice is baked into the
 *  download when the voice service is configured
 *  (/api/voice), and spoken by the device otherwise. */

const W = 720;
const H = 1280;
const INTRO_SRC = "/video/intro-scan.mp4";
const INTRO_SECONDS = 5;
const GOLD = "#d3ab4a";
const FINGERS: Array<[number, number]> = [[131, 100], [171, 92], [209, 96], [241, 124]];
const TIPS: Array<[number, number]> = [[133, 50], [173, 42], [211, 46], [243, 90]];

function fortuneVoice(): SpeechSynthesisVoice | null {
  try {
    const vs = window.speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith("en"));
    if (!vs.length) return null;
    const want = ["google uk english female", "sonia", "samantha", "kiera", "moira", "tessa", "karen", "female", "zira", "aria"];
    for (const w of want) {
      const hit = vs.find((v) => v.name.toLowerCase().includes(w));
      if (hit) return hit;
    }
    return vs[0];
  } catch { return null; }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) { lines.push(line); line = word; }
    else line = trial;
  }
  if (line) lines.push(line);
  return lines;
}

/** Hand silhouette contour from the scan's mask row runs, in
 *  photo-normalised coordinates (same mapping the photo view
 *  uses, so the outline lands on the hand in the photo). */
function maskContour(geometry: PhotoOverlayGeometry): Array<[number, number]> {
  const mask = geometry.handMask;
  if (!mask || !mask.runs.length) return [];
  const rot = geometry.rotAngle || 0;
  const toPhoto = (mx: number, my: number): [number, number] => {
    let px = (mx / mask.w) * Math.max(1, geometry.imageWidth - 1);
    let py = (my / mask.h) * Math.max(1, geometry.imageHeight - 1);
    if (rot) {
      const cxp = geometry.imageWidth / 2, cyp = geometry.imageHeight / 2;
      const dx = px - cxp, dy = py - cyp;
      const cos = Math.cos(-rot), sin = Math.sin(-rot);
      px = cxp + dx * cos - dy * sin;
      py = cyp + dx * sin + dy * cos;
    }
    const sx = px / Math.max(1, geometry.imageWidth - 1);
    const sy = py / Math.max(1, geometry.imageHeight - 1);
    return [geometry.flipH ? 1 - sx : sx, geometry.flipV ? 1 - sy : sy];
  };
  const rows = new Map<number, [number, number]>();
  for (let i = 0; i + 2 < mask.runs.length; i += 3) {
    const y = mask.runs[i], x0 = mask.runs[i + 1], x1 = mask.runs[i + 2];
    const cur = rows.get(y);
    rows.set(y, cur ? [Math.min(cur[0], x0), Math.max(cur[1], x1)] : [x0, x1]);
  }
  const ys = [...rows.keys()].sort((a, b) => a - b);
  const pts: Array<[number, number]> = [];
  for (const y of ys) pts.push(toPhoto(rows.get(y)![0], y));
  for (let i = ys.length - 1; i >= 0; i--) pts.push(toPhoto(rows.get(ys[i])![1] + 1, ys[i]));
  return pts;
}

interface DrawOpts {
  mirror: boolean;
  skinTone: { base: string; light: string; dark: string } | null;
  traces: Record<string, Array<Array<[number, number]>>>;
  highlight: string;
  progress: number;
  pulse: number;
}

function drawHand(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, o: DrawOpts) {
  ctx.save();
  ctx.translate(x + (o.mirror ? 320 * scale : 0), y);
  ctx.scale(o.mirror ? -scale : scale, scale);
  const path = new Path2D(OUTLINE);
  const grad = ctx.createLinearGradient(0, 0, 0, 400);
  grad.addColorStop(0, o.skinTone?.light || "#f9e2bd");
  grad.addColorStop(0.5, o.skinTone?.base || "#eec194");
  grad.addColorStop(1, o.skinTone?.dark || "#cf925f");
  ctx.fillStyle = grad;
  ctx.fill(path);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = "rgba(90,55,20,.55)";
  ctx.stroke(path);
  ctx.save();
  ctx.clip(path);
  for (const [id, segs] of Object.entries(o.traces)) {
    const active = o.highlight === id;
    ctx.strokeStyle = LINE_COLORS[id] || "#173f31";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const seg of segs) {
      if (seg.length < 2) continue;
      ctx.globalAlpha = o.highlight && o.highlight !== "whole" && !active ? 0.4 : 0.92;
      ctx.lineWidth = active ? 6 : 3.2;
      if (active) { ctx.shadowColor = LINE_COLORS[id] || GOLD; ctx.shadowBlur = 10; } else ctx.shadowBlur = 0;
      ctx.beginPath();
      const upto = active ? Math.max(2, Math.floor(seg.length * Math.min(1, o.progress * 1.15))) : seg.length;
      for (let i = 0; i < upto; i++) {
        const px = seg[i][0] * 320, py = seg[i][1] * 400;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  const zoneAlpha = 0.22 + 0.13 * Math.sin(o.pulse * 4);
  ctx.fillStyle = `rgba(211,171,74,${zoneAlpha.toFixed(3)})`;
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 2;
  if (o.highlight === "fingers") {
    for (const [cx, cy] of FINGERS) { ctx.beginPath(); ctx.ellipse(cx, cy, 15, 54, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  }
  if (o.highlight === "fingertips") {
    for (const [cx, cy] of TIPS) { ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
  }
  if (o.highlight === "marks") {
    ctx.beginPath(); ctx.ellipse(176, 248, 52, 62, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }
  ctx.restore();
  if (o.highlight === "whole") {
    ctx.save();
    ctx.shadowColor = GOLD;
    ctx.shadowBlur = 16 + 8 * Math.sin(o.pulse * 3);
    ctx.lineWidth = 3;
    ctx.strokeStyle = GOLD;
    ctx.stroke(path);
    ctx.restore();
  }
  ctx.restore();
}

function drawBackground(ctx: CanvasRenderingContext2D, element: string) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "#241430");
  grad.addColorStop(0.55, "#170d22");
  grad.addColorStop(1, "#0d0716");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(255,240,200,.5)";
  let seed = 42;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 90; i++) {
    ctx.globalAlpha = 0.25 + rnd() * 0.6;
    ctx.beginPath();
    ctx.arc(rnd() * W, rnd() * H, 0.8 + rnd() * 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "rgba(211,171,74,.16)";
  ctx.font = "600 26px Georgia, serif";
  ctx.textAlign = "center";
  ctx.fillText(`✦ ${element} hand ✦`, W / 2, 64);
}

function drawCaption(ctx: CanvasRenderingContext2D, scene: VideoScene, progress: number) {
  ctx.textAlign = "center";
  ctx.fillStyle = GOLD;
  ctx.font = "700 46px Georgia, serif";
  ctx.shadowColor = "rgba(0,0,0,.6)";
  ctx.shadowBlur = 8;
  ctx.fillText(scene.title, W / 2, 140);
  ctx.shadowBlur = 0;
  if (scene.narration) {
    ctx.font = "30px Georgia, serif";
    ctx.fillStyle = "#fdf6e3";
    const lines = wrapText(ctx, scene.narration, W - 110);
    const startY = H - 210 - (lines.length - 1) * 40;
    lines.forEach((line, i) => ctx.fillText(line, W / 2, startY + i * 40));
  }
  ctx.fillStyle = "rgba(255,255,255,.18)";
  ctx.fillRect(60, H - 52, W - 120, 6);
  ctx.fillStyle = GOLD;
  ctx.fillRect(60, H - 52, (W - 120) * Math.min(1, progress), 6);
}

export default function ReadingVideo({ reading, photoUrl, onClose }: {
  reading: ServerReading;
  photoUrl: string | null;
  onClose: () => void;
}) {
  const tier = reading.unlocked ? "unlocked" : reading.basic ? "basic" : "locked";
  const scenes = useMemo(() => buildVideoScript({
    handType: reading.preview.handType,
    element: reading.preview.element,
    handSide: reading.preview.handSide,
    summary: reading.preview.summary,
    tier,
    analysis: reading.unlocked ? reading.data ?? null : null,
    findings: reading.unlocked && reading.data
      ? reading.data.findings
      : reading.basic && reading.basicData
        ? reading.basicData.findings
        : reading.preview.topFindings,
  }), [reading, tier]);
  const traces = (reading.unlocked && reading.data?.traceNorm)
    || (reading.basic && reading.basicData?.traceNorm)
    || reading.preview.traceNorm || {};
  const skinTone = (reading.unlocked && reading.data?.skinTone)
    || (reading.basic && reading.basicData?.skinTone)
    || reading.preview.skinTone || null;
  const geometry = (reading.unlocked && reading.data?.photoOverlay)
    || (reading.basic && reading.basicData?.photoOverlay) || null;
  const mirror = reading.preview.handSide === "right";
  const contour = useMemo(() => (geometry ? maskContour(geometry) : []), [geometry]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const introRef = useRef<HTMLVideoElement | null>(null);
  const rafRef = useRef(0);
  const playingRef = useRef(false);
  const recordingRef = useRef(false);
  const sceneIdxRef = useRef(0);
  const sceneStartRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const buffersRef = useRef<Map<string, AudioBuffer>>(new Map());
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const outlineLenRef = useRef(1600);

  const [phase, setPhase] = useState<"preparing" | "ready" | "playing" | "recording" | "done">("preparing");
  const [sceneIdx, setSceneIdx] = useState(0);
  const [voiceService, setVoiceService] = useState(false);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [note, setNote] = useState("");

  const sceneDuration = (scene: VideoScene): number => {
    if (scene.kind === "intro") return INTRO_SECONDS;
    const buf = buffersRef.current.get(scene.id);
    if (buf) return buf.duration + 0.7;
    return Math.max(scene.kind === "outline" ? 3.6 : 0, narrationSeconds(scene.narration));
  };

  useEffect(() => {
    let cancelled = false;
    try {
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", OUTLINE);
      outlineLenRef.current = p.getTotalLength();
    } catch { /* fallback length stands */ }
    if (photoUrl) {
      const img = new Image();
      img.onload = () => { photoImgRef.current = img; };
      img.src = photoUrl;
    }
    const intro = document.createElement("video");
    intro.src = INTRO_SRC;
    intro.muted = true;
    intro.playsInline = true;
    intro.preload = "auto";
    introRef.current = intro;
    (async () => {
      try {
        const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const actx = new Ctx();
        audioCtxRef.current = actx;
        let got = 0;
        for (const scene of scenes) {
          if (!scene.narration) continue;
          try {
            const res = await fetch("/api/voice", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ text: scene.narration }),
            });
            if (!res.ok) continue;
            const buf = await actx.decodeAudioData(await res.arrayBuffer());
            buffersRef.current.set(scene.id, buf);
            got += 1;
          } catch { /* device voice covers this scene */ }
        }
        if (!cancelled && got > 0) setVoiceService(true);
      } catch { /* no audio context: device voice only */ }
      if (!cancelled) setPhase("ready");
    })();
    drawScene(0, 0);
    return () => {
      cancelled = true;
      stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopAll = () => {
    playingRef.current = false;
    recordingRef.current = false;
    cancelAnimationFrame(rafRef.current);
    try { window.speechSynthesis?.cancel(); } catch { /* noop */ }
    try { introRef.current?.pause(); } catch { /* noop */ }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try { recorderRef.current.stop(); } catch { /* noop */ }
    }
  };

  const speakScene = (scene: VideoScene, audioDest?: MediaStreamAudioDestinationNode) => {
    if (!scene.narration) return;
    const buf = buffersRef.current.get(scene.id);
    const actx = audioCtxRef.current;
    if (buf && actx) {
      try {
        void actx.resume();
        const src = actx.createBufferSource();
        src.buffer = buf;
        src.connect(actx.destination);
        if (audioDest) src.connect(audioDest);
        src.start();
        return;
      } catch { /* fall through to device voice */ }
    }
    try {
      const synth = window.speechSynthesis;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(scene.narration.replace(/—/g, ", "));
      const voice = fortuneVoice();
      if (voice) u.voice = voice;
      u.rate = 0.88;
      u.pitch = 0.82;
      synth.speak(u);
    } catch { /* captions carry it */ }
  };

  const drawScene = (idx: number, elapsed: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const scene = scenes[idx];
    if (!scene) return;
    const duration = sceneDuration(scene);
    const progress = Math.min(1, elapsed / duration);
    const totalProgress = (idx + progress) / scenes.length;

    if (scene.kind === "intro") {
      drawBackground(ctx, reading.preview.element);
      const v = introRef.current;
      if (v && v.readyState >= 2 && v.videoWidth > 0) {
        const scale = Math.max(W / v.videoWidth, H / v.videoHeight);
        const dw = v.videoWidth * scale, dh = v.videoHeight * scale;
        ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
        ctx.fillStyle = "rgba(13,7,22,.35)";
        ctx.fillRect(0, 0, W, H);
      }
      ctx.globalAlpha = Math.min(1, elapsed / 1.2);
      ctx.textAlign = "center";
      ctx.fillStyle = "#fdf6e3";
      ctx.font = "700 64px Georgia, serif";
      ctx.shadowColor = "rgba(0,0,0,.7)";
      ctx.shadowBlur = 14;
      ctx.fillText("Palm Reading", W / 2, H - 260);
      ctx.font = "30px Georgia, serif";
      ctx.fillStyle = GOLD;
      ctx.fillText("your hand, read aloud", W / 2, H - 205);
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
      drawCaption(ctx, { ...scene, title: "", narration: "" }, totalProgress);
      return;
    }

    if (scene.kind === "outro") {
      drawBackground(ctx, reading.preview.element);
      drawHand(ctx, (W - 320 * 1.05) / 2, 300, 1.05, {
        mirror, skinTone, traces, highlight: "whole", progress: 1, pulse: elapsed,
      });
      ctx.textAlign = "center";
      ctx.fillStyle = "#fdf6e3";
      ctx.font = "700 54px Georgia, serif";
      ctx.fillText("Palm Reading", W / 2, 880);
      ctx.font = "32px Georgia, serif";
      ctx.fillStyle = GOLD;
      ctx.fillText(tier === "locked" ? "Unlock your full reading" : "Scan your hand free", W / 2, 935);
      ctx.font = "700 40px Georgia, serif";
      ctx.fillStyle = "#fdf6e3";
      ctx.fillText("palm.eyeknow.app", W / 2, 1000);
      drawCaption(ctx, scene, totalProgress);
      return;
    }

    if (scene.kind === "outline" && photoImgRef.current && contour.length > 8) {
      drawBackground(ctx, reading.preview.element);
      const img = photoImgRef.current;
      const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale;
      const dx = (W - dw) / 2, dy = (H - dh) / 2;
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.fillStyle = "rgba(13,7,22,.28)";
      ctx.fillRect(0, 0, W, H);
      const pts = contour.map(([nx, ny]) => [dx + nx * dw, dy + ny * dh] as [number, number]);
      let total = 0;
      const lens: number[] = [];
      for (let i = 1; i <= pts.length; i++) {
        const [x1, y1] = pts[i - 1];
        const [x2, y2] = pts[i % pts.length];
        const l = Math.hypot(x2 - x1, y2 - y1);
        lens.push(l);
        total += l;
      }
      let budget = total * Math.min(1, progress * 1.1);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i <= pts.length && budget > 0; i++) {
        const [x2, y2] = pts[i % pts.length];
        ctx.lineTo(x2, y2);
        budget -= lens[i - 1];
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      drawCaption(ctx, scene, totalProgress);
      return;
    }

    drawBackground(ctx, reading.preview.element);
    if (scene.kind === "outline") {
      const scale = 1.75;
      ctx.save();
      ctx.translate((W - 320 * scale) / 2 + (mirror ? 320 * scale : 0), 230);
      ctx.scale(mirror ? -scale : scale, scale);
      const path = new Path2D(OUTLINE);
      const len = outlineLenRef.current;
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 3;
      ctx.shadowColor = GOLD;
      ctx.shadowBlur = 12;
      ctx.setLineDash([len * Math.min(1, progress * 1.1), len]);
      ctx.stroke(path);
      ctx.setLineDash([]);
      ctx.restore();
    } else {
      drawHand(ctx, (W - 320 * 1.75) / 2, 230, 1.75, {
        mirror, skinTone, traces, highlight: scene.highlight, progress, pulse: elapsed,
      });
    }
    drawCaption(ctx, scene, totalProgress);
  };

  const runPlayback = (audioDest?: MediaStreamAudioDestinationNode) => {
    playingRef.current = true;
    sceneIdxRef.current = 0;
    setSceneIdx(0);
    const startScene = (idx: number) => {
      if (!playingRef.current) return;
      if (idx >= scenes.length) {
        playingRef.current = false;
        if (recordingRef.current) finishRecording();
        else setPhase("ready");
        return;
      }
      sceneIdxRef.current = idx;
      setSceneIdx(idx);
      sceneStartRef.current = performance.now();
      const scene = scenes[idx];
      if (scene.kind === "intro" && introRef.current) {
        try { introRef.current.currentTime = 0; void introRef.current.play(); } catch { /* still frame stands */ }
      }
      speakScene(scene, audioDest);
      const tick = () => {
        if (!playingRef.current) return;
        const elapsed = (performance.now() - sceneStartRef.current) / 1000;
        drawScene(idx, elapsed);
        if (elapsed >= sceneDuration(scene)) { startScene(idx + 1); return; }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    };
    startScene(0);
  };

  const play = () => {
    stopAll();
    setPhase("playing");
    runPlayback();
  };

  const finishRecording = () => {
    recordingRef.current = false;
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const record = () => {
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === "undefined") {
      setNote("This browser can't record video — play it here instead.");
      return;
    }
    stopAll();
    setDownloadUrl(null);
    setNote(voiceService ? "Recording with voice-over…" : "Recording with captions…");
    setPhase("recording");
    const stream = canvas.captureStream(30);
    let audioDest: MediaStreamAudioDestinationNode | undefined;
    if (voiceService && audioCtxRef.current) {
      audioDest = audioCtxRef.current.createMediaStreamDestination();
      for (const track of audioDest.stream.getAudioTracks()) stream.addTrack(track);
    }
    const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
      .find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } });
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorderRef.current = recorder;
    chunksRef.current = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: "video/webm" });
      setDownloadUrl(URL.createObjectURL(blob));
      setPhase("done");
      setNote(voiceService ? "Your video is ready — voice included." : "Your video is ready, with captions burned in.");
    };
    recordingRef.current = true;
    recorder.start(250);
    runPlayback(audioDest);
  };

  const share = async () => {
    if (!downloadUrl) return;
    try {
      const blob = await (await fetch(downloadUrl)).blob();
      const file = new File([blob], "palm-reading.webm", { type: "video/webm" });
      const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
      if (nav.canShare && nav.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "My Palm Reading", text: "My hand, read aloud — palm.eyeknow.app" });
        return;
      }
    } catch { /* fall through to download */ }
    const a = document.createElement("a");
    a.href = downloadUrl;
    a.download = "palm-reading.webm";
    a.click();
  };

  const current = scenes[sceneIdx];
  return (
    <div className="video-overlay" role="dialog" aria-label="Your reading video">
      <div className="video-box">
        <canvas ref={canvasRef} width={W} height={H} className="video-canvas" />
        <p className="video-caption" aria-live="polite">{current?.narration || ""}</p>
        <div className="video-controls">
          {phase === "preparing" && <span className="video-note">Preparing your video…</span>}
          {(phase === "ready" || phase === "done") && (
            <button type="button" className="btn primary" onClick={play}>▶ Play video</button>
          )}
          {phase === "playing" && (
            <button type="button" className="btn" onClick={() => { stopAll(); setPhase("ready"); }}>■ Stop</button>
          )}
          {(phase === "ready" || phase === "done") && (
            <button type="button" className="btn" onClick={record}>⬇ Download video</button>
          )}
          {phase === "done" && downloadUrl && (
            <>
              <a className="btn primary" href={downloadUrl} download="palm-reading.webm">Save video</a>
              <button type="button" className="btn" onClick={share}>Share</button>
            </>
          )}
          <button type="button" className="btn" onClick={() => { stopAll(); onClose(); }}>Close</button>
        </div>
        {note && <p className="video-note">{note}</p>}
        {!voiceService && phase !== "preparing" && (
          <p className="video-note">The voice plays aloud here; downloads carry the captions burned in.</p>
        )}
      </div>
    </div>
  );
}
