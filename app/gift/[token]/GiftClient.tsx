"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  attachGift,
  captureRef,
  fetchGiftStatus,
  getLastReading,
  setGiftToken,
} from "../../../lib/palm/api";
import { routeSegment } from "../../../lib/palm/pathSegment";

/** Gift link landing (restructure, 2026-11-05): the token is kept
 *  on this device; the recipient scans free, then applies the gift
 *  to their reading — from here if they already have one, or from
 *  the banner on the reading itself. Applying grants the basic
 *  reading in full plus 10% off the full unlock. On static Pages
 *  hosting the token is read from the browser URL. */
export default function GiftClient() {
  const params = useParams();
  const token = routeSegment("gift", params.token);
  const [state, setState] = useState<"loading" | "ready" | "claimed" | "invalid" | "applied">("loading");
  const [lastId, setLastId] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!token) return;
    let alive = true;
    (async () => {
      setGiftToken(token);
      const st = await fetchGiftStatus(token);
      if (!alive) return;
      if (!st.valid) { setState("invalid"); return; }
      if (st.refCode) void captureRef(st.refCode);
      setLastId(getLastReading());
      setState(st.claimed ? "claimed" : "ready");
    })();
    return () => { alive = false; };
  }, [token]);

  async function applyToLast() {
    if (!lastId || !token) return;
    setApplying(true);
    setMsg("");
    const res = await attachGift(lastId, token);
    setApplying(false);
    if (res.ok) {
      window.location.href = `/reading?id=${encodeURIComponent(lastId)}`;
    } else {
      setMsg("That gift could not be applied — it may already have been used on another reading.");
      setState("claimed");
    }
  }

  return (
    <section className="block">
      <div className="section-head">
        <p className="kicker">A gift for you</p>
        <h2>Someone shared a Palm Reading</h2>
      </div>
      <div className="card">
        {state === "loading" && <p className="scan-status">Checking your gift…</p>}
        {state === "invalid" && (
          <>
            <h3>This gift link doesn't check out</h3>
            <p>It may have been copied incompletely. You can still scan free and see your preview.</p>
            <a className="btn primary" href="/scan">Scan free →</a>
          </>
        )}
        {state === "claimed" && (
          <>
            <h3>This gift has already been opened</h3>
            <p>Each gift link opens exactly one reading. You can still scan free and see your preview.</p>
            <a className="btn primary" href="/scan">Scan free →</a>
          </>
        )}
        {state === "ready" && (
          <>
            <h3>🎁 Your gift is ready</h3>
            <p>
              Scan your hand — two photos, palm and back — and your free preview appears. Then apply this gift
              on the reading: it opens your <strong>basic reading in full</strong> (your 5 most confident findings,
              completely written out, plus your hand chart) and takes <strong>10% off</strong> the full unlock.
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <a className="btn primary" href="/scan">Scan your hand →</a>
              {lastId && (
                <button type="button" className="btn" disabled={applying} onClick={applyToLast}>
                  {applying ? "Applying…" : "Apply to my last reading"}
                </button>
              )}
            </div>
            {msg && <p className="scan-err">{msg}</p>}
            <p className="soft">The gift stays saved on this device until you use it — no account needed.</p>
          </>
        )}
      </div>
    </section>
  );
}
