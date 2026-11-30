"use client";
import { useEffect, useRef, useState } from "react";
import { captureRef, claimAllGuestReadings, fetchMe, login, logout, register, syncRefStorage } from "../lib/palm/api";
import { TraditionLibrary, SOURCES } from "./TraditionLibrary";
import { PalmDiagram } from "./PalmChart";

type Modal = "tradition" | "sources" | "account" | null;

/* Deterministic star field for the menu galaxy: a fixed seed so the
   server render and the client render agree (no hydration mismatch). */
function mulberry32(seed: number) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const GALAXY_STARS = (() => {
  const rnd = mulberry32(20261025);
  return Array.from({ length: 110 }, (_, i) => ({
    id: i,
    left: rnd() * 100,
    top: rnd() * 100,
    size: 1 + rnd() * 2.2,
    dur: 2.2 + rnd() * 4,
    delay: -rnd() * 6,
    bright: i % 9 === 0,
  }));
})();

/* Deterministic star field for the nav-bar galaxy: same language as
   the menu galaxy, fewer stars, its own seed so the renders agree. */
const NAV_STARS = (() => {
  const rnd = mulberry32(20261026);
  return Array.from({ length: 42 }, (_, i) => ({
    id: i,
    left: rnd() * 100,
    top: rnd() * 100,
    size: 0.8 + rnd() * 1.4,
    dur: 2.2 + rnd() * 4,
    delay: -rnd() * 6,
    bright: i % 10 === 0,
  }));
})();

export default function SiteChrome() {
  /* Menu overlay phases: it slides in from the right on open and
     slides back out to the right on close. The overlay stays mounted
     through the close transition and unmounts only after the
     slide-out finishes — never instantly on close. */
  type MenuPhase = "closed" | "entering" | "open" | "closing";
  const [menuPhase, setMenuPhase] = useState<MenuPhase>("closed");
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function openMenu() {
    if (closeTimerRef.current) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
    /* Reopening mid-slide-out reverses the transition smoothly from
       wherever the overlay currently is. */
    setMenuPhase((p) => (p === "closing" ? "open" : p === "open" ? p : "entering"));
  }
  function closeMenu() {
    if (closeTimerRef.current) { clearTimeout(closeTimerRef.current); closeTimerRef.current = null; }
    /* Reduced motion: skip the slide and settle instantly. */
    if (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setMenuPhase("closed");
      return;
    }
    setMenuPhase((p) => (p === "closed" ? p : "closing"));
    closeTimerRef.current = setTimeout(() => { setMenuPhase("closed"); closeTimerRef.current = null; }, 560);
  }
  function toggleMenu() {
    if (menuPhase === "open" || menuPhase === "entering") closeMenu(); else openMenu();
  }
  /* Mounted off-screen (translateX(100%)), then eased to open on the
     next frames so the slide-in actually plays. */
  useEffect(() => {
    if (menuPhase !== "entering") return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => setMenuPhase("open")); });
    return () => { cancelAnimationFrame(raf1); if (raf2) cancelAnimationFrame(raf2); };
  }, [menuPhase]);
  const [modal, setModal] = useState<Modal>(null);
  const [user, setUser] = useState<string | null>(null);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  /* Referral capture: a ?ref=<code-or-slug> on any page is
     validated server-side, the click recorded, and the 30-day
     palm_ref cookie set — once per page load. */
  useEffect(() => {
    try {
      const ref = new URLSearchParams(window.location.search).get("ref");
      if (ref) void captureRef(ref);
      else void syncRefStorage();
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    fetchMe().then((me) => {
      if (me) { setConfigured(me.configured); setUser(me.user?.email ?? null); }
    });
  }, []);

  /* Full-page menu overlay: Escape closes it (with the slide-out),
     and the page behind it does not scroll while it is open. */
  useEffect(() => {
    if (menuPhase === "closed") return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") closeMenu(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [menuPhase]);

  function openModal(m: Modal) { closeMenu(); setModal(m); setMsg(""); }

  async function doAuth(kind: "login" | "register") {
    setBusy(true); setMsg("");
    try {
      if (kind === "login") await login(email, password); else await register(email, password);
      const me = await fetchMe();
      setUser(me?.user?.email ?? email);
      await claimAllGuestReadings();
      setMsg(kind === "login" ? "Signed in. Any guest reading on this device has been claimed into your account." : "Account created and signed in. Any guest reading on this device has been claimed into your account.");
    } catch {
      setMsg("That did not work — check the email and password and try again.");
    } finally { setBusy(false); }
  }

  async function doLogout() {
    await logout();
    setUser(null);
    setMsg("Signed out.");
  }

  return (
    <>
      <header className="topbar">
        <div className="galaxy nav-galaxy" aria-hidden="true">
          <div className="galaxy-nebula n1" />
          <div className="galaxy-nebula n2" />
          {NAV_STARS.map((s) => (
            <span
              key={s.id}
              className={s.bright ? "galaxy-star bright" : "galaxy-star"}
              style={{
                left: `${s.left}%`,
                top: `${s.top}%`,
                width: s.size,
                height: s.size,
                animationDuration: `${s.dur}s`,
                animationDelay: `${s.delay}s`,
              }}
            />
          ))}
        </div>
        <div className="galaxy-scrim" aria-hidden="true" />
        <a className="brand" href="/" aria-label="Palm Reading — home">
          <img className="brand-logo" src="/logo.webp" alt="" width={40} height={40} />
        </a>
        <button type="button" className="menu-btn" aria-label="Open navigation menu" aria-expanded={menuPhase === "open" || menuPhase === "entering"} onClick={toggleMenu}>
          <span aria-hidden="true">☰</span> Menu
        </button>
      </header>
      {menuPhase !== "closed" && (
        <div
          className={`menu-overlay${menuPhase === "open" ? " open" : menuPhase === "closing" ? " closing" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onClick={(e) => { if (e.target === e.currentTarget) closeMenu(); }}
        >
          <div className="galaxy" aria-hidden="true">
            <div className="galaxy-nebula n1" />
            <div className="galaxy-nebula n2" />
            <div className="galaxy-nebula n3" />
            <div className="galaxy-band" />
            {GALAXY_STARS.map((s) => (
              <span
                key={s.id}
                className={s.bright ? "galaxy-star bright" : "galaxy-star"}
                style={{
                  left: `${s.left}%`,
                  top: `${s.top}%`,
                  width: s.size,
                  height: s.size,
                  animationDuration: `${s.dur}s`,
                  animationDelay: `${s.delay}s`,
                }}
              />
            ))}
          </div>
          <button type="button" className="menu-overlay-x" aria-label="Close menu" onClick={closeMenu}>×</button>
          <nav className="menu-overlay-items" aria-label="Navigation">
            <a href="/scan" onClick={closeMenu}>Scan</a>
            <a href="/dashboard" onClick={closeMenu}>My readings</a>
            <a href="/reading" onClick={closeMenu}>Reading</a>
            <a href="/affiliates" onClick={closeMenu}>Affiliates</a>
            <button type="button" onClick={() => openModal("tradition")}>Tradition</button>
            <button type="button" onClick={() => openModal("sources")}>Sources</button>
            <button type="button" onClick={() => openModal("account")}>{user ? `Account · ${user}` : "Account / Sign in"}</button>
            <p className="menu-overlay-note">A traditional reading, never a diagnosis. Palmistry has no scientific validation.</p>
          </nav>
        </div>
      )}

      {modal === "tradition" && (
        <div className="modal" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="traditionTitle">
            <div className="modal-head"><div><p className="kicker">The Tradition</p><h2 id="traditionTitle">The system in the books</h2></div>
              <button type="button" className="modal-x" aria-label="Close the tradition library" onClick={() => setModal(null)}>×</button></div>
            <p className="modal-intro">The reference the reading is drawn from — the elemental hand shapes and Cheiro’s seven types, the mounts and Benham’s “types of person,” the markings, the two hands, and the timing scales, with the points where the authorities disagree left visible — plus the five additional books: Desbarrolles, D’Arpentigny, Saint-Germain, Samudrika and Jaquin.</p>
            <TraditionLibrary />
          </div>
        </div>
      )}

      {modal === "sources" && (
        <div className="modal" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
          <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="sourcesTitle">
            <div className="modal-head"><div><p className="kicker">Authorities</p><h2 id="sourcesTitle">Sources</h2></div>
              <button type="button" className="modal-x" aria-label="Close the sources" onClick={() => setModal(null)}>×</button></div>
            <p className="modal-intro">The reading and the reference above are drawn from these texts and from modern summaries of the same classical system. Full texts of the 1900 authorities are free at the links below.</p>
            <ul className="sources-list">
              {SOURCES.map((s) => (
                <li key={s.title}><strong>{s.title}</strong> — {s.note}{s.href && <>: <a href={s.href} target="_blank" rel="noopener">{new URL(s.href).hostname}</a></>}</li>
              ))}
            </ul>
            <div className="diagrambox"><PalmDiagram /></div>
          </div>
        </div>
      )}

      {modal === "account" && (
        <div className="modal" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) setModal(null); }}>
          <div className="modal-card small" role="dialog" aria-modal="true" aria-labelledby="accountTitle">
            <div className="modal-head"><div><p className="kicker">Account</p><h2 id="accountTitle">Sign in</h2></div>
              <button type="button" className="modal-x" aria-label="Close account" onClick={() => setModal(null)}>×</button></div>
            {configured === false && <p className="note">Accounts are not configured on the server yet — the app runs in on-device preview-only mode. Guest scanning works with no sign-in required.</p>}
            {user ? (
              <div>
                <p>Signed in as <strong>{user}</strong>.</p>
                <p className="soft">Your readings are saved to your account. Guest readings scanned on this device can be claimed after sign-in.</p>
                <div className="cam-actions">
                  <a className="btn primary" href="/dashboard" onClick={() => setModal(null)}>My readings</a>
                  <button type="button" className="btn" onClick={doLogout}>Sign out</button>
                </div>
              </div>
            ) : (
              <div>
                <p className="soft">Guest scanning works with no sign-in required. Sign in to keep your readings and claim guest readings into your account.</p>
                <label className="field">Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
                <label className="field">Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
                <div className="cam-actions">
                  <button type="button" className="btn primary" disabled={busy || !email || !password} onClick={() => doAuth("login")}>Sign in</button>
                  <button type="button" className="btn" disabled={busy || !email || !password} onClick={() => doAuth("register")}>Create account</button>
                </div>
              </div>
            )}
            {msg && <p className="scan-status">{msg}</p>}
          </div>
        </div>
      )}
    </>
  );
}
