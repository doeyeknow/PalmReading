"use client";
import { useEffect, useState } from "react";
import {
  claimAllGuestReadings,
  fetchMe,
  fetchMyReadings,
  getPairId,
  login,
  register,
  type MyReadingSummary,
} from "../lib/palm/api";
import { hasSharedPreview } from "../lib/palm/sharePreview";
import { HandChart, elementGlyph } from "./PalmChart";

type Row = { primary: MyReadingSummary; left?: MyReadingSummary; right?: MyReadingSummary };

function sideOf(r: MyReadingSummary): "left" | "right" | null {
  const s = String(r.preview.handSide || "").toLowerCase();
  return s === "left" || s === "right" ? s : null;
}
function elementOf(r?: MyReadingSummary): string {
  const e = String(r?.preview.element || r?.preview.handType || "").toLowerCase();
  if (e.includes("fire")) return "fire";
  if (e.includes("water")) return "water";
  if (e.includes("air")) return "air";
  if (e.includes("earth")) return "earth";
  return "earth";
}
function statusOf(r: MyReadingSummary): string {
  return r.unlocked ? "Full" : r.basic ? "Basic" : hasSharedPreview(r.id) ? "Preview" : "Share to preview";
}
function previewVisible(r: MyReadingSummary): boolean {
  return r.unlocked || r.basic || hasSharedPreview(r.id);
}
function buildRows(readings: MyReadingSummary[]): Row[] {
  const used = new Set<string>();
  const rows: Row[] = [];
  for (const r of readings) {
    if (used.has(r.id)) continue;
    used.add(r.id);
    const side = sideOf(r);
    const row: Row = { primary: r };
    if (side) row[side] = r;
    if (side) {
      /* Pair only on the explicit link written when the
         second hand completed this reading — never the
         nearest opposite-side scan (Adam, 2026-12-02). */
      const pairId = getPairId(r.id);
      const other = pairId
        ? readings.find((x) => x.id === pairId && !used.has(x.id) && sideOf(x) && sideOf(x) !== side)
        : undefined;
      if (other) {
        used.add(other.id);
        row[sideOf(other)!] = other;
      }
    }
    rows.push(row);
  }
  return rows;
}
function fmtDate(ms: number): string {
  try { return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }); }
  catch { return ""; }
}

function HandSlot({ side, reading, pairId }: { side: "left" | "right"; reading?: MyReadingSummary; pairId?: string }) {
  if (!reading) {
    return (
      <div className="dash-hand missing">
        <p className="dash-hand-side">{side === "left" ? "Left hand" : "Right hand"}</p>
        <div className="dash-missing">Not scanned yet — one reading covers both palms</div>
        <a className="btn" href={`/scan?side=${side}${pairId ? `&pair=${encodeURIComponent(pairId)}` : ""}`}>Scan {side} hand</a>
      </div>
    );
  }
  const p = reading.preview;
  if (!previewVisible(reading)) {
    return (
      <div className="dash-hand">
        <p className="dash-hand-side">{side === "left" ? "Left hand" : "Right hand"}</p>
        <div className="dash-missing">Share this reading to open its preview</div>
        <p className="soft">{fmtDate(reading.createdAt)}</p>
      </div>
    );
  }
  return (
    <div className={`dash-hand theme-${elementOf(reading)}`}>
      <p className="dash-hand-side">{side === "left" ? "Left hand" : "Right hand"}</p>
      <div className="dash-chart">
        <HandChart traceNorm={p.traceNorm || {}} mirror={side === "right"} skinTone={p.skinTone} />
      </div>
      <p className="dash-hand-type">{elementGlyph(p.element || "")} {p.handType || "Hand reading"}</p>
      <p className="soft">{fmtDate(reading.createdAt)} · {p.findingCount || 0} findings</p>
      {p.summary && <p className="dash-summary">{p.summary}</p>}
    </div>
  );
}

export default function Dashboard() {
  const [state, setState] = useState<"loading" | "signedout" | "ready" | "unconfigured">("loading");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [rows, setRows] = useState<Row[]>([]);

  async function load() {
    await claimAllGuestReadings();
    setRows(buildRows(await fetchMyReadings()));
    setState("ready");
  }
  useEffect(() => {
    let alive = true;
    (async () => {
      /* Scans live on this device: list them whether or not
         an account session is available. Signing in claims
         the payment/entitlement records, not the scans. */
      const localRows = buildRows(await fetchMyReadings().catch(() => []));
      if (!alive) return;
      setRows(localRows);
      const me = await fetchMe().catch(() => null);
      if (!alive) return;
      if (me && me.configured === false) { setState(localRows.length ? "ready" : "unconfigured"); return; }
      if (!me?.user) { setState(localRows.length ? "ready" : "signedout"); return; }
      await load();
    })();
    return () => { alive = false; };
  }, []);

  async function auth(kind: "login" | "register") {
    setBusy(true); setMsg("");
    try {
      if (kind === "login") await login(email, password); else await register(email, password);
      await load();
    } catch {
      setMsg("That did not work — check the email and password and try again.");
    } finally { setBusy(false); }
  }

  return (
    <div>
      <div className="section-head">
        <p className="kicker">Your account</p>
        <h2>My readings</h2>
      </div>
      {state === "loading" && <div className="card scan-card"><p className="soft">Loading your readings…</p></div>}
      {state === "unconfigured" && <div className="card scan-card"><p className="note">Accounts are not configured on the server yet — readings stay on this device for now.</p></div>}
      {state === "signedout" && (
        <div className="card scan-card">
          <h3 className="display" style={{ fontSize: 26, fontWeight: 600 }}>Sign in to see your scans</h3>
          <p className="soft">Scans stay on this device. Signing in claims your payment and unlock records so certificates can be reissued.</p>
          <label className="field">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
          <label className="field">Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
          <div className="cam-actions">
            <button type="button" className="btn primary" disabled={busy || !email || !password} onClick={() => auth("login")}>Sign in</button>
            <button type="button" className="btn" disabled={busy || !email || !password} onClick={() => auth("register")}>Create account</button>
          </div>
          {msg && <p className="scan-status">{msg}</p>}
        </div>
      )}
      {state === "ready" && rows.length === 0 && (
        <div className="card scan-card">
          <h3 className="display" style={{ fontSize: 26, fontWeight: 600 }}>No scans yet</h3>
          <p className="soft">Scan a hand and the reading will be saved on this device.</p>
          <a className="btn primary" href="/scan">Scan your hand</a>
        </div>
      )}
      {state === "ready" && rows.map((row) => {
        const el = elementOf(row.primary);
        const rowPreviewVisible = [row.left, row.right].some((r) => r && previewVisible(r));
        const types = rowPreviewVisible
          ? [row.left, row.right].filter(Boolean).map((r) => `${sideOf(r!) === "left" ? "Left" : "Right"} ${elementOf(r!)}`)
          : [];
        return (
          <article key={row.primary.id} className={`dash-row${rowPreviewVisible ? ` theme-${el}` : ""}`}>
            <div className="dash-row-head">
              <div>
                <p className="dash-row-title">{rowPreviewVisible ? <>{elementGlyph(row.primary.preview.element || el)} {row.primary.preview.handType || "Hand reading"}</> : "Hand reading"}</p>
                <p className="soft">{fmtDate(row.primary.createdAt)}{types.length ? ` · ${types.join(" · ")}` : ""}</p>
              </div>
              <span className="dash-badge">{row.left?.unlocked || row.right?.unlocked ? "Full" : row.left?.basic || row.right?.basic ? "Basic" : rowPreviewVisible ? "Preview" : "Share to preview"}</span>
            </div>
            <div className="dash-hands">
              <HandSlot side="left" reading={row.left} pairId={row.primary.id} />
              <HandSlot side="right" reading={row.right} pairId={row.primary.id} />
            </div>
            <div className="cam-actions">
              <a className="btn primary" href={`/reading/${encodeURIComponent(row.primary.id)}`}>Open reading</a>
            </div>
          </article>
        );
      })}
      {state === "ready" && rows.length > 0 && (
        <div className="cam-actions"><a className="btn primary" href="/scan">Scan a hand</a></div>
      )}
    </div>
  );
}
