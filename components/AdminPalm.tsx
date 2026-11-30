"use client";
import { useCallback, useEffect, useState } from "react";
import type { PalmAdminOverview } from "../lib/admin";

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Site-owner dashboard for Palm Reading (restructure,
 *  2026-11-05): every affiliate, the latest sales, and payout
 *  requests with paid/denied actions. Data comes from
 *  /api/admin/overview, which enforces the owner gate; this page
 *  only renders what the API allows. */
export default function AdminPalm() {
  const [data, setData] = useState<PalmAdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/admin/overview");
      if (res.status === 401 || res.status === 403) { setDenied(true); return; }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((await res.json()) as PalmAdminOverview);
    } catch {
      setError("Could not load the overview.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function setPayout(id: string, status: string) {
    setBusy(id);
    try {
      const res = await fetch("/api/admin/payouts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setData((prev) =>
        prev ? { ...prev, payouts: prev.payouts.map((p) => (p.id === id ? { ...p, status } : p)) } : prev,
      );
    } catch {
      setError("Could not update that payout.");
    } finally {
      setBusy(null);
    }
  }

  if (denied) {
    return (
      <section className="block">
        <div className="section-head"><p className="kicker">Admin</p><h2>Owner only</h2></div>
        <div className="card">
          <p>Sign in with the site owner account (menu → Account / Sign in), then reload this page.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="block">
      <div className="section-head">
        <p className="kicker">Admin</p>
        <h2>Affiliates &amp; Sales</h2>
      </div>
      {error && <p className="scan-err">{error}</p>}
      {!data ? (
        <p className="scan-status">Loading…</p>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          <div className="card">
            <h3>Affiliates ({data.affiliates.length})</h3>
            {data.affiliates.length === 0 ? (
              <p className="soft">No affiliates yet.</p>
            ) : (
              <ul>
                {data.affiliates.map((a) => (
                  <li key={a.code}>
                    <strong>{a.email}</strong> · /r/{a.slug ?? "—"} · price {money(a.price_cents)} · {a.clicks} clicks ·{" "}
                    {a.sales_count} sales · earned {money(a.earned_cents)}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card">
            <h3>Recent sales</h3>
            {data.sales.length === 0 ? (
              <p className="soft">No referred sales yet — an empty list here is real data, not an error.</p>
            ) : (
              <ul>
                {data.sales.map((s, i) => (
                  <li key={i}>
                    {day(s.created_at)} — {s.affiliate_email}: charged {money(s.charged_cents)}, share {money(s.share_cents)}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="card">
            <h3>Payout requests</h3>
            {data.payouts.length === 0 ? (
              <p className="soft">No payout requests yet.</p>
            ) : (
              <div style={{ display: "grid", gap: 10 }}>
                {data.payouts.map((p) => (
                  <div key={p.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                    <span>
                      <strong>{p.affiliate_email}</strong> · {money(p.amount_cents)} · {p.status} · {day(p.created_at)}
                    </span>
                    <span style={{ display: "flex", gap: 6 }}>
                      {p.status !== "paid" && (
                        <button type="button" className="btn" disabled={busy === p.id} onClick={() => setPayout(p.id, "paid")}>Mark paid</button>
                      )}
                      {p.status !== "denied" && (
                        <button type="button" className="btn" disabled={busy === p.id} onClick={() => setPayout(p.id, "denied")}>Deny</button>
                      )}
                      {p.status !== "pending" && (
                        <button type="button" className="btn" disabled={busy === p.id} onClick={() => setPayout(p.id, "pending")}>Back to pending</button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
