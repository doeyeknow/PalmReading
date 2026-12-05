"use client";
import { useState } from "react";
import { analyzeBackCloseup, analyzeFingerCloseup } from "../lib/palm/extra";
import { fetchReading, patchCloseups } from "../lib/palm/api";
import type { HandSide, RidgePattern } from "../lib/palm/types";

/* Add-mode for the unlock prompt: capture the two finger close-ups
 * (front and back) for an already-unlocked report, analyse them
 * on-device, and merge them via PATCH. The photographs never leave
 * the device — only the close-up analysis JSON is sent. Either
 * close-up may be skipped; at least one photo is needed to submit. */
const MINI_STEPS = [
  {
    id: "fingersFront" as const,
    title: "Fingertips, palm side",
    guidance:
      "Move the camera in close to your fingertips, palm side facing the camera, all four fingertips in a row, pointing up and slightly apart.",
    captureLabel: "Take the fingertip close-up",
  },
  {
    id: "fingersBack" as const,
    title: "Fingertips, back side",
    guidance:
      "Same close-up, but with the backs of your fingers facing the camera — nails visible, fingertips in a row, pointing up and slightly apart.",
    captureLabel: "Take the back close-up",
  },
];

export default function CloseupCapture({
  readingId,
  handSide,
  onDone,
  onCancel,
}: {
  readingId: string;
  handSide: HandSide;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [miniIdx, setMiniIdx] = useState(0);
  const [photos, setPhotos] = useState<{ fingersFront: string | null; fingersBack: string | null }>({
    fingersFront: null,
    fingersBack: null,
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const step = MINI_STEPS[miniIdx];
  const stepPhoto = photos[step.id];
  const anyPhoto = photos.fingersFront !== null || photos.fingersBack !== null;

  function readFile(file: File, id: "fingersFront" | "fingersBack") {
    const reader = new FileReader();
    reader.onload = () => setPhotos((p) => ({ ...p, [id]: String(reader.result) }));
    reader.onerror = () => setErr("That photograph could not be read. Try another image.");
    reader.readAsDataURL(file);
  }

  async function submit() {
    if (!anyPhoto || busy) return;
    setBusy(true);
    setErr("");
    try {
      /* The front finger profiles, for the back-close-up comparison.
         Unlocked readings include their data; if the fetch fails the
         comparison is simply skipped. */
      let profiles = null;
      try {
        const r = await fetchReading(readingId);
        profiles = r.data?.fingerProfiles ?? null;
      } catch {
        profiles = null;
      }
      const payload: { fingersFront?: RidgePattern[]; fingersBack?: boolean; backCloseupAgrees?: boolean } = {};
      if (photos.fingersFront) {
        const res = await analyzeFingerCloseup(photos.fingersFront, handSide, "front").catch(() => null);
        /* Provided-but-unassigned still sends an empty array: the
           server records the close-up as provided (so the prompt
           clears) without changing any pattern. */
        payload.fingersFront = res && res.assigned ? res.patterns : [];
      }
      if (photos.fingersBack) {
        payload.fingersBack = true;
        if (profiles) {
          const agrees = await analyzeBackCloseup(photos.fingersBack, handSide, profiles).catch(() => null);
          if (agrees) payload.backCloseupAgrees = true;
        }
      }
      await patchCloseups(readingId, payload);
      onDone();
    } catch {
      setErr("Those close-ups could not be added — the report is unchanged. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card scan-card" aria-live="polite">
      <p className="kicker">Complete your full report</p>
      <h3 className="display" style={{ fontSize: 26, fontWeight: 600 }}>Add finger close-ups</h3>
      <p className="soft">Close-up {miniIdx + 1} of 2 — {step.title}</p>
      <div style={{ display: "flex", gap: 6, margin: "6px 0 14px" }} aria-hidden="true">
        {MINI_STEPS.map((s, i) => (
          <span key={s.id} style={{ flex: 1, height: 6, borderRadius: 3, background: i < miniIdx ? "#d3ab4a" : i === miniIdx ? "#173f31" : "#e3dcc4" }} />
        ))}
      </div>
      <p>{step.guidance}</p>
      <div className="cambox" style={{ display: stepPhoto ? undefined : "none" }}>
        {stepPhoto && <img className="shot" src={stepPhoto} alt={`Your ${step.title.toLowerCase()} photograph`} />}
      </div>
      <div className="cam-actions">
        {!stepPhoto && (
          <label className="btn primary filelabel">{step.captureLabel}<input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (f) readFile(f, step.id); }} /></label>
        )}
        {stepPhoto && (
          <>
            {miniIdx < MINI_STEPS.length - 1 && (
              <button type="button" className="btn primary" onClick={() => setMiniIdx(miniIdx + 1)}>Next</button>
            )}
            <button type="button" className="btn" onClick={() => setPhotos((p) => ({ ...p, [step.id]: null }))}>Retake</button>
          </>
        )}
        {miniIdx > 0 && (
          <button type="button" className="btn" onClick={() => setMiniIdx(miniIdx - 1)}>Back</button>
        )}
        {!stepPhoto && miniIdx < MINI_STEPS.length - 1 && (
          <button type="button" className="btn" onClick={() => setMiniIdx(miniIdx + 1)}>Skip this close-up</button>
        )}
      </div>
      {miniIdx === MINI_STEPS.length - 1 && (
        <div className="cam-actions" style={{ marginTop: 10 }}>
          <button type="button" className="btn primary" disabled={!anyPhoto || busy} onClick={submit}>
            {busy ? "Adding…" : "Add these to my report"}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      )}
      {miniIdx < MINI_STEPS.length - 1 && (
        <div className="cam-actions" style={{ marginTop: 10 }}>
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        </div>
      )}
      {!anyPhoto && miniIdx === MINI_STEPS.length - 1 && (
        <p className="soft">Take at least one close-up, or cancel — the report stays exactly as it is.</p>
      )}
      {err && <p className="scan-err">{err}</p>}
    </div>
  );
}
