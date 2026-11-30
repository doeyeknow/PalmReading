"use client";
import { useEffect, useRef, useState } from "react";
import { analyzePalm } from "../lib/palm/analysis";
import { analyzeBackHand, analyzeFingerCloseup, applyPalmCloseup, mergeExtraPhotos } from "../lib/palm/extra";
import { fetchMe, saveReading } from "../lib/palm/api";
import type { HandSide, PalmAnalysis, PhotoGapAnswers, ServerReading } from "../lib/palm/types";
import { clearWizard, loadWizard, saveWizard } from "../lib/palm/wizardStore";
import { saveReadingPhoto } from "../lib/palm/readingPhotoStore";
import { previewFromAnalysis } from "../lib/palm/types";
import { PalmDiagram } from "./PalmChart";
import LiveCapture from "./LiveCapture";
import PhotoGapQuestions from "./PhotoGapQuestions";
import FaithfulAnimation from "./FaithfulAnimation";

type Phase = "capture" | "analyzing" | "reading" | "error" | "preview";
type StepId = "front" | "palmClose" | "fingersFront" | "back" | "fingersBack";

/* Two-step sitting (restructure, 2026-11-05): the palm photo and
 * the back-of-hand photo — both required, nothing else. The
 * fingertip close-ups and the pre-reading questions are gone from
 * the scan; the three photo-gap questions survive only as an
 * optional add-later card in the unlocked report. Every step
 * is photographed by the LIVE in-page camera (LiveCapture),
 * which starts with the flash on and takes the photo itself when
 * the hand is in focus — the native camera app kept discarding
 * the browser tab on the user's phone, so the page refreshed and
 * photos never submitted. The file picker remains only as the
 * fallback when the live camera cannot run. */
const STEPS: Array<{
  id: StepId;
  title: string;
  guidance: string;
  required: boolean;
  captureLabel: string;
  sideTip: string;
}> = [
  {
    id: "front",
    title: "Front of your hand",
    guidance: "Hold your palm facing the camera — open, flat, fingers relaxed and slightly apart.",
    required: true,
    captureLabel: "Take the palm photo",
    sideTip: "Place the palm like this — open, flat, fingers slightly apart, quarter beside it.",
  },
  {
    id: "palmClose",
    title: "Close-up of your palm",
    guidance:
      "Now move in close to the same palm — fill the frame with the center of your palm, lines and all. This close view lets me follow your lines further than the wide photo can, and it is where your skin's own tones are sampled from.",
    required: true,
    captureLabel: "Take the palm close-up",
    sideTip: "Move in close — the center of your palm fills the frame.",
  },
  {
    id: "fingersFront",
    title: "Close-up of your fingers",
    guidance:
      "Still the same hand, palm side facing the camera: bring your four fingertips into a row along the top of the frame, pointing up and slightly apart. The patterns on your fingertips are read from this one.",
    required: true,
    captureLabel: "Take the fingertip close-up",
    sideTip: "Four fingertips in a row, palm side up, pointing up.",
  },
  {
    id: "back",
    title: "Back of your hand",
    guidance:
      "Now turn your hand over, so the back of your hand faces the camera. Keep it flat and open, fingers relaxed and slightly apart. The back view lets the reading measure your thumb's segments, which a palm photo alone can't show.",
    required: true,
    captureLabel: "Take the back photo",
    sideTip: "Turn the hand over — same flat, open position, back facing the camera.",
  },
];

export default function ScanExperience({ initialSide }: { initialSide?: HandSide }) {
  const [phase, setPhase] = useState<Phase>("capture");
  const [side, setSide] = useState<HandSide>(initialSide || "right");
  const [stepIdx, setStepIdx] = useState(0);
  const [photos, setPhotos] = useState<Record<StepId, string | null>>({
    front: null,
    palmClose: null,
    back: null,
    fingersFront: null,
    fingersBack: null,
  });
  const [serverReading, setServerReading] = useState<ServerReading | null>(null);
  const [previewOnly, setPreviewOnly] = useState(false);
  const [analysis, setAnalysis] = useState<PalmAnalysis | null>(null);
  const [gapAnswers, setGapAnswers] = useState<PhotoGapAnswers | null>(null);
  /* The three photo-gap questions come BEFORE the scan images
     (Adam, 2026-11-30); a restored mid-sitting wizard skips
     straight back to its photo step. */
  const [questionsDone, setQuestionsDone] = useState(false);
  const [restartNonce, setRestartNonce] = useState(0);
  const [previewTab, setPreviewTab] = useState<"overview" | "hand" | "lines" | "signs">("overview");
  const [err, setErr] = useState("");
  /* Steps whose live camera was given up on (blocked, denied, or
     the user chose a photo instead) fall back to the file picker
     for that step only. */
  const [fileSteps, setFileSteps] = useState<Record<string, boolean>>({});
  /* The flip-your-hand prompt shown between the two automatic
     captures; it advances on its own timer, no button. */
  const [interlude, setInterlude] = useState(false);
  const interludeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /* The wide palm photo, kept for the report's photo view: after
     the reading saves, this device stores it under the reading
     id (never uploaded) so the report can flip between the
     illustration and the actual photograph. */
  const frontPhotoRef = useRef<string | null>(null);
  useEffect(() => () => { if (interludeTimer.current) clearTimeout(interludeTimer.current); }, []);
  /* Resume support: the browser tab can be discarded while the
     native camera is in the foreground, wiping all in-memory state.
     Until the saved sitting (if any) is read, render only a minimal
     loading state — never a flash of step 1 that would overwrite
     the restore. A restored side wins over the initialSide prop. */
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    let alive = true;
    loadWizard()
      .then((rec) => {
        if (!alive) return;
        if (rec) {
          setPhotos(rec.photos);
          setStepIdx(Math.min(rec.stepIdx, STEPS.length - 1));
          setSide(rec.side);
          setGapAnswers(rec.gapAnswers);
          setQuestionsDone(!!rec.gapAnswers || rec.stepIdx > 0 || Object.values(rec.photos).some(Boolean));
        }
        setHydrated(true);
      })
      .catch(() => {
        if (alive) setHydrated(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  /* Persist on every change, fire-and-forget — never block the UI,
     and storage failure is silent (the in-memory flow keeps working).
     Guarded by hydrated so the initial empty state can never
     overwrite a saved sitting before it is read. */
  const suppressSaveRef = useRef(false);
  /* Clear the saved sitting and suppress the next persist run, so a
     state change made in the same handler as the clear (reset,
     analysis start) cannot resurrect the record it just deleted. */
  function clearSaved() {
    suppressSaveRef.current = true;
    clearWizard();
  }
  useEffect(() => {
    if (!hydrated) return;
    if (suppressSaveRef.current) {
      suppressSaveRef.current = false;
      return;
    }
    saveWizard({ photos, stepIdx, side, gapAnswers });
  }, [hydrated, photos, stepIdx, side, gapAnswers]);

  const step = STEPS[stepIdx];
  const stepPhoto = photos[step.id];

  function restartSitting() {
    clearSaved();
    if (interludeTimer.current) clearTimeout(interludeTimer.current);
    setInterlude(false);
    setPhase("capture");
    setStepIdx(0);
    setPhotos({ front: null, palmClose: null, back: null, fingersFront: null, fingersBack: null });
    setFileSteps({});
    setServerReading(null);
    setPreviewOnly(false);
    setAnalysis(null);
    setGapAnswers(null);
    setQuestionsDone(false);
    setErr("");
    frontPhotoRef.current = null;
    setRestartNonce((n) => n + 1);
  }

  function readFile(file: File, id: StepId) {
    const reader = new FileReader();
    reader.onload = () => setPhotos((p) => ({ ...p, [id]: String(reader.result) }));
    reader.onerror = () => setErr("That photograph could not be read. Try another image.");
    reader.readAsDataURL(file);
  }

  function nextStep() {
    /* Required steps have no Next button until their photo exists,
       so reaching here without one is impossible; the guard stays
       as defence. */
    if (step.required && !stepPhoto) return;
    setStepIdx(stepIdx + 1);
  }

  function prevStep() {
    setStepIdx(stepIdx - 1);
  }

  /* The live camera took a photo by itself. Palm first: show the
     flip prompt, then move to the back on its own timer. Back
     second: the sitting is complete — cast the reading at once.
     No button is pressed anywhere in this flow. */
  function onLiveCapture(dataUrl: string) {
    const next = { ...photos, [step.id]: dataUrl };
    setPhotos(next);
    if (step.id === "fingersFront") {
      /* Palm side is finished: prompt the flip, then the back
         step starts by itself when the timer lands. */
      setInterlude(true);
      interludeTimer.current = setTimeout(() => {
        setInterlude(false);
        setStepIdx(STEPS.length - 1);
      }, 2600);
    } else if (stepIdx < STEPS.length - 1) {
      setStepIdx(stepIdx + 1);
    } else {
      void runAnalysis(next);
    }
  }

  async function runAnalysis(recArg?: Record<StepId, string | null>) {
    const rec = recArg ?? photos;
    const front = rec.front;
    const backPhoto = rec.back;
    if (!front) return;
    frontPhotoRef.current = front;
    /* The sitting is past capture: drop the saved record so a later
       visit starts fresh (a reload mid-analysis restarts the wizard
       rather than resurrecting a stale sitting). */
    clearSaved();
    setPhase("analyzing");
    setErr("");
    try {
      const base = await analyzePalm(front, side);
      /* Extra photos are best-effort and never block the reading:
         a failed extra analysis degrades to "provided but
         unresolvable" (or absent), and the front reading stands. */
      const back = backPhoto
        ? await analyzeBackHand(backPhoto, base.fingerProfiles).catch(() => null) ??
          { thumbSegments: null, backFingerNote: null }
        : null;
      /* The close-ups (Adam, 2026-11-08): fingertip patterns are
         read from the fingertip close-up where it resolves them;
         the palm close-up re-traces the lines and re-samples the
         skin from its closer detail. Both are best-effort — a
         failed close-up never blocks the reading. The photo-gap
         answers stay unanswered here; the report offers them
         later, in place. */
      const fingers = rec.fingersFront
        ? await analyzeFingerCloseup(rec.fingersFront, side, "front").catch(() => null)
        : null;
      let merged = mergeExtraPhotos(base, { back, fingersFront: fingers, fingersBack: null });
      if (rec.palmClose) {
        const withClose = await applyPalmCloseup(rec.palmClose, merged, front).catch(() => null);
        if (withClose) merged = withClose;
      }
      /* The pre-scan answers ride into the reading (Adam,
         2026-11-30: the questions are asked before the images). */
      if (gapAnswers) {
        merged.dominantHand = gapAnswers.dominantHand;
        merged.thumbFlexibility = gapAnswers.thumbFlexibility;
        merged.palmFirmness = gapAnswers.palmFirmness;
      }
      /* The reading animation runs its FULL course before any
         details open: the old code saved and switched phase the
         moment analysis finished, so a fast save cut the animation
         off before it was ever seen. Now the detected animation
         plays first (its onDone drives the save), and only then do
         the details tabs open. */
      setAnalysis(merged);
      setPhase("reading");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "The scan could not be completed.");
      setPhase("error");
    }
  }

  async function saveAndOpen(a: PalmAnalysis) {
    setErr("");
    try {
      const me = await fetchMe();
      if (me && me.configured === false) {
        /* On-device preview-only mode: no server, so no full report.
           Preview (hand type + top findings) is shown on its own
           preview phase, with a "paywall not configured yet" lock
           panel — never inline with the animation. */
        clearSaved();
        setPreviewOnly(true);
        setServerReading({ id: `preview-${Date.now()}`, createdAt: Date.now(), unlocked: false, preview: previewFromAnalysis(a) });
        setPhase("preview");
        return;
      }
      const saved = await saveReading(a);
      /* Keep this device's copy of the palm photo for the
         report's photo view (on-device only, never uploaded). */
      if (frontPhotoRef.current) await saveReadingPhoto(saved.id, frontPhotoRef.current);
      /* DISCARD the local full copy: from here on, render only from
         the server response. played=1 tells the reading page the
         detected animation already ran its course here, so it opens
         the tabs at once instead of playing the animation twice. */
      clearSaved();
      window.location.href = `/reading?id=${encodeURIComponent(saved.id)}&played=1`;
    } catch {
      /* Server unreachable: fall back to preview-only, never to a full
         report rendered from the local copy. */
      clearSaved();
      setPreviewOnly(true);
      setServerReading({ id: `preview-${Date.now()}`, createdAt: Date.now(), unlocked: false, preview: previewFromAnalysis(a) });
      setPhase("preview");
    }
  }

  /* Until the saved sitting is read, show only a minimal loading
     state — never a flash of step 1 that a later restore would
     have to overwrite. */
  if (!hydrated) {
    return (
      <div className="scan-fit">
        <div className="card scan-card">
          <p className="soft">Resuming your sitting…</p>
        </div>
      </div>
    );
  }

  return (
    <div className={phase === "capture" ? "scan-fit" : undefined}>
      {phase === "capture" && (
        <>
        <div className="section-head">
          <p className="kicker">The Sitting</p>
          <h2>Scan your hand</h2>
        </div>
        {!questionsDone ? (
          <PhotoGapQuestions
            initial={gapAnswers ?? undefined}
            continueLabel="Continue to the scan"
            onContinue={(a) => { setGapAnswers(a); setQuestionsDone(true); }}
          />
        ) : (
        <div className="card scan-card" aria-live="polite">
        <div className="scan-cols">
          <div>
            <div aria-label={`Step ${stepIdx + 1} of ${STEPS.length}`}>
              <p className="soft">Step {stepIdx + 1} of {STEPS.length} — {step.title}</p>
              <div style={{ display: "flex", gap: 6, margin: "6px 0 14px" }} aria-hidden="true">
                {STEPS.map((s, i) => (
                  <span key={s.id} style={{ flex: 1, height: 6, borderRadius: 3, background: i < stepIdx ? "#d3ab4a" : i === stepIdx ? "#173f31" : "#e3dcc4" }} />
                ))}
              </div>
            </div>
            <h3 className="display" style={{ fontSize: 30, fontWeight: 600 }}>{step.title}</h3>
            <p>{step.guidance}</p>
            {step.id === "front" && (
              <>
                <p className="note"><strong>The quarter:</strong> lay a US quarter flat beside the palm, fully in frame. Its true diameter is 24.26 mm, and the scan uses it to turn proportions into millimetres. No quarter? The scan still works — it reports proportions, with a note that it is uncalibrated.</p>
                <label className="field">Which hand is this?
                  <select value={side} onChange={(e) => setSide(e.target.value as HandSide)}>
                    <option value="right">Right hand</option>
                    <option value="left">Left hand</option>
                  </select>
                </label>
              </>
            )}
            {stepIdx > 0 && <p className="soft">{side === "right" ? "Right hand" : "Left hand"}</p>}
            {interlude ? (
              /* Between the two captures: the palm photo is in.
                 Prompt the flip; the back step starts by itself
                 when the timer lands — nothing to press. */
              <div className="flipcue" aria-live="polite">
                {photos.front && <img className="flipthumb" src={photos.front} alt="Your palm photograph" />}
                <span className="flipicon" aria-hidden="true">✋</span>
                <h3 className="display" style={{ fontSize: 26, fontWeight: 600 }}>Now flip your hand over</h3>
                <p>Same hand, turned over — back facing the camera, flat and open, fingers relaxed. The camera is already waiting, and it will take this photo by itself too.</p>
              </div>
            ) : !stepPhoto && !fileSteps[step.id] ? (
              /* The sitting's main path: the live camera takes the
                 photo itself — no shutter, no submit. */
              <LiveCapture
                key={`${step.id}-${restartNonce}`}
                side={side}
                kind={step.id === "front" ? "front" : step.id === "palmClose" ? "palmClose" : step.id === "fingersFront" ? "fingersClose" : "back"}
                onCapture={onLiveCapture}
                onFallback={() => setFileSteps((m) => ({ ...m, [step.id]: true }))}
                onRestart={restartSitting}
              />
            ) : (
            <>
            {/* NO photo frame until a photo is taken. */}
            <div className="cambox" style={{ display: stepPhoto ? undefined : "none" }}>
              {stepPhoto && <img className="shot" src={stepPhoto} alt={`Your ${step.title.toLowerCase()} photograph`} />}
            </div>
            <div className="cam-actions">
              {!stepPhoto && (
                <label className="btn primary filelabel">{step.captureLabel}<input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f, step.id); }} /></label>
              )}
              {stepPhoto && (
                <>
                  {stepIdx < STEPS.length - 1 && (
                    <button type="button" className="btn primary" onClick={nextStep}>Next</button>
                  )}
                  {stepIdx === STEPS.length - 1 && (
                    <button type="button" className="btn primary" onClick={() => runAnalysis()}>Trace the lines &amp; cast the reading</button>
                  )}
                  <button type="button" className="btn" onClick={() => setPhotos((p) => ({ ...p, [step.id]: null }))}>Retake</button>
                </>
              )}
              {stepIdx > 0 && (
                <button type="button" className="btn" onClick={prevStep}>Back</button>
              )}
              <button type="button" className="btn" onClick={restartSitting}>Start over</button>

            </div>
            </>
            )}
            {err && <p className="scan-err">{err}</p>}
          </div>
          <div className="scan-side">
            {stepIdx === 0 ? (
              <figure><div className="diagrambox"><PalmDiagram /></div>
                <figcaption>{step.sideTip}</figcaption></figure>
            ) : (
              <p className="note">{step.sideTip}</p>
            )}
          </div>
        </div>
        </div>
        )}
        </>
      )}

      {/* Animation-only phase: while the reading is being detected,
          the animation is the only thing on the page below the
          navbar — no header, no intro text, no photo, no findings. */}
      {phase === "analyzing" && (
        <FaithfulAnimation mode="scan" />
      )}

      {/* Detected-reading phase: the scan's own animation, built only
          from what was detected, plays its full course; only its
          onDone opens the details (save, then tabs). Nothing here
          navigates early on a fast save. */}
      {phase === "reading" && analysis && (
        <FaithfulAnimation mode="reading" analysis={analysis} onDone={() => saveAndOpen(analysis)} />
      )}

      {phase === "error" && (
        <div className="card scan-card">
          <h3 className="display" style={{ fontSize: 30, fontWeight: 600 }}>The scan</h3>
          <div className="scan-errbox"><p>{err}</p></div>
          <div className="cam-actions">
            <button type="button" className="btn primary" onClick={() => runAnalysis()}>Try the scan again</button>
            <button type="button" className="btn" onClick={() => { clearSaved(); setPhase("capture"); setStepIdx(0); setPhotos({ front: null, palmClose: null, back: null, fingersFront: null, fingersBack: null }); setErr(""); }}>Take new photographs</button>
          </div>
        </div>
      )}


      {phase === "preview" && serverReading && previewOnly && (
        <div>
          <div className="reading-hero">
            <div className="reading-head">
              <p className="kicker">The Reading</p>
              <p className="sub">{serverReading.preview.handSide} hand · {serverReading.preview.handType}</p>
              <p className="verdict">{serverReading.preview.summary}</p>
            </div>
          </div>
          {/* Details in tabs, eyeKnow-style, even in preview-only
              mode: the preview content lives inside the tabs, and
              the lock note sits at the end of the preview. No full
              report is ever rendered from the local copy. */}
          <div className="rtabs" role="tablist" aria-label="Sections of the reading">
            {([
              ["overview", "Overview", "The hand & synthesis"],
              ["hand", "The Hand", "Shape, mounts, thumb, fingers"],
              ["lines", "The Lines", "Heart, Head, Life, Fate & minors"],
              ["signs", "Signs & Unions", "Marks, chinha, unions"],
            ] as const).map(([id, label, sub]) => (
              <button key={id} className={`rtab ${previewTab === id ? "on" : ""}`} role="tab" aria-selected={previewTab === id} onClick={() => setPreviewTab(id)}>{label}<span>{sub}</span></button>
            ))}
          </div>
          <div className="tabpane" role="tabpanel">
            {previewTab === "overview" && (
              <div className="rsec"><p className="rk">The hand & synthesis</p><h3>Your free preview</h3>
                <p><strong>{serverReading.preview.handType}</strong> — {serverReading.preview.summary}</p>
                <ul>{serverReading.preview.topFindings.map((f) => <li key={f.title}><strong>{f.title}:</strong> {f.detail}</li>)}</ul>
              </div>
            )}
            {previewTab === "hand" && (
              <div className="rsec"><p className="rk">The Hand</p><h3>Locked in the full report</h3>
                <p>The full hand section — the mounts weighed one against another, the thumb, and the tip-by-tip finger profiles with the Three Worlds — is locked until the paywall is configured on the server.</p>
              </div>
            )}
            {previewTab === "lines" && (
              <div className="rsec"><p className="rk">The Lines</p><h3>Locked in the full report</h3>
                <p>Every line read in full — Heart, Head, Life, Fate and the minor lines — is locked until the paywall is configured on the server.</p>
              </div>
            )}
            {previewTab === "signs" && (
              <div className="rsec"><p className="rk">Signs & Unions</p><h3>Locked in the full report</h3>
                <p>The markings and Samudrika chinha marks, unions and bracelets, and the karma synthesis are locked until the paywall is configured on the server.</p>
              </div>
            )}
          </div>
          <div className="lock-panel">
            <h3>The full reading continues from here</h3>
            <p className="note"><strong>Paywall not configured yet.</strong> The full report — the hand, the lines, the signs and unions, and the two-hand comparison — is locked until the paywall is configured on the server. Nothing here is shown as unlocked without server confirmation.</p>
            <a className="btn primary" href="/scan">Scan your other hand</a>
          </div>
        </div>
      )}
    </div>
  );
}
