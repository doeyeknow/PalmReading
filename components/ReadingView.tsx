"use client";
import { useEffect, useState, useRef } from "react";
import {
  attachGift,
  captureRef,
  clearGiftToken,
  fetchGiftStatus,
  fetchPriceInfo,
  fetchReading,
  fetchShareGateStatus,
  getGiftToken,
  patchDetails,
  startCheckout,
  submitPromoCode,
  verifyCheckout,
  type PriceInfo,
} from "../lib/palm/api";
import { buildSections, comparisonText } from "../lib/palm/reading";
import {
  canUseShareSheet,
  hasSharedPreview,
  markPreviewShared,
  shareReadingToSocial,
  type SocialTarget,
} from "../lib/palm/sharePreview";
import { loadReadingPhoto } from "../lib/palm/readingPhotoStore";
import type { PhotoOverlayGeometry, ServerReading } from "../lib/palm/types";
import PhotoGapQuestions from "./PhotoGapQuestions";
import ReadingVideo from "./ReadingVideo";
import { ElementScene, FingerTips, HandChart, MiniHand, OUTLINE, PhotoLineOverlay, elementGlyph } from "./PalmChart";

type Tab = "overview" | "hand" | "lines" | "signs" | "compare";
type Tier = "locked" | "basic" | "unlocked";

function tierOf(r: ServerReading): Tier {
  return r.unlocked ? "unlocked" : r.basic ? "basic" : "locked";
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/* Module scope on purpose (Adam's bug, 2026-11-09): this wrapper
 * used to be defined inside ReadingView's body, which gave it a
 * brand-new component type on every render — React unmounted and
 * remounted the whole report subtree on each keystroke, so the
 * promo-code input lost focus after a single character and the
 * phone keyboard closed. */
const Reveal = ({ children }: { level?: number; children: React.ReactNode }) => <div>{children}</div>;

/** Simple line icons for the reading's sections (Adam, 2026-11-07):
 *  a star for the synthesis, the palm itself for The Hand, three
 *  waves for The Lines, a Samudrika fish for Signs, two palms for
 *  Two Hands. Gold, stroke-only, in the app's line style. */
function TabIcon({ id, size = 20 }: { id: Tab; size?: number }) {
  const base = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (id === "hand") {
    return (<svg {...base} strokeWidth={17} viewBox="0 0 320 400" width={size * 0.85} height={size}><path d={OUTLINE} /></svg>);
  }
  if (id === "compare") {
    return (<svg {...base} strokeWidth={17} viewBox="0 0 390 400" width={size} height={size}><path d={OUTLINE} opacity={0.5} transform="translate(100 0)" /><path d={OUTLINE} /></svg>);
  }
  if (id === "lines") {
    return (<svg {...base} viewBox="0 0 24 24" width={size} height={size}><path d="M3 7 C7 5 11 9 15 7 S21 6 21 6" /><path d="M3 12 C7 10 11 14 15 12 S21 11 21 11" /><path d="M3 17 C7 15 11 19 15 17 S21 16 21 16" /></svg>);
  }
  if (id === "signs") {
    return (<svg {...base} viewBox="0 0 130 120" width={size} height={size}><path d="M20 60 C45 30 85 30 105 60 C85 90 45 90 20 60 Z" /><path d="M105 60 L122 44 M105 60 L122 76" /><circle cx="38" cy="54" r="4" fill="currentColor" stroke="none" /></svg>);
  }
  return (<svg {...base} viewBox="0 0 24 24" width={size} height={size}><path d="M12 2.5 L14.2 9.8 L21.5 12 L14.2 14.2 L12 21.5 L9.8 14.2 L2.5 12 L9.8 9.8 Z" /></svg>);
}

/** Listen to the reading (Adam, 2026-11-08): narrates the summary
 *  and findings aloud in a fortune-teller persona — a slower, lower
 *  female voice chosen from the device's own voices, with a short
 *  in-character opening and close. Runs entirely in the browser
 *  (speechSynthesis); nothing is recorded or sent anywhere. */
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

function ListenButton({ lines }: { lines: string[] }) {
  const [speaking, setSpeaking] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const stopRef = useRef(false);
  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) { setUnsupported(true); return; }
    const warm = () => { try { window.speechSynthesis.getVoices(); } catch { /* warm-up only */ } };
    warm();
    window.speechSynthesis.addEventListener?.("voiceschanged", warm);
    return () => { stopRef.current = true; try { window.speechSynthesis.cancel(); } catch { /* noop */ } };
  }, []);
  const speak = () => {
    if (!("speechSynthesis" in window)) { setUnsupported(true); return; }
    const synth = window.speechSynthesis;
    if (speaking) { stopRef.current = true; synth.cancel(); setSpeaking(false); return; }
    stopRef.current = false;
    synth.cancel();
    const voice = fortuneVoice();
    const chunks: string[] = [];
    for (const line of lines) {
      const clean = line.replace(/\s+/g, " ").replace(/—/g, ", ").trim();
      for (const part of clean.split(/(?<=[.!?])\s+/)) if (part.trim()) chunks.push(part.trim());
    }
    if (!chunks.length) return;
    setSpeaking(true);
    let i = 0;
    const next = () => {
      if (stopRef.current || i >= chunks.length) { setSpeaking(false); return; }
      const u = new SpeechSynthesisUtterance(chunks[i]);
      if (voice) u.voice = voice;
      u.rate = 0.88; u.pitch = 0.82;
      i += 1;
      u.onend = () => { window.setTimeout(next, 260); };
      u.onerror = () => { window.setTimeout(next, 60); };
      synth.speak(u);
    };
    next();
  };
  if (unsupported) return <p className="listen-note">This browser can&apos;t speak aloud — the reading is yours to read.</p>;
  return (
    <button type="button" className="listen-btn" onClick={speak}>
      {speaking ? "■ Stop the telling" : "🔮 Listen to your reading"}
    </button>
  );
}

/** Which part of the hand a report section is talking about — the
 *  scroll guide's highlight (Adam, 2026-11-07). */
function handPartFor(tab: Tab, kicker: string, title: string): string {
  const t = `${kicker} ${title}`.toLowerCase();
  if (t.includes("mount")) return "mounts";
  if (t.includes("thumb")) return "thumb";
  if (t.includes("fingertip pattern") || t.includes("ridge")) return "fingertips";
  if (t.includes("finger")) return "fingers";
  if (t.includes("heart line")) return "heart";
  if (t.includes("head line")) return "head";
  if (t.includes("life line")) return "life";
  if (t.includes("fate line")) return "fate";
  if (t.includes("sun line")) return "sun";
  if (t.includes("mercury line")) return "mercury";
  if (t.includes("mars")) return "mars";
  if (t.includes("girdle") || t.includes("sensitivity")) return "girdle";
  if (t.includes("relationship") || t.includes("love lines")) return "marriage";
  if (t.includes("bracelet") || t.includes("wrist")) return "rascettes";
  if (t.includes("marking") || t.includes("shaped") || t.includes("chinha")) return "marks";
  if (tab === "lines") return "lines";
  if (tab === "signs") return "marks";
  return "whole";
}


export default function ReadingView({ readingId, sessionId }: { readingId: string | null; sessionId: string | null; skipAnimation?: boolean }) {
  const [reading, setReading] = useState<ServerReading | null>(null);
  const [state, setState] = useState<"loading" | Tier | "error" | "noid">("loading");
  const [tab, setTab] = useState<Tab>("overview");
  const [checkoutMsg, setCheckoutMsg] = useState("");
  const [checkingOut, setCheckingOut] = useState<"" | "basic" | "full">("");
  const [promoCode, setPromoCode] = useState("");
  const [promoMsg, setPromoMsg] = useState("");
  const [applyingPromo, setApplyingPromo] = useState(false);
  const [other, setOther] = useState<ServerReading | null>(null);
  /* One reading for both palms: which hand of the pair is
     being shown. Null = the hand this page opened on. */
  const [activeId, setActiveId] = useState<string | null>(null);
  const [showGapQuestions, setShowGapQuestions] = useState(false);
  const [gapErr, setGapErr] = useState("");
  const [prices, setPrices] = useState<PriceInfo | null>(null);
  const [giftOffer, setGiftOffer] = useState(false);
  const [giftMsg, setGiftMsg] = useState("");
  const [applyingGift, setApplyingGift] = useState(false);
  /* The report opens whole (Adam, 2026-11-08: the animation was
     removed from the top of the page) — Reveal is now a plain
     wrapper kept so the page structure below is unchanged. */

  /* Scroll guide (Adam, 2026-11-07): once the reader scrolls into
     the report, a mini outline of their hand stays fixed at the
     foot of the page and highlights the part the section in view
     is talking about. Sections declare their part with
     data-handpart; a centre-band IntersectionObserver follows. */
  const [guidePart, setGuidePart] = useState("whole");
  const [guideOn, setGuideOn] = useState(false);
  const [guideDim, setGuideDim] = useState(false);
  /* Tap-to-flash (Adam, 2026-11-30): tapping a section's text
     flashes the hand guide's highlight for the part that section
     is talking about, pulses the section itself, and lights the
     matching line on the chart/photo. */
  const [activePart, setActivePart] = useState<string | null>(null);
  const [guideFlash, setGuideFlash] = useState(false);
  const [flashSection, setFlashSection] = useState<string | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flashPart = (part: string, sectionId?: string) => {
    setGuidePart(part);
    setGuideOn(true);
    setActivePart(part);
    setGuideFlash(true);
    if (sectionId) setFlashSection(sectionId);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => {
      setActivePart(null);
      setGuideFlash(false);
      setFlashSection(null);
      if (window.scrollY <= 560) setGuideOn(false);
    }, 1500);
  };
  const sectionTap = (part: string, sectionId: string) => (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("button,a,input,select,textarea,label")) return;
    flashPart(part, sectionId);
  };
  /* Photo view (Adam, 2026-11-30): this device's copy of the
     palm photo, when it has one, lets the hero chart flip
     between the illustration and the actual photograph. */
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [showVideo, setShowVideo] = useState(false);
  const [chartMode, setChartMode] = useState<"illustration" | "photo">("illustration");
  /* Share-gated preview (Adam, 2026-12-05): locked readings
     open their free preview only after a social share. Paid,
     basic, gift, and promo unlocks bypass the gate. */
  const [previewShared, setPreviewShared] = useState(false);
  const [shareSheetReady, setShareSheetReady] = useState(false);
  const [sharingTarget, setSharingTarget] = useState<SocialTarget | "">("");
  const [shareMsg, setShareMsg] = useState("");
  useEffect(() => {
    setShareSheetReady(canUseShareSheet());
    setPreviewShared(hasSharedPreview(readingId) || hasSharedPreview(activeId));
  }, [readingId, activeId]);
  useEffect(() => {
    let alive = true;
    const id = activeId || readingId;
    if (id) loadReadingPhoto(id).then((p) => { if (alive) setPhotoUrl(p); }).catch(() => {});
    return () => { alive = false; };
  }, [readingId, activeId]);
  useEffect(() => {
    if (hasSharedPreview(reading?.id) || hasSharedPreview(other?.id)) setPreviewShared(true);
  }, [reading?.id, other?.id]);
  useEffect(() => {
    if (state !== "locked" || previewShared) return;
    let alive = true;
    const check = async () => {
      const id = activeId || reading?.id || readingId;
      if (!id) return;
      const status = await fetchShareGateStatus(id);
      if (!alive || !status) return;
      if (status.satisfied) {
        markPreviewShared(reading?.id);
        markPreviewShared(other?.id);
        setPreviewShared(true);
        setShareMsg("Shared — your preview is open.");
      } else {
        setPreviewShared(false);
      }
    };
    void check();
    const onFocus = () => void check();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const timer = window.setInterval(() => void check(), 5000);
    return () => {
      alive = false;
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.clearInterval(timer);
    };
  }, [state, previewShared, activeId, reading?.id, other?.id, readingId]);
  useEffect(() => {
    const onScroll = () => setGuideOn(window.scrollY > 560);
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) setGuidePart((e.target as HTMLElement).dataset.handpart || "whole");
      }
    }, { rootMargin: "-42% 0px -42% 0px" });
    const watch = () => document.querySelectorAll("[data-handpart]").forEach((el) => io.observe(el));
    watch();
    /* At this size the guide would sit over the unlock buttons —
       fade it to a ghost while a call-to-action block is on screen. */
    const io2 = new IntersectionObserver((entries) => {
      setGuideDim(entries.some((e) => e.isIntersecting));
    }, { rootMargin: "-8% 0px -8% 0px" });
    const watch2 = () => document.querySelectorAll(".lock-panel, .reading-actions").forEach((el) => io2.observe(el));
    watch2();
    const mo = new MutationObserver(() => { watch(); watch2(); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { window.removeEventListener("scroll", onScroll); io.disconnect(); io2.disconnect(); mo.disconnect(); };
  }, []);

  /* Parallax driver for the element background (Adam, 2026-11-07):
     --plx carries px scrolled (clamped) to the scene's depth layers,
     which drift at different rates as the page scrolls. rAF-throttled,
     passive, and off under reduced motion. */
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const bg = document.querySelector<HTMLElement>(".elbg-full");
      if (bg) bg.style.setProperty("--plx", String(Math.min(window.scrollY, 900)));
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); if (raf) cancelAnimationFrame(raf); };
  }, []);

  async function refresh(id: string): Promise<ServerReading> {
    const r = await fetchReading(id);
    setReading(r);
    setState(tierOf(r));
    return r;
  }

  useEffect(() => {
    if (!readingId) { setState("noid"); return; }
    let alive = true;
    (async () => {
      try {
        if (sessionId) {
          await verifyCheckout(sessionId, readingId); /* auto-loads + stores the signed certificate; fetchReading verifies it locally before generating */
        }
        const r = await fetchReading(readingId);
        if (!alive) return;
        setReading(r);
        setState(tierOf(r));
        /* Lock-panel price labels: the server's real prices for
           this visitor + this reading. */
        if (!r.unlocked) {
          fetchPriceInfo(readingId).then((pi) => { if (alive) setPrices(pi); }).catch(() => {});
        }
        /* Gift link waiting on this device? Offer to apply it. */
        const token = getGiftToken();
        if (token && !r.unlocked) {
          const st = await fetchGiftStatus(token).catch(() => null);
          if (alive && st && st.valid && !st.claimed) setGiftOffer(true);
          if (alive && st && (!st.valid || st.claimed)) {
            /* Spent or dead link: only clear it when this reading
               already carries the gift (applied earlier). */
            if (r.giftDiscount) clearGiftToken();
          }
        }
        /* The other palm of this one reading: only the pair
           the server validated from this device's explicit
           pair link. A lone scan never borrows an older
           opposite hand from the device (Adam, 2026-12-02). */
        const otherId = r.pairId;
        if (otherId) {
          try { const o = await fetchReading(otherId); if (alive) setOther(o); } catch { /* comparison stays single-hand */ }
        }
      } catch {
        if (alive) setState("error");
      }
    })();
    return () => { alive = false; };
  }, [readingId, sessionId]);

  async function unlock(kind: "basic" | "full") {
    if (!readingId) return;
    setCheckingOut(kind);
    setCheckoutMsg("");
    try {
      const res = await startCheckout(readingId, kind);
      if (res.alreadyUnlocked || res.alreadyBasic) {
        await refresh(readingId);
      } else if (res.notConfigured) {
        setCheckoutMsg("Checkout is not configured yet on the server — nothing has been charged, and the report stays locked.");
      } else if (res.url) {
        window.location.href = res.url; /* Stripe Checkout; return lands back here with session_id */
      } else {
        setCheckoutMsg("Checkout could not be started. The report stays locked — please try again.");
      }
    } catch {
      setCheckoutMsg("Checkout could not be started. The report stays locked — please try again.");
    } finally {
      setCheckingOut("");
    }
  }

  async function applyGift() {
    if (!readingId) return;
    const token = getGiftToken();
    if (!token) return;
    setApplyingGift(true);
    setGiftMsg("");
    try {
      const res = await attachGift(readingId, token);
      if (res.ok) {
        if (res.refCode) void captureRef(res.refCode);
        clearGiftToken();
        setGiftOffer(false);
        await refresh(readingId);
        fetchPriceInfo(readingId).then(setPrices).catch(() => {});
        setGiftMsg("Gift applied — your basic reading is open below, and your full unlock is 10% off.");
      } else {
        setGiftMsg("That gift link could not be applied — it may already have been used.");
        setGiftOffer(false);
        clearGiftToken();
      }
    } catch {
      setGiftMsg("The gift could not be applied just now — please try again.");
    } finally {
      setApplyingGift(false);
    }
  }

  async function applyPromo() {
    if (!readingId) return;
    setApplyingPromo(true);
    setPromoMsg("");
    try {
      if (!promoCode.trim()) {
        setPromoMsg("Enter a promo code.");
        return;
      }
      const res = await submitPromoCode(readingId, promoCode);
      if (res.notConfigured) {
        setPromoMsg("Promo unlocks aren't available right now — the report stays locked.");
      } else if (res.invalid) {
        setPromoMsg("That code isn't valid — the report stays locked.");
      } else if (res.ok) {
        /* The server re-GET decides: only a server unlock flag opens it. */
        const r = await refresh(readingId);
        if (!r.unlocked) setPromoMsg("The code was accepted but the report did not unlock — please try again.");
      }
    } catch {
      setPromoMsg("The code could not be checked — the report stays locked. Please try again.");
    } finally {
      setApplyingPromo(false);
    }
  }

  async function sharePreview(target: SocialTarget) {
    if (!reading) return;
    const activeNow = other && activeId === other.id ? other : reading;
    setSharingTarget(target);
    setShareMsg("");
    try {
      const res = await shareReadingToSocial(activeNow.id, {
        full: false,
        element: activeNow.preview.element,
        target,
      });
      if (res.ok) {
        markPreviewShared(reading.id);
        markPreviewShared(other?.id);
        setPreviewShared(true);
        setShareMsg("Shared — your preview is open.");
      } else {
        setShareMsg(res.message || "Sharing didn't finish — your preview stays closed.");
      }
    } catch {
      setShareMsg("Sharing didn't finish — your preview stays closed.");
    } finally {
      setSharingTarget("");
    }
  }

  function download() {
    if (!reading) return;
    const text = [
      `Palm Reading — ${reading.preview.handType}`,
      reading.preview.summary,
      ...(reading.unlocked && reading.data
        ? ["", "FULL REPORT (unlocked by the server)", ...Object.values(buildSections(reading.data)).flat().map((s) => `${s.title}: ${s.body.join(" ")}`)]
        : reading.basic && reading.basicData
          ? ["", "BASIC READING — your 5 most confident findings in full", ...reading.basicData.findings.map((f) => `${f.title}: ${f.detail}`)]
          : reading.preview.topFindings.map((f) => `${f.title}: ${f.detail}`)),
    ].join("\n\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "palm-reading.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  if (state === "noid")
    return (
      <div className="card"><h3>No reading open</h3>
        <p>Scan a hand first — the free preview (hand type + top findings) appears after the scan, and the full report unlocks at the end of the preview.</p>
        <a className="btn primary" href="/scan">Scan free</a></div>
    );
  if (state === "loading") return <p className="scan-status">Opening your reading… unlock state is checked against the server.</p>;
  if (state === "error")
    return (
      <div className="card"><h3>Could not open this reading</h3>
        <p>The server check did not land, so the report stays locked (fail closed). Try again, or scan anew.</p>
        <a className="btn primary" href="/scan">Scan again</a></div>
    );
  if (!reading) return null;

  const active = other && activeId === other.id ? other : reading;
  const p = active.preview;
  const listenLines = [
    "Come close, and let me see your hand. This is what I find written there.",
    p.summary,
    ...(active.unlocked && active.data
      ? active.data.findings.map((f) => `${f.title}. ${f.detail}`)
      : active.basic && active.basicData
        ? active.basicData.findings.map((f) => `${f.title}. ${f.detail}`)
        : p.topFindings.map((f) => `${f.title}. ${f.detail}`)),
    "That is what your hand tells me.",
  ];
  const tier = tierOf(active);
  const lockedPreviewGated = tier === "locked" && !previewShared;
  const tracedLineCount = p.traceNorm ? Object.values(p.traceNorm).filter((segs) => segs.some((s) => s.length >= 2)).length : 0;
  const tabs: Array<[Tab, string, string]> = [
    ["overview", "Overview", "The hand & synthesis"],
    ["hand", "The Hand", "Shape, mounts, thumb, fingers"],
    ["lines", "The Lines", "Heart, Head, Life, Fate & minors"],
    ["signs", "Signs & Unions", "Marks, chinha, unions"],
  ];
  if (other) tabs.push(["compare", "Two Hands", "Dominant vs inherited"]);

  const promoBlock = (
    <div style={{ marginTop: 16 }}>
      <label className="soft" htmlFor="promo-code">Have a promo code?</label>
      <div style={{ display: "flex", gap: 8, marginTop: 6 }}>
        <input
          id="promo-code"
          type="text"
          value={promoCode}
          onChange={(e) => setPromoCode(e.target.value)}
          placeholder="Enter code"
          autoComplete="off"
          style={{ flex: 1, minWidth: 0 }}
        />
        <button type="button" className="btn" disabled={applyingPromo} onClick={applyPromo}>
          {applyingPromo ? "Checking…" : "Apply code"}
        </button>
      </div>
      {promoMsg && <p className="scan-err">{promoMsg}</p>}
    </div>
  );

  const scrollToId = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const goToTab = (next: Tab) => {
    setTab(next);
    window.setTimeout(() => {
      document.querySelector(".rtabs")?.scrollIntoView({ block: "start" });
    }, 60);
  };
  const nextTabAfter = (current: Tab): [Tab, string, string] | undefined => {
    const i = tabs.findIndex(([id]) => id === current);
    return i >= 0 ? tabs[i + 1] : undefined;
  };
  const chartBlock = (
    traceNorm: Record<string, Array<Array<[number, number]>>>,
    mirror: boolean,
    skinTone: { base: string; light: string; dark: string } | null,
    geometry: PhotoOverlayGeometry | null | undefined,
  ) => (
    <div className="reading-hero-chart">
      {photoUrl && geometry && (
        <div className="chart-flip" role="group" aria-label="Hand view">
          <button type="button" className={`chart-flip-btn${chartMode === "illustration" ? " on" : ""}`} onClick={() => setChartMode("illustration")}>Illustration</button>
          <button type="button" className={`chart-flip-btn${chartMode === "photo" ? " on" : ""}`} onClick={() => setChartMode("photo")}>My photo</button>
        </div>
      )}
      {photoUrl && geometry && chartMode === "photo" ? (
        <PhotoLineOverlay photo={photoUrl} traceNorm={traceNorm} geometry={geometry} activePart={activePart} />
      ) : (
        <HandChart traceNorm={traceNorm} mirror={mirror} skinTone={skinTone} activeStep={activePart} />
      )}
    </div>
  );

  return (
    <div className="reading-page-inner" data-element={p.element}>
      <div className="elbg-full" aria-hidden="true"><ElementScene element={p.element} cover parallax /><div className="elbg-scrim" /></div>
      {/* The animation plays at the top of the report page and the
          sections below fade in as it detects each part (Adam,
          2026-11-07). Locked readings play it with the generic
          chart; unlocked readings with the scan's own traced data.
          skipAnimation arrivals start it in its finished state. */}
      <Reveal level={1}>
      <div className="reading-hero">
        <div className="reading-hero-top">
          <a className="reading-back" href="/scan">← Scan a hand</a>
          <span className="reading-hero-el">{elementGlyph(p.element)} {p.element} hand</span>
        </div>
        <div className="reading-head">
          <p className="kicker">The Reading</p>
          {lockedPreviewGated ? (
            <>
              <p className="sub">{p.handSide} hand · {tracedLineCount} traced line{tracedLineCount === 1 ? "" : "s"}</p>
              <p className="verdict">Your lines are traced. Share your reading to open the preview.</p>
            </>
          ) : (
            <>
              <p className="sub">{p.handSide} hand · {p.handType}</p>
              <p className="verdict">{p.summary}</p>
              <div style={{ marginTop: 14 }}><span className="el-badge">{elementGlyph(p.element)} {p.element} hand — the elemental type</span></div>
              <div style={{ marginTop: 12, display: "flex", gap: 10, flexWrap: "wrap" }}>
                <ListenButton lines={listenLines} />
                <button type="button" className="listen-btn" onClick={() => setShowVideo(true)}>🎬 Watch your reading video</button>
              </div>
              {showVideo && <ReadingVideo reading={active} photoUrl={photoUrl} onClose={() => setShowVideo(false)} />}
            </>
          )}
          {other ? (
            <div className="chart-flip" role="group" aria-label="Hand" style={{ marginTop: 12 }}>
              {[reading, other].map((h) => (
                <button key={h.id} type="button" className={`chart-flip-btn${active.id === h.id ? " on" : ""}`} onClick={() => setActiveId(h.id)}>
                  {String(h.preview.handSide || "").toLowerCase() === "left" ? "Left hand" : "Right hand"}
                </button>
              ))}
            </div>
          ) : lockedPreviewGated ? null : (
            <p className="soft" style={{ marginTop: 12 }}>
              One reading covers both palms.{" "}
              <a href={`/scan?side=${String(p.handSide || "").toLowerCase() === "left" ? "right" : "left"}&pair=${encodeURIComponent(reading.id)}`}>Scan your other hand</a>{" "}
              to complete it — no second unlock.
            </p>
          )}
        </div>
        {active.unlocked && active.data && chartBlock(active.data.traceNorm, active.data.handSide === "right", active.data.skinTone ?? null, active.data.photoOverlay ?? null)}
        {tier === "basic" && active.basicData && chartBlock(active.basicData.traceNorm, active.basicData.handSide === "right", active.basicData.skinTone ?? null, active.basicData.photoOverlay ?? null)}
      </div>
      </Reveal>

      <Reveal level={3}>
      {giftMsg && <p className="note" role="status">{giftMsg}</p>}
      {giftOffer && tier === "locked" && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3>🎁 You have a gift reading</h3>
          <p>Someone shared a Palm Reading gift with you. Applying it opens the basic reading on this hand — your 5 most confident findings in full, plus your hand chart — and takes 10% off the full unlock.</p>
          <button type="button" className="btn primary" disabled={applyingGift} onClick={applyGift}>
            {applyingGift ? "Applying…" : "Apply my gift"}
          </button>
        </div>
      )}
      </Reveal>

      {lockedPreviewGated && (
        <Reveal level={2}>
        <div className="card share-gate" id="share-gate">
          <h3>Share to see your preview</h3>
          <p>Your reading page is ready, but its link stays hidden here. Share it to Facebook, TikTok, Instagram, or another social app and your preview opens — your traced lines, the brief findings, and what they hint at.</p>
          <div className="share-grid">
            <button type="button" className="btn primary" disabled={sharingTarget !== ""} onClick={() => void sharePreview("sheet")}>
              {sharingTarget === "sheet" ? "Opening share…" : shareSheetReady ? "Share to social media" : "Share"}
            </button>
            <button type="button" className="btn" disabled={sharingTarget !== ""} onClick={() => void sharePreview("facebook")}>
              {sharingTarget === "facebook" ? "Opening…" : "Facebook"}
            </button>
            <button type="button" className="btn" disabled={sharingTarget !== ""} onClick={() => void sharePreview("tiktok")}>
              {sharingTarget === "tiktok" ? "Opening…" : "TikTok"}
            </button>
            <button type="button" className="btn" disabled={sharingTarget !== ""} onClick={() => void sharePreview("instagram")}>
              {sharingTarget === "instagram" ? "Opening…" : "Instagram"}
            </button>
            <button type="button" className="btn" disabled={sharingTarget !== ""} onClick={() => void sharePreview("x")}>
              {sharingTarget === "x" ? "Opening…" : "X"}
            </button>
            <button type="button" className="btn" disabled={sharingTarget !== ""} onClick={() => void sharePreview("whatsapp")}>
              {sharingTarget === "whatsapp" ? "Opening…" : "WhatsApp"}
            </button>
          </div>
          {shareMsg && <p className={previewShared ? "note" : "scan-err"} role="status">{shareMsg}</p>}
          <p className="soft">The preview opens after the social app fetches or opens your shared link. A promo code still opens the full reading without sharing.</p>
          {promoBlock}
        </div>
        </Reveal>
      )}

      {tier === "locked" && !lockedPreviewGated && (
        <>
        {/* Tabs render in the locked state too, eyeKnow-style: the
            preview content lives inside the tabs, and the unlock CTA
            sits at the end of the preview. The lock panel below is
            the sole place prices are revealed. */}
        <Reveal level={2}>
        <div className="rtabs" role="tablist" aria-label="Sections of the reading">
          {tabs.map(([id, label, sub]) => (
            <button key={id} className={`rtab ${tab === id ? "on" : ""}`} role="tab" aria-selected={tab === id} onClick={(e) => { setTab(id); e.currentTarget.closest(".rtabs")?.scrollIntoView({ block: "start" }); }}><TabIcon id={id} /><span className="rtab-txt">{label}<span className="rtab-sub">{sub}</span></span></button>
          ))}
        </div>
        <div className="tabpane" role="tabpanel">
          {tab === "overview" && (
            <div id="rsec-locked-overview" className={`rsec${flashSection === "rsec-locked-overview" ? " flash" : ""}`} data-handpart="whole" onClick={sectionTap("whole", "rsec-locked-overview")}><div className="rsec-head"><TabIcon id="overview" size={26} /><div><p className="rk">The hand & synthesis</p><h3>Your free preview</h3></div></div>
              <p>Your hand type, plus your 5 most confident findings — first lines only. The reading is led by what the scan saw most clearly:</p>
              <ul>{p.topFindings.map((f) => <li key={f.title}><strong>{f.title}:</strong> {f.detail}</li>)}</ul>
              {p.lockedTitles && p.lockedTitles.length > 0 && (
                <>
                  <p style={{ marginTop: 14 }}><strong>Also found in your hand — locked:</strong></p>
                  <ul>{p.lockedTitles.map((t) => <li key={t}>🔒 {t}</li>)}</ul>
                </>
              )}
            </div>
          )}
          {tab === "hand" && (
            <div id="rsec-locked-hand" className={`rsec${flashSection === "rsec-locked-hand" ? " flash" : ""}`} data-handpart="mounts" onClick={sectionTap("mounts", "rsec-locked-hand")}><div className="rsec-head"><TabIcon id="hand" size={26} /><div><p className="rk">The Hand</p><h3>Locked in the full report</h3></div></div>
              <p>The full hand section — the mounts weighed one against another, the thumb, and the tip-by-tip finger profiles with the Three Worlds.</p>
            </div>
          )}
          {tab === "lines" && (
            <div id="rsec-locked-lines" className={`rsec${flashSection === "rsec-locked-lines" ? " flash" : ""}`} data-handpart="lines" onClick={sectionTap("lines", "rsec-locked-lines")}><div className="rsec-head"><TabIcon id="lines" size={26} /><div><p className="rk">The Lines</p><h3>Locked in the full report</h3></div></div>
              <p>Every line read in full — Heart, Head, Life, Fate and the minor lines.</p>
            </div>
          )}
          {tab === "signs" && (
            <div id="rsec-locked-signs" className={`rsec${flashSection === "rsec-locked-signs" ? " flash" : ""}`} data-handpart="marks" onClick={sectionTap("marks", "rsec-locked-signs")}><div className="rsec-head"><TabIcon id="signs" size={26} /><div><p className="rk">Signs & Unions</p><h3>Locked in the full report</h3></div></div>
              <p>The markings and Samudrika chinha marks, unions and bracelets, and the karma synthesis.</p>
            </div>
          )}
          {tab === "compare" && (
            <div id="rsec-locked-compare" className={`rsec${flashSection === "rsec-locked-compare" ? " flash" : ""}`} data-handpart="whole" onClick={sectionTap("whole", "rsec-locked-compare")}><div className="rsec-head"><TabIcon id="compare" size={26} /><div><p className="rk">Two Hands</p><h3>Dominant vs inherited</h3></div></div>
              <p>The two-hand comparison is locked until this report is unlocked.</p>
              {other && <p className="soft">Other hand: {other.preview.handType} — {other.preview.summary}</p>}
              {other && !other.unlocked && <p className="note">The other hand’s full detail stays locked until its own report is unlocked.</p>}
            </div>
          )}
        </div>
        <button type="button" className="btn primary section-continue" onClick={() => { const n = nextTabAfter(tab); if (n) goToTab(n[0]); else scrollToId("lock-panel"); }}>{nextTabAfter(tab) ? `Continue to ${nextTabAfter(tab)![1]}` : "Continue to unlock options"}</button>
        </Reveal>
        <Reveal level={3}>
        <div className="lock-panel" id="lock-panel">
          <h3>Your reading continues from here</h3>
          <p><strong>Basic reading:</strong> your 5 most confident findings written out in full, plus your traced hand chart.</p>
          <p><strong>Full reading:</strong> everything — the full hand section (mounts, thumb, tip-by-tip finger profiles with the Three Worlds), every line read in full, the markings and Samudrika chinha marks, unions and bracelets, the karma synthesis, and the two-hand comparison. One reading covers both palms — a single unlock opens both.</p>
          {checkoutMsg && <p className="scan-err">{checkoutMsg}</p>}
          <div style={{ display: "grid", gap: 10 }}>
            <button type="button" className="btn" disabled={checkingOut !== ""} onClick={() => unlock("basic")}>
              {checkingOut === "basic" ? "Opening checkout…" : `Unlock the basic reading — ${money(prices?.basicCents ?? 300)}`}
            </button>
            <button type="button" className="btn primary" disabled={checkingOut !== ""} onClick={() => unlock("full")}>
              {checkingOut === "full" ? "Opening checkout…" : `Unlock the full reading — ${money(prices?.fullCents ?? 599)}`}
            </button>
          </div>
          {prices?.giftApplied && <p className="soft">Your gift discount is included in the full-reading price above.</p>}
          {promoBlock}
          <p className="soft">Unlock state comes only from the server. If the checkout return check does not confirm payment, the report stays locked.</p>
        </div>
        </Reveal>
        </>
      )}

      {tier === "basic" && active.basicData && (
        <>
          <Reveal level={2}>
          <div id="rsec-basic" className={`rsec${flashSection === "rsec-basic" ? " flash" : ""}`} data-handpart="whole" onClick={sectionTap("whole", "rsec-basic")}><div className="rsec-head"><TabIcon id="overview" size={26} /><div><p className="rk">Basic reading</p><h3>Your 5 most confident findings, in full</h3></div></div>
            <p>These are the points your scan saw most clearly, written out completely. The rest of your hand — the full hand section, every line in full, the marks and unions — waits in the full reading.</p>
            {active.basicData.findings.map((f) => (
              <div key={f.title} style={{ marginTop: 14 }}>
                <p style={{ margin: 0 }}><strong>{f.title}</strong>{typeof f.confidence === "number" ? <span className="soft"> · confidence {f.confidence}</span> : null}</p>
                <p style={{ marginTop: 4 }}>{f.detail}</p>
              </div>
            ))}
          </div>
          </Reveal>
          <Reveal level={3}>
          <div className="lock-panel" id="lock-panel">
            <h3>The full reading is still locked</h3>
            <p>Everything beyond these five findings: the mounts, thumb and finger profiles in full, every line read completely, markings, chinha, unions and bracelets, the karma synthesis, and the two-hand comparison. One reading covers both palms — a single unlock opens both.</p>
            {checkoutMsg && <p className="scan-err">{checkoutMsg}</p>}
            <button type="button" className="btn primary" disabled={checkingOut !== ""} onClick={() => unlock("full")}>
              {checkingOut === "full" ? "Opening checkout…" : `Unlock the full reading — ${money(prices?.fullCents ?? 599)}`}
            </button>
            {prices?.giftApplied && <p className="soft">Your gift discount is included in that price.</p>}
            {reading.giftDiscount && !prices && <p className="soft">Your 10% gift discount will be applied at checkout.</p>}
            {promoBlock}
          </div>
          <div className="reading-actions">
            <button type="button" className="btn" onClick={download}>Download this reading</button>
            <a className="btn" href={`/scan?side=${String(p.handSide || "").toLowerCase() === "left" ? "right" : "left"}&pair=${encodeURIComponent(reading.id)}`}>Scan your other hand</a>
          </div>
          </Reveal>
        </>
      )}

      {active.unlocked && active.data && (
        <>
          <Reveal level={2}>
          {(() => {
            /* Photo-gap prompt: whenever the reading is missing any
               of the three self-reported answers (old readings, or
               a sitting where some were skipped). The full
               report is never blocked — this only offers to add
               them, in place, via PATCH. */
            const d = active.data!;
            const missing = [d.dominantHand, d.thumbFlexibility, d.palmFirmness].filter((v) => v == null).length;
            if (missing === 0) return null;
            if (showGapQuestions) {
              return (
                <div style={{ marginBottom: 16 }}>
                  {gapErr && <p className="scan-err">{gapErr}</p>}
                  <PhotoGapQuestions
                    initial={{ dominantHand: d.dominantHand ?? null, thumbFlexibility: d.thumbFlexibility ?? null, palmFirmness: d.palmFirmness ?? null }}
                    onContinue={async (a) => {
                      const hasAny = a.dominantHand !== null || a.thumbFlexibility !== null || a.palmFirmness !== null;
                      if (!hasAny) { setShowGapQuestions(false); return; }
                      setGapErr("");
                      try {
                        await patchDetails(readingId!, a);
                        window.location.href = `/reading/${encodeURIComponent(readingId!)}`;
                      } catch {
                        setGapErr("Those details could not be saved — the report is unchanged. Please try again.");
                      }
                    }}
                    onBack={() => setShowGapQuestions(false)}
                    backLabel="Cancel"
                  />
                </div>
              );
            }
            return (
              <div className="card" style={{ marginBottom: 16 }}>
                <h3>{missing === 3 ? "A photo can’t tell us everything — add 3 quick details" : "A photo can’t tell us everything — add the missing details"}</h3>
                <p>{missing === 3 ? "Which hand you use most, how your thumb bends, and how your palm feels are details no photograph can show — and they sharpen this reading. Three quick questions, all optional." : "Some of these details are already filled in from your last answers — just add the ones still missing. All optional, as always."}</p>
                <button type="button" className="btn primary" onClick={() => setShowGapQuestions(true)}>Add these details</button>
              </div>
            );
          })()}
          <div className="rtabs" role="tablist" aria-label="Sections of the reading">
            {tabs.map(([id, label, sub]) => (
              <button key={id} className={`rtab ${tab === id ? "on" : ""}`} role="tab" aria-selected={tab === id} onClick={(e) => { setTab(id); e.currentTarget.closest(".rtabs")?.scrollIntoView({ block: "start" }); }}><TabIcon id={id} /><span className="rtab-txt">{label}<span className="rtab-sub">{sub}</span></span></button>
            ))}
          </div>
          {(() => {
            if (tab === "compare") {
              return (
                <div className="tabpane" role="tabpanel">
                  <div id="rsec-compare-0" className={`rsec${flashSection === "rsec-compare-0" ? " flash" : ""}`} data-handpart="whole" onClick={sectionTap("whole", "rsec-compare-0")}><div className="rsec-head"><TabIcon id="compare" size={26} /><div><p className="rk">Two Hands</p><h3>Dominant vs inherited</h3></div></div>
                    <p>{comparisonText(reading.data ?? null, other?.data ?? null)}</p>
                    {other && <p className="soft">Other hand: {other.preview.handType} — {other.preview.summary}</p>}
                    {!other?.unlocked && other && <p className="note">Both palms are one reading — a single unlock opens the full detail for both.</p>}
                  </div>
                </div>
              );
            }
            const sections = buildSections(active.data!)[tab as "overview" | "hand" | "lines" | "signs"];
            return (
              <div className="tabpane" role="tabpanel">
                {sections.map((s, idx) => {
                  const sectionId = `rsec-${tab}-${idx}`;
                  const part = handPartFor(tab, s.kicker, s.title);
                  const next = sections[idx + 1];
                  const nextTab = nextTabAfter(tab);
                  const visibleBody = s.fingerCards
                    ? s.body.filter((b) => !s.fingerCards!.some((c) => b.includes(c.name)))
                    : s.body;
                  return (
                    <div className={`rsec${flashSection === sectionId ? " flash" : ""}`} id={sectionId} key={s.title} data-handpart={part} onClick={sectionTap(part, sectionId)}>
                      <p className="rk">{s.kicker}</p><h3>{s.title}</h3>
                      {visibleBody.slice(0, 1).map((b, i) => <p key={i}>{b}</p>)}
                      {s.fingerCards && (
                        <div className="finger-cards">
                          {s.fingerCards.map((c) => (
                            <button type="button" key={c.name} className={`finger-card${activePart === c.part ? " flash" : ""}`} onClick={() => flashPart(c.part, sectionId)}>
                              <span className="finger-card-head">
                                <span className="finger-card-icon"><FingerTips tip={c.tip} /></span>
                                <span><span className="tip-label">{c.tip} tip</span><h4>{c.name}</h4></span>
                              </span>
                              <p>{c.detail}</p>
                            </button>
                          ))}
                        </div>
                      )}
                      {visibleBody.slice(1).map((b, i) => <p key={i}>{b}</p>)}
                    </div>
                  );
                })}
                {/* One Continue per tab — Overview, The Hand, The
                    Lines, Signs & Unions only (Adam, 2026-11-30:
                    a Continue under every section was all over
                    the place). */}
                {nextTabAfter(tab) && (
                  <button type="button" className="btn primary section-continue" onClick={() => goToTab(nextTabAfter(tab)![0])}>
                    Continue to {nextTabAfter(tab)![1]}
                  </button>
                )}
              </div>
            );
          })()}
          </Reveal>
          <Reveal level={3}>
          <div className="reading-actions" id="reading-actions-end">
            <button type="button" className="btn" onClick={download}>Download this reading</button>
            <a className="btn primary" href={`/scan?side=${String(p.handSide || "").toLowerCase() === "left" ? "right" : "left"}&pair=${encodeURIComponent(reading.id)}`}>Scan your other hand — and compare</a>
            <a className="btn" href="/scan">Start a new sitting</a>
          </div>
          </Reveal>
        </>
      )}
      <div className={`hand-guide${guideOn ? " on" : ""}${guideDim ? " dim" : ""}${guideFlash ? " flash" : ""}`} aria-hidden="true">
        <MiniHand part={guidePart} mirror={p.handSide === "right"} traceNorm={active.data?.traceNorm ?? active.basicData?.traceNorm ?? p.traceNorm ?? null} skinTone={active.data?.skinTone ?? active.basicData?.skinTone ?? p.skinTone ?? null} />
      </div>
    </div>
  );
}
