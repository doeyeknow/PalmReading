"use client";
import { useEffect, useRef, useState } from "react";
import { assessFrame, frameDiff, toGray, HAND_SKIN_MIN, SHARP_MIN, STILL_MAX } from "../lib/palm/frameDetect";
import { OUTLINE } from "./PalmChart";
import { isNativeApp, setNativeTorch } from "../lib/palm/nativeTorch";

/* Live in-page camera with automatic capture (Adam, 2026-11-08).
 *
 * WHY IN-PAGE: the old flow sent the user to the phone's camera
 * app, and Android kept discarding the browser tab while the
 * camera was in front — the page refreshed on return and the
 * photo was lost. This camera never leaves the page, so there is
 * nothing to lose. There is no shutter button and nothing to
 * submit: the camera watches its own frames and takes the photo
 * itself the moment a hand fills the frame, sharp and still —
 * then the parent moves on (flip the hand / cast the reading).
 *
 * FLASH: the torch is switched on as soon as the camera starts,
 * where the device exposes one (Android Chrome does; iPhones
 * don't offer a torch to web pages, and there the capture simply
 * runs without it).
 *
 * NO VIEWFINDER (Adam, 2026-11-08, later): he did not like the
 * camera view, so there isn't one. The video element runs
 * invisibly (2px, transparent) purely as the frame source for
 * the detector and the shutter. In its place the stage shows
 * the gold guide as a picture, and the status line COACHES in
 * words from the detector's own numbers — hand not seen, hand
 * seen but far, too close, moving, sharpening — and the photo
 * still takes itself. A short vibration marks the capture.
 *
 * BLACK-BOX GUARD: the earlier live-video attempt showed a black
 * box on the user's phone. If the frames stay black for ~4
 * seconds the camera is declared dead and the parent offers the
 * photo-file fallback instead of stranding the user. */

type Status = "starting" | "seeking" | "aligning" | "holding" | "captured" | "blocked";

const SAMPLE_LONG = 192;
const HOLD_MS = 850;
/* When the last capture stream stopped, so the next step's
   camera open can give the phone's camera HAL a beat to
   release it instead of racing it (Adam, 2026-12-01:
   close-up steps stalled after the previous shot). */
let lastStreamStopAt = 0;

export type CaptureKind = "front" | "back" | "palmClose" | "fingersClose";

/* Per-shot tuning (Adam, 2026-11-08: the close-ups joined the
 * sitting and the auto-capture). A palm close-up fills the frame
 * with skin; a fingertip row fills less of it; the guides differ
 * to match what the user is aiming at. */
const KIND_CFG: Record<CaptureKind, { skinMin: number; guide: "hand" | "box" | "fingers"; seek: string; fit: "hand" | "fill" | "row"; sharpMin: number; stillMax: number }> = {
  front: { skinMin: HAND_SKIN_MIN, guide: "hand", seek: "Move closer…", fit: "hand", sharpMin: SHARP_MIN, stillMax: STILL_MAX },
  back: { skinMin: HAND_SKIN_MIN, guide: "hand", seek: "Move closer…", fit: "hand", sharpMin: SHARP_MIN, stillMax: STILL_MAX },
  /* A palm close-up is mostly smooth skin: its Laplacian
     sharpness runs far below a whole hand's finger edges, so
     the whole-hand threshold starved this shot (Adam,
     2026-11-29: the second photo never took). */
  palmClose: { skinMin: 0.42, guide: "box", seek: "Move closer…", fit: "fill", sharpMin: 14, stillMax: 18 },
  fingersClose: { skinMin: 0.27, guide: "fingers", seek: "Move closer…", fit: "row", sharpMin: 18, stillMax: 20 },
};

export default function LiveCapture({
  kind,
  side,
  onCapture,
  onFallback,
  onRestart,
}: {
  kind: CaptureKind;
  side?: "left" | "right";
  onCapture: (dataUrl: string) => void;
  onFallback: () => void;
  onRestart?: () => void;
}) {
  const cfg = KIND_CFG[kind];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const doneRef = useRef(false);
  const [status, setStatus] = useState<Status>("starting");
  const statusRef = useRef<Status>("starting");
  const [progress, setProgress] = useState(0);
  const [flash, setFlash] = useState<"on" | "na" | "wait">("wait");
  const torchRef = useRef<{ tries: number; done: boolean; nativeFails: number; nativeDead: boolean }>({ tries: 0, done: false, nativeFails: 0, nativeDead: false });
  const [coach, setCoachState] = useState("");
  const coachRef = useRef("");
  function setCoach(t: string) {
    if (coachRef.current !== t) { coachRef.current = t; setCoachState(t); }
  }
  const [blockedMsg, setBlockedMsg] = useState("");
  /* Fingertip guide placement (Adam, 2026-11-30): the finger
     outlines appear only while fingertips are in view, sit at
     the bottom when the fingertips are too low (coach up), at
     the top when they are too high (coach down), and turn
     solid as the row comes into focus. */
  const [fingerGuide, setFingerGuideState] = useState<{ visible: boolean; y: number; focused: boolean }>({ visible: false, y: 30, focused: false });
  const fingerGuideRef = useRef("");
  function setFingerGuide(g: { visible: boolean; y: number; focused: boolean }) {
    const key = `${g.visible}|${g.y}|${g.focused}`;
    if (fingerGuideRef.current !== key) { fingerGuideRef.current = key; setFingerGuideState(g); }
  }
  /* The outline displays only while a hand is in view (Adam,
     2026-11-30) — no hand, no outline; the coaching words
     still say what to do. */
  const [guideVisible, setGuideVisibleState] = useState(false);
  const guideVisibleRef = useRef(false);
  function setGuideVisible(v: boolean) {
    if (guideVisibleRef.current !== v) { guideVisibleRef.current = v; setGuideVisibleState(v); }
  }

  function setStatusBoth(s: Status) {
    statusRef.current = s;
    setStatus(s);
  }

  useEffect(() => {
    let cancelled = false;
    const prevGray = { current: null as Float32Array | null };
    const holdStart = { current: 0 };
    /* Hand-entry tracking (Adam, 2026-11-09): how small the
       skin blob started this step, and whether it has GROWN
       into the frame — a hand arriving. A scene that was
       already "hand-shaped" when the camera opened gets the
       longer, more suspicious hold below. */
    const minComp = { current: Infinity };
    const grew = { current: false };
    /* Camera controls (Adam, 2026-11-09): the zoom range this
       phone actually offers, the zoom currently set, and the
       merged advanced-constraint set (see applyCam). */
    const zoomCapsRef = { current: null as { min: number; max: number; step: number } | null };
    const zoomRef = { current: 1 };
    const camAdvRef = { current: {} as Record<string, unknown> };
    const tickN = { current: 0 };
    const handSince = { current: 0 };
    const blackFrames = { current: 0 };
    const sample = document.createElement("canvas");
    /* The sample canvas matches the video's own aspect, set
       on the first frame: cover-cropping a portrait stream
       into 4:3 measured only the middle band, so fingertips
       placed "along the top of the frame" sat outside the
       sampled region and the close-up gates could never see
       them (Adam, 2026-12-01). */
    const sampleDims = { w: 0, h: 0 };
    const sctx = sample.getContext("2d", { willReadFrequently: true })!;

    function stopLoop() {
      if (loopRef.current) { clearInterval(loopRef.current); loopRef.current = null; }
    }

    /* One doorway for every camera control (Adam, 2026-11-09):
       applyConstraints REPLACES the whole constraint set, so
       torch, zoom and focus must travel together — setting one
       on its own quietly undoes the others. Everything merges
       into a single advanced set that is re-sent whole. */
    async function applyCam(patch: Record<string, unknown>): Promise<boolean> {
      const track = streamRef.current?.getVideoTracks()[0];
      if (!track?.applyConstraints) return false;
      camAdvRef.current = { ...camAdvRef.current, ...patch };
      try {
        await track.applyConstraints({ advanced: [camAdvRef.current] } as unknown as MediaTrackConstraints);
        return true;
      } catch { return false; /* camera controls are best-effort on every phone */ }
    }

    function capture() {
      if (doneRef.current) return;
      doneRef.current = true;
      /* The torch stays ON through the shot (Adam, 2026-11-30:
         the captured palm looked unlit though the flash was
         enabled — the torch was being doused here, before the
         photo was taken). It goes off after the image exists. */
      stopLoop();
      const video = videoRef.current;
      if (!video || !video.videoWidth) { setStatusBoth("blocked"); setBlockedMsg("The camera picture never arrived."); return; }
      void (async () => {
        /* The shot itself at the camera's full still resolution
           where the phone offers a still-photo path (Adam,
           2026-11-09): the video stream is for aiming and
           detection; a grabbed video frame is the fallback,
           not the standard. */
        let url: string | null = null;
        try {
          const track = streamRef.current?.getVideoTracks()[0];
          const IC = (window as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto: (s?: { fillLightMode?: string }) => Promise<Blob> } }).ImageCapture;
          if (track && IC) {
            /* Ask the still capture for flash light explicitly:
               on some phones a bare takePhoto() runs with the
               fill light off even while the video torch is on,
               which is how a lit viewfinder produced a dark
               photo (Adam, 2026-11-30). */
            const blob = await new IC(track).takePhoto({ fillLightMode: "flash" }).catch(() => new IC(track).takePhoto());
            const bmp = await createImageBitmap(blob);
            const sc = Math.min(1, 4096 / Math.max(bmp.width, bmp.height));
            const pc = document.createElement("canvas");
            pc.width = Math.round(bmp.width * sc); pc.height = Math.round(bmp.height * sc);
            pc.getContext("2d")!.drawImage(bmp, 0, 0, pc.width, pc.height);
            url = pc.toDataURL("image/jpeg", 0.92);
          }
        } catch { url = null; }
        if (!url) {
          const vw = video.videoWidth, vh = video.videoHeight;
          const scale = Math.min(1, 2560 / Math.max(vw, vh));
          const c = document.createElement("canvas");
          c.width = Math.round(vw * scale); c.height = Math.round(vh * scale);
          c.getContext("2d")!.drawImage(video, 0, 0, c.width, c.height);
          url = c.toDataURL("image/jpeg", 0.92);
        }
        void setNativeTorch(false);
        try { navigator.vibrate?.(60); } catch { /* a tap on the wrist, where supported */ }
        setStatusBoth("captured");
        /* Let the "Got it" frame land, then hand the photo up. */
        setTimeout(() => { if (!cancelled) onCapture(url!); }, 750);
      })();
    }

    /* Flash on, persistently (Adam's phone, 2026-11-08: the
       one-shot attempt at start silently failed there). Some
       devices only accept the torch once frames are flowing, and
       some hand back the FRONT camera first — so: swap to the
       back camera when needed, apply at start, and keep retrying
       from the frame loop until it takes or ~5s of tries say the
       camera has no torch to give. */
    async function tryTorch() {
      if (torchRef.current.done) return;
      /* Inside the native app, light the torch directly through
         the phone itself — the control the browser would not
         give. Two native rejections and we stop asking it. */
      if (isNativeApp() && !torchRef.current.nativeDead) {
        const ok = await setNativeTorch(true);
        if (ok) { torchRef.current.done = true; setFlash("on"); return; }
        torchRef.current.nativeFails++;
        if (torchRef.current.nativeFails >= 2) torchRef.current.nativeDead = true;
      }
      const track = streamRef.current?.getVideoTracks()[0];
      if (!track) return;
      try {
        const caps = (track.getCapabilities?.() ?? {}) as { torch?: boolean };
        if (caps.torch === false) return;
        /* Only call it lit when the constraint actually
           landed and the track does not report the torch
           off — marking done on a swallowed failure left
           the preview dark until the still flash fired
           (Adam, 2026-12-02). */
        const applied = await applyCam({ torch: true });
        const settings = (track.getSettings?.() ?? {}) as { torch?: boolean };
        if (applied && settings.torch !== false) {
          torchRef.current.done = true;
          setFlash("on");
        }
      } catch { /* the frame loop retries */ }
    }

    function tick() {
      const video = videoRef.current;
      if (!video || doneRef.current) return;
      if (video.readyState < 2 || !video.videoWidth) return;
      /* Sample the WHOLE frame at the video's own aspect. */
      const vr = video.videoWidth / video.videoHeight;
      const sw = vr >= 1 ? SAMPLE_LONG : Math.max(48, Math.round(SAMPLE_LONG * vr));
      const sh = vr >= 1 ? Math.max(48, Math.round(SAMPLE_LONG / vr)) : SAMPLE_LONG;
      if (sampleDims.w !== sw || sampleDims.h !== sh) {
        sampleDims.w = sw; sampleDims.h = sh;
        sample.width = sw; sample.height = sh;
        prevGray.current = null;
      }
      sctx.drawImage(video, 0, 0, sw, sh);
      const img = sctx.getImageData(0, 0, sw, sh);
      const a = assessFrame(img.data, sw, sh);
      if (a.black) {
        blackFrames.current++;
        if (blackFrames.current > 25) {
          stopLoop();
          setBlockedMsg("The camera picture isn't coming through on this phone.");
          setStatusBoth("blocked");
        }
        return;
      }
      blackFrames.current = 0;
      if (!torchRef.current.done) {
        torchRef.current.tries++;
        if (torchRef.current.tries % 3 === 0) void tryTorch();
        if (torchRef.current.tries > 60) setFlash((f) => (f === "on" ? f : "na"));
      } else if (tickN.current % 12 === 0) {
        /* A later constraint change can drop the torch on
           some phones; if the track says it is off, light
           it again instead of trusting the first success. */
        const settings = (streamRef.current?.getVideoTracks()[0]?.getSettings?.() ?? {}) as { torch?: boolean };
        if (settings.torch === false) { torchRef.current.done = false; void tryTorch(); }
      }
      const gray = toGray(img.data, sw * sh);
      const diff = prevGray.current ? frameDiff(gray, prevGray.current) : 999;
      prevGray.current = gray;
      /* A hand is one connected, hand-shaped region that did
         not simply fill the whole frame like a surface (Adam,
         2026-11-09: the app claimed a hand in an empty frame —
         skin-toned wood and walls pass a raw skin-share test). */
      if (a.compFrac < minComp.current) minComp.current = a.compFrac;
      if (a.compFrac - minComp.current >= 0.06) grew.current = true;
      /* Auto-zoom to fit (Adam, 2026-11-09): where the phone
         offers zoom, the camera — not the user's arm — does the
         fitting: the whole hand inside the frame for the wide
         shots, the palm overflowing it for the palm close-up,
         the fingertip row spanning it for the finger shot.
         Small, throttled steps with a deadband, so it settles
         instead of hunting. */
      tickN.current++;
      const zc = zoomCapsRef.current;
      /* Once the hand is close enough the zoom freezes: every
         zoom step rescales the frame, spiking the stillness
         diff and starving the hold (Adam, 2026-12-01). */
      const closeEnough = kind === "palmClose"
        ? a.compW >= 0.8 && a.compFrac >= 0.45
        : kind === "fingersClose"
          ? a.skinTop >= 0.48 && a.skinFrac >= 0.3 && a.compTop <= 0.15
          : true;
      if (!closeEnough && zc && tickN.current % 3 === 0 && a.compShare >= 0.5 && a.compFrac >= 0.05 && a.compW > 0.05) {
        const ratio = cfg.fit === "fill"
          ? 1.3 / a.compW
          : cfg.fit === "row"
            ? 1.04 / a.compW
            : Math.min(0.92 / a.compW, 0.9 / Math.max(0.05, a.compH));
        let zt = Math.min(zc.max, Math.max(zc.min, zoomRef.current * ratio));
        zt = Math.min(zoomRef.current * 1.35, Math.max(zoomRef.current / 1.35, zt));
        if (zc.step > 0) zt = Math.round(zt / zc.step) * zc.step;
        if (Math.abs(zt / zoomRef.current - 1) > 0.1) {
          zoomRef.current = zt;
          void applyCam({ zoom: zt });
        }
      }
      const aspectOk = a.compAspect >= 0.35 && a.compAspect <= 2.4;
      const centroidOk = a.compCx >= 0.16 && a.compCx <= 0.84 && a.compCy >= 0.12 && a.compCy <= 0.9;
      const solidSurface = (kind === "front" || kind === "back") && a.compFullFrame && a.compFill >= 0.93 && a.compFrac >= 0.9;
      /* Four fingertips are four separate skin blobs, not one
         hand-shaped region: the largest-blob share and span
         gates that suit a whole hand can never pass here
         (Adam, 2026-11-29: the fingertip photo never took).
         This shot is judged on total skin crowding the top
         band instead. */
      const baseHand = kind === "fingersClose"
        ? a.skinFrac >= cfg.skinMin && a.skinTop >= 0.4 && a.compFrac >= 0.08
        : a.compFrac >= cfg.skinMin && a.compShare >= 0.55 && aspectOk && centroidOk && !solidSurface;
      /* "Close" is a span, not a share (Adam, 2026-11-09: the
         close-ups fired with the hand far away — a distant hand
         plus its forearm makes plenty of skin pixels while the
         palm itself stays small). The palm close-up needs the
         hand WIDER than the frame's middle; the fingertip shot
         needs fingertips crowding the top band. These are judged
         in the current (possibly zoomed) view, so once the zoom
         has fitted the hand, close is simply true. */
      const hasHand = baseHand && closeEnough;
      setGuideVisible(a.skinFrac >= 0.05 && a.compFrac >= 0.02);
      const ready = hasHand && a.sharpness >= cfg.sharpMin && diff <= cfg.stillMax;
      if (kind === "fingersClose") {
        const inView = a.skinFrac >= 0.05 && a.skinTopY < 0.72;
        const tooLow = inView && (a.skinTopY > 0.3 || a.skinCy > 0.46);
        const tooHigh = inView && !tooLow && a.skinTopY <= 0.015 && a.skinCy < 0.24;
        setFingerGuide({
          visible: inView,
          y: tooLow ? 178 : tooHigh ? 6 : 30,
          focused: inView && !tooLow && !tooHigh && a.sharpness >= cfg.sharpMin * 0.7,
        });
      }
      /* Never strand a step: a hand held in place for seven
         seconds gets its photo even if the sharpness or
         stillness gate keeps missing — the analysis is
         fail-soft, a stuck camera is not. */
      if (hasHand) { if (!handSince.current) handSince.current = performance.now(); }
      else handSince.current = 0;
      if (!ready && hasHand && handSince.current && performance.now() - handSince.current > 7000) capture();
      if (ready) {
        if (!holdStart.current) holdStart.current = performance.now();
        const holdMs = grew.current ? HOLD_MS : 2200;
        const p = Math.min(1, (performance.now() - holdStart.current) / holdMs);
        setProgress(p);
        if (statusRef.current !== "holding") setStatusBoth("holding");
        if (p >= 1) capture();
      } else {
        holdStart.current = 0;
        setProgress(0);
        const s: Status = hasHand ? "aligning" : "seeking";
        if (statusRef.current !== s) setStatusBoth(s);
        /* The coaching line (Adam, 2026-12-01): only move
           closer, back out, or hold still while focusing. */
        if (((kind === "front" || kind === "back") && a.skinFrac >= 0.97)
          || (kind === "fingersClose" && a.skinFrac >= 0.05 && a.skinTopY <= 0.015 && a.skinCy < 0.24))
          setCoach("Back out a touch…");
        else if (hasHand) setCoach("Hold still while it focuses…");
        else setCoach("Move closer…");
      }
    }

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("nocamera");
        /* Give the camera HAL a beat after the previous
           step's stream stopped; reopening instantly races
           the release on Samsung phones. */
        const sinceStop = Date.now() - lastStreamStopAt;
        if (lastStreamStopAt && sinceStop < 400) {
          await new Promise((r) => setTimeout(r, 400 - sinceStop));
          if (cancelled) return;
        }
        /* Highest resolution the phone offers (Adam,
           2026-12-01): ask for 4K-class frames up front; the
           track's own maximum is applied after start. */
        const MAXRES = { width: { ideal: 3840 }, height: { ideal: 2160 } };
        const openCam = () => navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, ...MAXRES },
          audio: false,
        });
        const isClose = kind === "palmClose" || kind === "fingersClose";
        /* Close-ups try the macro camera first and fall back
           to the regular camera (Adam, 2026-12-01). Picked
           by label only — probing lenses with extra streams
           churned the HAL and stalled these steps. */
        const tryMacro = async (): Promise<MediaStream | null> => {
          try {
            const devices = await navigator.mediaDevices.enumerateDevices();
            const pick = devices.find((d) => d.kind === "videoinput"
              && /macro/i.test(d.label || "")
              && !/front|user|face/i.test(d.label || ""))?.deviceId;
            if (!pick) return null;
            return await navigator.mediaDevices.getUserMedia({
              video: { deviceId: { exact: pick }, ...MAXRES },
              audio: false,
            }).catch(() => null);
          } catch { return null; }
        };
        let stream: MediaStream | null = null;
        if (isClose) stream = await tryMacro();
        if (!stream) {
          stream = await openCam().catch(async () => {
            await new Promise((r) => setTimeout(r, 700));
            return openCam();
          });
          if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
          /* The torch lives on the back camera. If the browser
             handed over the front one, ask once more, exactly —
             and only give up the first stream once the back one
             is actually in hand. */
          try {
            const st = stream.getVideoTracks()[0]?.getSettings?.() as { facingMode?: string } | undefined;
            if (st?.facingMode === "user") {
              const back = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: { exact: "environment" }, ...MAXRES },
                audio: false,
              }).catch(() => null);
              if (back) { stream.getTracks().forEach((t) => t.stop()); stream = back; }
            }
          } catch { /* keep the first stream */ }
          /* Labels only appear once permission is granted, so
             a first-ever close-up may only now be able to see
             the macro lens — switch to it when it shows up. */
          if (isClose) {
            const macro = await tryMacro();
            const curId = (stream.getVideoTracks()[0]?.getSettings?.() as { deviceId?: string } | undefined)?.deviceId;
            const macroId = (macro?.getVideoTracks()[0]?.getSettings?.() as { deviceId?: string } | undefined)?.deviceId;
            if (macro && macroId !== curId) { stream.getTracks().forEach((t) => t.stop()); stream = macro; }
            else if (macro) macro.getTracks().forEach((t) => t.stop());
          }
        }
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => {});
        /* Flash on from the start; the frame loop keeps
           retrying if this first attempt doesn't take. */
        void tryTorch();
        /* What will this camera let us control? (Adam, 2026-11-09:
           zoom to fit the hand in the frame, the closest focus it
           offers for the close-up steps.) Everything is read live
           and used only when offered — a phone that exposes none
           of it simply runs as before. */
        try {
          const track = stream.getVideoTracks()[0];
          const caps = (track?.getCapabilities?.() ?? {}) as {
            zoom?: { min: number; max: number; step?: number };
            focusDistance?: { min: number };
            focusMode?: string[];
            width?: { max: number };
            height?: { max: number };
          };
          /* Resolution already rides the getUserMedia
             request; width/height do not belong in the
             advanced set, where a rejected set could take
             the torch down with it. */
          if (caps.zoom && caps.zoom.max > caps.zoom.min)
            zoomCapsRef.current = { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0 };
          /* Continuous focus for every shot: forcing the
             minimum manual focus distance for the close-ups
             left a normally-held palm blurred, and the
             sharpness gate then never passed. */
          if (caps.focusMode?.includes("continuous"))
            void applyCam({ focusMode: "continuous" });
        } catch { /* controls are optional */ }
        /* Re-assert the torch after the control applies. */
        void tryTorch();
        if (!cancelled) {
          setStatusBoth("seeking");
          loopRef.current = setInterval(tick, 160);
        }
      } catch {
        if (!cancelled) {
          setBlockedMsg("The camera couldn't be started — it may be blocked or in use by another app.");
          setStatusBoth("blocked");
        }
      }
    })();

    return () => {
      cancelled = true;
      void setNativeTorch(false);
      stopLoop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      lastStreamStopAt = Date.now();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const statusText: Record<Status, string> = {
    starting: "Starting the camera…",
    seeking: coach || cfg.seek,
    aligning: coach || "Hold still while it focuses…",
    holding: "Hold still…",
    captured: "Got it.",
    blocked: blockedMsg,
  };

  return (
    <div className="livecap">
      <div className={`livecap-view st-${status}`}>
        <video ref={videoRef} className="livecap-video" playsInline muted autoPlay aria-hidden="true" tabIndex={-1} />
        {status === "captured"
          ? <div className="livecap-check" aria-hidden="true">✓</div>
          : (
            <svg className="livecap-guide" viewBox="0 0 320 400" aria-hidden="true">
              {cfg.guide === "hand" && guideVisible && (
                <g transform={side === "right" ? "translate(320 0) scale(-1 1)" : undefined}>
                  <path d={OUTLINE} fill="none" strokeWidth="3" strokeDasharray="10 8" />
                </g>
              )}
              {cfg.guide === "box" && guideVisible && <rect x="26" y="34" width="268" height="332" rx="20" fill="none" strokeWidth="3" strokeDasharray="10 8" />}
              {cfg.guide === "fingers" && fingerGuide.visible && [24, 96, 168, 240].map((x) => (
                <rect key={x} x={x} y={fingerGuide.y} width="52" height="190" rx="26" fill="none" strokeWidth={fingerGuide.focused ? 4 : 3} strokeDasharray={fingerGuide.focused ? undefined : "10 8"} />
              ))}
            </svg>
          )}
        {status === "captured" && <div className="livecap-flash" aria-hidden="true" />}
        <div className="livecap-badges">
          {flash === "on" && <span className="livecap-badge">⚡ Flash on</span>}
          {flash === "na" && <span className="livecap-badge">Flash unavailable on this camera</span>}
          {status === "holding" && <span className="livecap-badge">Taking the photo…</span>}
          {status === "captured" && <span className="livecap-badge">✓ Got it</span>}
        </div>
        {/* The coaching details sit in the centre of the hand
            outline itself (Adam, 2026-11-30): move closer,
            back out, hold still — read where the hand goes. */}
        {status !== "captured" && <p className="livecap-status livecap-center-status" aria-live="polite">{statusText[status]}</p>}
      </div>
      <div className="livecap-progress" aria-hidden="true"><span style={{ width: `${Math.round(progress * 100)}%` }} /></div>
      {status === "blocked" ? (
        <div className="cam-actions">
          <button type="button" className="btn primary" onClick={onFallback}>Use a photo instead</button>
          {onRestart && <button type="button" className="btn" onClick={onRestart}>Start over</button>}
        </div>
      ) : (
        <div className="cam-actions" style={{ marginTop: 10 }}>
          {onRestart && <button type="button" className="btn" onClick={onRestart}>Start over</button>}
          <button type="button" className="btn" onClick={onFallback}>Use a photo instead</button>
        </div>
      )}
    </div>
  );
}
