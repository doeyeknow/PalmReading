"use client";
import { useCallback, useEffect, useState } from "react";
import {
  fetchAffiliateMe,
  fetchMe,
  fetchMyGifts,
  joinAffiliate,
  requestAffiliatePayout,
  setAffiliatePrice,
  type AffiliateMe,
} from "../../lib/palm/api";
import AffiliateMedia from "../../components/AffiliateMedia";

const BASE = "https://palm.eyeknow.app";
const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Affiliate program (restructure, 2026-11-05), mirroring
 *  eyeKnow: join with a permanent link name, set your price
 *  ($5.99–$19.99), share your link, earn 50% of every referred
 *  full-reading sale, request payouts in the app. */
export default function AffiliatesPage() {
  const [me, setMe] = useState<{ email: string } | null | undefined>(undefined);
  const [data, setData] = useState<AffiliateMe | null>(null);
  const [gifts, setGifts] = useState<Array<{ token: string; claimed: boolean }>>([]);
  const [slug, setSlug] = useState("");
  const [joinErr, setJoinErr] = useState("");
  const [joining, setJoining] = useState(false);
  const [price, setPrice] = useState(599);
  const [priceMsg, setPriceMsg] = useState("");
  const [payoutMsg, setPayoutMsg] = useState("");
  const [copied, setCopied] = useState("");

  const load = useCallback(async () => {
    const m = await fetchMe();
    setMe(m?.user ? { email: m.user.email } : null);
    if (m?.user) {
      const a = await fetchAffiliateMe();
      setData(a);
      if (a?.affiliate) setPrice(a.affiliate.price_cents);
      setGifts(await fetchMyGifts());
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function copy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(""), 2000);
    } catch { /* clipboard unavailable */ }
  }

  async function join(e: React.FormEvent) {
    e.preventDefault();
    setJoining(true);
    setJoinErr("");
    const res = await joinAffiliate(slug.trim().toLowerCase());
    setJoining(false);
    if (res.error) {
      setJoinErr(res.error);
      return;
    }
    void load();
  }

  async function savePrice() {
    setPriceMsg("");
    const ok = await setAffiliatePrice(price);
    setPriceMsg(ok ? "Price saved." : "Could not save the price — try again.");
    if (ok) void load();
  }

  async function payout() {
    setPayoutMsg("");
    const ok = await requestAffiliatePayout();
    setPayoutMsg(ok ? "Payout requested — it's in the owner's queue." : "Nothing to pay out right now.");
    if (ok) void load();
  }

  if (me === undefined) return <p className="scan-status">Loading…</p>;

  if (!me) {
    return (
      <section className="block">
        <div className="section-head">
          <p className="kicker">Affiliates</p>
          <h2>Join the Team</h2>
        </div>
        <div className="card">
          <p>Sign in first — open the <strong>Account / Sign in</strong> item in the menu at the top of the page, then come back here to join.</p>
          <p>Affiliates share their own Palm Reading link, set their own price for the full reading, and earn half of every referred sale.</p>
        </div>
      </section>
    );
  }

  const affiliate = data?.affiliate;
  const dash = data?.dashboard;

  return (
    <section className="block">
      <div className="section-head">
        <p className="kicker">Affiliates</p>
        <h2>{affiliate ? "Your affiliate dashboard" : "Join the Team"}</h2>
        <p className="soft">Signed in as {me.email}</p>
      </div>

      {!affiliate && (
        <div className="card">
          <h3>How it works</h3>
          <ul>
            <li>Pick a link name — it's <strong>permanent</strong>, so choose one you'll keep.</li>
            <li>Set your price for the full reading, anywhere from $5.99 to $19.99.</li>
            <li>Share your link. When someone buys a full reading through it, you earn <strong>half</strong>.</li>
            <li>Request a payout here whenever you're ready; payouts are paid by the owner personally.</li>
            <li>No credit on your own purchases, and gift/basic purchases don't earn.</li>
          </ul>
          <form onSubmit={join} style={{ display: "grid", gap: 10, marginTop: 12 }}>
            <label className="field">
              Your link name
              <input
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
                placeholder="e.g. taos-hands"
                autoComplete="off"
              />
            </label>
            <p className="soft" style={{ margin: 0 }}>
              Your link will be {BASE}/r/{slug.trim().toLowerCase() || "your-name"}
            </p>
            {joinErr && <p className="scan-err">{joinErr}</p>}
            <button type="submit" className="btn primary" disabled={joining}>
              {joining ? "Joining…" : "Agree to the terms & join"}
            </button>
            <p className="soft" style={{ margin: 0 }}>
              Joining records your agreement to the affiliate terms (version 2026-11-05).
            </p>
          </form>
        </div>
      )}

      {affiliate && dash && (
        <div style={{ display: "grid", gap: 16 }}>
          <div className="card">
            <h3>Your links</h3>
            <p style={{ wordBreak: "break-all" }}>
              <strong>{BASE}/r/{affiliate.slug}</strong>
            </p>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn" onClick={() => copy(`${BASE}/r/${affiliate.slug}`, "link")}>
                {copied === "link" ? "Copied ✓" : "Copy link"}
              </button>
              <button type="button" className="btn" onClick={() => copy(`${BASE}/?ref=${affiliate.code}`, "code")}>
                {copied === "code" ? "Copied ✓" : "Copy code link"}
              </button>
            </div>
            <p className="soft">Link clicks so far: {dash.clicks}</p>
          </div>

          <div className="card">
            <h3>Your price</h3>
            <p>Full readings bought through your link charge this price. You earn half of it.</p>
            <label className="field">
              Price: {money(price)}
              <input
                type="range"
                min={599}
                max={1999}
                step={50}
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
              />
            </label>
            <button type="button" className="btn" onClick={savePrice}>Save price</button>
            {priceMsg && <p className="soft">{priceMsg}</p>}
          </div>

          <AffiliateMedia code={affiliate.code} slug={affiliate.slug} priceCents={price} />

          <div className="card">
            <h3>Earnings</h3>
            <p>
              Earned so far: <strong>{money(dash.earnedCents)}</strong> · Available balance:{" "}
              <strong>{money(dash.balanceCents)}</strong>
            </p>
            {dash.sales.length === 0 ? (
              <p className="soft">No referred sales yet.</p>
            ) : (
              <ul>
                {dash.sales.map((s, i) => (
                  <li key={i}>
                    {new Date(s.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} — sale{" "}
                    {money(s.charged_cents)}, your share {money(s.share_cents)}
                  </li>
                ))}
              </ul>
            )}
            <button type="button" className="btn primary" onClick={payout} disabled={dash.balanceCents <= 0}>
              Request payout
            </button>
            {payoutMsg && <p className="soft">{payoutMsg}</p>}
            {dash.payouts.length > 0 && (
              <ul>
                {dash.payouts.map((p) => (
                  <li key={p.id}>
                    Payout {money(p.amount_cents)} — {p.status}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card">
            <h3>Your gift links</h3>
            <p>Every full reading you buy while signed in grants 10 gift links. Each opens a free basic reading for its recipient, with 10% off their full unlock — and carries your referral.</p>
            {gifts.length === 0 ? (
              <p className="soft">No gift links yet — they arrive with your first full-reading purchase.</p>
            ) : (
              <ul>
                {gifts.map((g) => (
                  <li key={g.token} style={{ wordBreak: "break-all" }}>
                    {g.claimed ? "Used — " : ""}
                    {BASE}/gift/{g.token}{" "}
                    {!g.claimed && (
                      <button type="button" className="btn" onClick={() => copy(`${BASE}/gift/${g.token}`, g.token)}>
                        {copied === g.token ? "Copied ✓" : "Copy"}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
