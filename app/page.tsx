import FaithfulAnimation from "../components/FaithfulAnimation";
import SampleFindings from "../components/SampleFindings";

/**
 * Landing page only. The scan lives on its own page (/scan).
 * The hero CTA drives to the scan — never to a fake checkout, since
 * a purchase requires a reading to exist first. No prices appear
 * anywhere on this page: the reading's lock panel is the sole
 * price reveal (Adam's standing rule).
 */
export default function HomePage() {
  return (
    <>
      <section className="future-hero hero-stacked">
        <div className="future-grid">
          <div className="hero-copy">
            <p className="kicker">Palm Reading · The Classical Method</p>
            <h1>Your whole life is written in your hand. <em>Read it.</em></h1>
          </div>
          <div className="future-visual">
            <FaithfulAnimation mode="hero" />
            <p style={{ textAlign: "center", color: "#a9bda0", fontStyle: "italic", fontSize: 13, margin: "8px 0 0" }}>
              Your palm, traced — welcome to the reading.
            </p>
          </div>
          <div className="hero-copy">
            <p className="lede">
              How you love. How you think. Where your strength runs, and where your life is
              pointed. Four photographs — your palm, a close-up of it, your fingertips, and the back of your hand — and the scan
              traces every line the classical readers traced, measures your hand the way
              they measured, and reads it in their order. What is there, it reads. What
              isn&rsquo;t, it honestly says so — never invented.
            </p>
            <div className="pillrow">
              <span className="pill">✋ Hand type first</span>
              <span className="pill">⛰ Mounts &amp; thumb</span>
              <span className="pill">〰 Heart · Head · Life · Fate</span>
              <span className="pill">✦ Marks &amp; Samudrika chinha</span>
            </div>
            <div className="cta-row">
              <a className="btn primary" href="/scan">Scan my palm — free →</a>
              <span className="price-tag">Free preview · No sign-in · Four photos</span>
            </div>
            <p style={{ color: "#a9bda0", fontSize: 14, marginTop: 14 }}>
              A traditional reading, never a diagnosis. The life line is read for vitality, never lifespan.
            </p>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="section-head">
          <p className="kicker">From readings like yours</p>
          <h2>This is what a reading sounds like</h2>
        </div>
        <SampleFindings />
        <p className="soft" style={{ textAlign: "center", marginTop: 12 }}>
          Example findings, written the way yours will be — from your own hand, never a template.
        </p>
        <div className="cta-row" style={{ justifyContent: "center" }}>
          <a className="btn primary" href="/scan">What does mine say? →</a>
        </div>
      </section>

      <section className="block">
        <div className="section-head">
          <p className="kicker">What your hand is asked</p>
          <h2>Four lines — and the marks that can outrank them</h2>
        </div>
        <div className="value-grid">
          <div className="value-card"><h3>Heart — how you love</h3><p>Where it starts, where it ends, how deep it runs: who gets all of you, what you protect, and what it costs you to let go.</p></div>
          <div className="value-card"><h3>Head — how you think</h3><p>Straight or sloping, joined to the life line or free of it: logic against imagination, and how your decisions actually get made.</p></div>
          <div className="value-card"><h3>Life — your vitality</h3><p>Not a countdown — a current. Its arc and strength read as energy: how much life you spend, and how gladly you spend it.</p></div>
          <div className="value-card"><h3>Fate — your direction</h3><p>Where it rises from tells where your direction comes from — family, your own two hands, or the pull of other people&rsquo;s weather.</p></div>
        </div>
        <div className="value-card" style={{ marginTop: 16 }}>
          <h3>And everything the lines don&rsquo;t say</h3>
          <p>The mounts and the thumb — will and logic, drive and judgment. The minor lines, the union lines, the wrist bracelets. And the shaped Samudrika marks — fish, conch, lotus, trident — that the old books say can outrank faint lines entirely. Your reading takes all of it, in order.</p>
        </div>
      </section>

      <section className="block">
        <div className="section-head">
          <p className="kicker">Try before you unlock</p>
          <h2>See exactly what is free — and what the full report adds</h2>
        </div>
        <div className="tease-grid">
          <div className="tease free">
            <p className="kicker">Free preview</p>
            <h3>Your hand type + top findings</h3>
            <ul>
              <li>Elemental hand type (Earth / Air / Fire / Water) with its temperament reading</li>
              <li>Your 5 top findings, with an honest confidence for each</li>
              <li>What the scan found — and what it honestly passed over</li>
              <li>Works as a guest — no sign-in required to scan</li>
            </ul>
          </div>
          <div className="tease">
            <p className="kicker">Basic reading</p>
            <h3>Your strongest points, in full</h3>
            <ul>
              <li>Your 5 most confident findings written out completely — no trimmed first lines</li>
              <li>Your traced hand chart</li>
              <li>The rest of the hand stays locked for the full report</li>
            </ul>
          </div>
          <div className="tease full">
            <p className="kicker" style={{ color: "#d3ab4a" }}>Full report</p>
            <h3>Everything about your hand</h3>
            <ul>
              <li>The full Hand section: mounts, thumb, tip-by-tip finger profiles &amp; the Three Worlds</li>
              <li>Every line read in full — Heart, Head, Life, Fate, Sun, Mercury, Mars, Girdle</li>
              <li>Markings, Samudrika chinha marks, unions &amp; bracelets, karma synthesis</li>
              <li>The animated reading sequence, and the two-hand comparison when both hands are scanned</li>
              <li>Downloadable full reading to keep</li>
            </ul>
            <div className="cta-row">
              <a className="btn primary" href="/scan">Scan my palm — free →</a>
            </div>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="section-head">
          <p className="kicker">How it works</p>
          <h2>Three steps, on your device</h2>
        </div>
        <div className="steps">
          <div className="value-card"><div className="step-num">1</div><h3>Four photographs</h3><p>Your palm, a close-up of it, your fingertips, then the back of your hand. Lay a US quarter flat beside the palm, fully in frame, and the reading reports real millimetres — without it, proportions only.</p></div>
          <div className="value-card"><div className="step-num">2</div><h3>Watch it read</h3><p>The scan traces your lines and builds the reading on the spot — hand type and top findings first, free, in about the time the photos take.</p></div>
          <div className="value-card"><div className="step-num">3</div><h3>Unlock what you want</h3><p>Your preview costs nothing. Open the basic reading, or the full report — every line, mark and mount — from the end of your preview, through secure checkout. The reading is yours to keep.</p></div>
        </div>
        <div className="cta-row" style={{ justifyContent: "center" }}>
          <a className="btn primary" href="/scan">Scan my palm — free →</a>
        </div>
        <p className="soft" style={{ textAlign: "center", marginTop: 14 }}>
          Your photographs are for measuring only — nothing is kept but the reading itself.
        </p>
      </section>

      <section className="block">
        <div className="value-card" style={{ background: "#173f31", color: "#f3ead8", borderColor: "#d3ab4a" }}>
          <p className="kicker" style={{ color: "#d3ab4a" }}>The classical library</p>
          <h2 style={{ color: "#f3ead8" }}>Read from the masters&rsquo; own books</h2>
          <p>This isn&rsquo;t a horoscope generator. The reading follows the method — and the order — of the classical library the app was built from: Cheiro, Benham, Desbarrolles, D&rsquo;Arpentigny, and the Samudrika tradition. Where the masters disagree, the disagreement is left visible; you can browse the whole system yourself under <strong>Tradition</strong> in the menu. What the old books claimed about disease and years of life is left out — a traditional reading, never a diagnosis.</p>
        </div>
      </section>

      <section className="block">
        <div className="section-head">
          <p className="kicker">Gift a reading</p>
          <h2>Share the reading with someone</h2>
        </div>
        <div className="value-card">
          <p>Every full reading bought while signed in comes with <strong>10 gift links</strong>. Send one to a friend: they scan free, the gift opens their basic reading in full, and their full unlock is 10% off. Your gift links wait in your account after checkout.</p>
          <div className="cta-row">
            <a className="btn primary" href="/scan">Scan my palm — free →</a>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="value-card" style={{ background: "#173f31", color: "#f3ead8", borderColor: "#d3ab4a" }}>
          <p className="kicker" style={{ color: "#d3ab4a" }}>Join the team</p>
          <h2 style={{ color: "#f3ead8" }}>Want to make money?</h2>
          <p>Share Palm Reading with your own link, set your own price for the full reading, and earn half of every referred sale. Payouts are requested in the app and paid by hand — no fees, no thresholds games.</p>
          <div className="cta-row">
            <a className="btn primary goldbtn" href="/affiliates">Join the Team</a>
          </div>
        </div>
      </section>

      <section className="block">
        <div className="value-card" style={{ background: "#173f31", color: "#f3ead8", borderColor: "#d3ab4a" }}>
          <p className="kicker" style={{ color: "#d3ab4a" }}>The Android app</p>
          <h2 style={{ color: "#f3ead8" }}>The reader, in your pocket.</h2>
          <p>Palm Reading as a real app on your phone — same readings, same account. And when you scan, the app can switch on your phone&rsquo;s own light, for the clearest look at your lines the camera can get.</p>
          <div className="cta-row">
            <a className="btn primary goldbtn" href="/download/android">Download the app</a>
          </div>
          <p style={{ marginTop: 12, fontSize: "0.92em", opacity: 0.85 }}>Free · Android · Your phone will ask you to allow the install — that&rsquo;s normal for an app downloaded directly.</p>
        </div>
      </section>

      <section className="block">
        <div className="final-cta">
          <h2>Your hand is already written.</h2>
          <p>Four photographs, and you&rsquo;ll know what it says.</p>
          <div className="cta-row" style={{ justifyContent: "center" }}>
            <a className="btn primary" href="/scan">Scan my palm — free →</a>
          </div>
          <p className="final-cta-note">Free preview first · No sign-in · If a line isn&rsquo;t visible, the reading says so — nothing is invented.</p>
        </div>
      </section>
    </>
  );
}
