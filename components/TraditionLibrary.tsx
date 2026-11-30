import { ChinhaFigure, FingerTips, PalmDiagram, RidgePattern, ThumbDiagram } from "./PalmChart";

export interface LibSection { title: string; body: React.ReactNode }

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <table className="t"><thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table>
  );
}

export const TRADITION_SECTIONS: LibSection[] = [
  {
    title: "Hand shapes — the elemental four",
    body: (<><p>The modern standard classification, and the first thing judged in a sitting: it sets the temperament baseline that modifies everything read afterwards. It is measured by <strong>proportions</strong>, not size — palm length (wrist crease to the base of the middle finger) against width, and middle-finger length against palm length. Books give the categories unanimously but no single agreed percentage; a working rule is that a middle finger of roughly 80–85% or more of the palm length counts as long, and about 75% or less as short. Blends are the norm.</p>
      <Table head={["Type", "Form", "The tradition reads"]} rows={[
        ["Earth", "Square palm, short fingers", "Practical, grounded, reliable, level-headed; physical experience over intellectual pursuit; skilled manual work, rhythm, the outdoors. Shadow: stubbornness, resistance to change. Few palm lines, those present strong and clear."],
        ["Air", "Square palm, long fingers", "Intellectual, communicative, curious, social; loves ideas, analysis and detail; many clear lines. Shadow: scattered focus, over-analysis, nervous restlessness."],
        ["Fire", "Oblong palm, short fingers", "Energetic, passionate, enthusiastic, intuitive; big-picture, dislikes detail; enthusiasms intense but can be short-lived. Shadow: impulsivity, burnout."],
        ["Water", "Oblong palm, long fingers", "Sensitive, intuitive, imaginative, empathetic, artistic; many fine lines. Shadow: over-sensitivity, escapism, impressionability."],
      ]} />
      <p>The element is <strong>not</strong> the person’s zodiac sign — people of every sign occur in every hand type.</p></>),
  },
  {
    title: "Cheiro's seven types",
    body: (<><p>Cheiro’s older shape system (<em>cheirognomy</em>), kept here as a descriptive second layer. Each type may blend — hence the seventh.</p>
      <ul><li><strong>Elementary:</strong> coarse, heavy, palm-dominated hand, short fingers. Tradition describes the form only as physical and instinct-led, practical over intellectual — never as a judgement of worth.</li>
      <li><strong>Square — the Useful/Practical:</strong> square palm and fingertips. Order, method, reason, common sense, perseverance.</li>
      <li><strong>Spatulate — the Active/Nervous:</strong> fingertips widen like a spatula. Restless energy, action, independence, invention, exploration.</li>
      <li><strong>Philosophic — the Knotty:</strong> long hand, prominent finger joints. Reasoning, analysis, the search for why.</li>
      <li><strong>Conic — the Artistic:</strong> tapering, rounded fingertips. Artistic, impulsive, emotional, loves beauty and ease; a Head line sloping to Luna is its norm.</li>
      <li><strong>Psychic — the Idealistic:</strong> long, narrow, fragile hand, pointed fingers. The most idealistic and dreamy; least material.</li>
      <li><strong>Mixed:</strong> fingers of different types on one hand — versatility and many talents; shadow: changeability.</li></ul>
      <p><strong>Cheiro’s interaction rule:</strong> a Head line <em>in accordance</em> with its hand type confirms the type; a Head line <em>in opposition</em> to it — sloping on a Square hand, straight on a Conic or Psychic hand — is given <strong>greater weight</strong>, as the counter-balancing gift.</p></>),
  },
  {
    title: "The mounts & Benham's types",
    body: (<><p>The mounts are the fleshy pads, judged <strong>relative to each other in the same hand</strong>, never absolutely — by fullness, firmness, and the position of the pad’s peak (its <em>apex</em>). Benham’s whole method is finding the one or two dominant mounts: Jupiterian, Saturnian, Apollonian, Mercurian, Martian, Lunarian, Venusian. A real hand is always a combination. <strong>Flat is not “bad”</strong> — the remaining mounts are expected to be subordinate.</p>
      <Table head={["Mount", "Seat", "Prominent", "Flat"]} rows={[
        ["Venus", "Base of thumb, inside the Life line", "Warmth, generosity in affection, vitality, love of music, beauty and pleasure; magnetism", "Reserve in affection, low zest"],
        ["Jupiter", "Under the index finger", "Ambition, leadership, self-confidence, honour, ideals", "Little desire to lead; low self-belief"],
        ["Saturn", "Under the middle finger", "Seriousness, prudence, discipline, love of study and solitude", "Carelessness about duty and the future"],
        ["Apollo (Sun)", "Under the ring finger", "Art, creativity, love of beauty, brilliance, desire for recognition", "Little feeling for beauty or fame"],
        ["Mercury", "Under the little finger", "Communication, wit, commerce, science, quickness of thought", "Slow expression, shyness"],
        ["Mars, lower", "Thumb side, inside the Life line's start", "Courage, initiative, fighting spirit", "Gives in easily"],
        ["Mars, upper", "Little-finger edge, above Head-line level", "Self-control, endurance, calm resistance", "Collapses under pressure"],
        ["Luna (Moon)", "Lower little-finger quadrant, opposite Venus", "Imagination, intuition, restlessness, love of travel and change", "Prosaic and literal; dislikes change"],
      ]} />
      <p>If a pad’s apex leans toward the neighbouring finger, the neighbour’s qualities blend in. The hollow centre, the <strong>Plain of Mars</strong>, is read too: firm and fairly full, a controlled temper and resilience; very sunken, easily discouraged.</p></>),
  },
  {
    title: "The thumb & the fingers",
    body: (<><p>Benham and Cheiro call the thumb the most important single feature — it “summarises” the hand, because the lines give direction but the thumb gives execution.</p>
      <div className="illusrow"><figure className="illus"><div className="illusbox"><ThumbDiagram /></div><figcaption>Will (nail phalanx) over Logic</figcaption></figure></div>
      <ul><li><strong>First (nail) phalange = Will.</strong> Long and strong: determination, self-confidence.</li>
      <li><strong>Second phalange = Logic / Reason.</strong> Long: clear reasoning and judgement; waist-shaped, tact and diplomacy in Benham.</li>
      <li><strong>Normal:</strong> the first a trifle shorter than the second. <strong>Will longer than Logic</strong> — acts first, thinks after. <strong>Logic much longer</strong> — sees both sides, decides slowly. <strong>Equal</strong> — determination governed by judgement: “the natural leader.”</li>
      <li><strong>Size:</strong> a large thumb, strong character and follow-through; a small one, indecision in the tradition. Benham’s benchmark: held against the hand, the tip reaches about the middle of the index finger’s base phalange. A supple, back-bending thumb is adaptable and generous; a stiff one practical, determined, obstinate in excess.</li></ul>
      <p><strong>Fingers.</strong> Each finger is its mount’s domain in three phalanges — tip (mental/ideal), middle (practical), base (material); the longest phalange shows where that quality is strongest. Long fingers overall: attention to detail. Short: big-picture grasp. Smooth joints act on inspiration; knotty joints analyse — the upper knot is order in ideas, the lower, order in material things.</p>
      <Table head={["Comparison", "The tradition reads"]} rows={[
        ["Index (Jupiter) longer than ring (Apollo)", "Ambition, leadership, pride, self-confidence; in great excess, a domineering streak"],
        ["Ring (Apollo) longer than index", "Capability artistic rather than material; recognition of talent valued above money"],
        ["The two about equal", "Balanced ambition and artistry; versatile"],
        ["Little finger (Mercury) long — reaches the ring finger's top crease", "Eloquence, communication, business and scientific ability, wit"],
        ["Little finger short or low-set", "Difficulty expressing; shyness; poor commercial instinct"],
        ["All fingers lean toward one finger", "That mount's quality colours the whole outlook"],
      ]} />
      <p><strong>Fingertips:</strong> pointed — imagines, idealises, intuits; conic — reason and imagination blended, artistic impulse; square — reason rules, order and common sense; spatulate — execution, action, originality. On a Mixed hand each finger is read by its own tip.</p>
      <div className="illusrow">{["pointed", "conic", "square", "spatulate"].map((t) => <FingerTips key={t} tip={t} />)}</div></>),
  },
  {
    title: "Markings — what the small signs mean",
    body: (<><p>Every marking is read three ways: <strong>on which line or mount</strong> it falls, <strong>at what timed age</strong>, and <strong>what follows it</strong> — recovery is judged by whether the line runs clear after the mark. Line quality comes first: deep = strong and focused; broad = diffuse; pale = weakly expressed; very red = intensity; clean and clear = unimpeded.</p>
      <Table head={["Marking", "Form", "The tradition reads"]} rows={[
        ["Break", "Line stops, a gap, resumes", "Interruption and complete change in that line's domain at that age. Overlapping ends: a smooth, planned transition. Clean gap: abrupt. On the Life line, a chapter change — not an ending of life."],
        ["Island", "Line splits into two strands that rejoin, enclosing an eye", "“Never a fortunate sign” (Cheiro) — energy divided and obstructed for the island's duration."],
        ["Chain", "A series of small linked loops", "Repeated obstruction, confusion, force not sustained; on the Heart line, unsettled affections."],
        ["Fork", "Line divides into two (or three) branches", "Energy dividing into two directions — usually favourable at a line's end: versatility, two outlets. The Head line's fork is the Writer's Fork."],
        ["Branch", "A subsidiary line leaving a main line", "Rising branches: aspiration and gain. Falling: drain and disappointment. A branch to a mount takes that mount's flavour."],
        ["Star", "Three or more short lines radiating from one point", "A sudden, concentrated event — honour on Jupiter, sudden fame or fortune on Apollo, success by eloquence on Mercury."],
        ["Cross", "Two short lines crossing", "An obstacle, crisis or turning point needing effort. An independent cross between Heart and Head is the Mystic Cross — love of mystery and intuition."],
        ["Square", "Four lines forming a box around a segment", "Protection. The classic benefic modifier: difficulty in the enclosed segment is contained. Standing alone it can also mean restriction."],
        ["Dot", "A small pit or point on a line", "An acute, short, sharp incident in that domain at that age."],
        ["Bar", "A short line cutting straight across a main line", "A hindrance that temporarily stops progress; a bar goes nowhere."],
        ["Grille", "A patch of criss-crossed fine lines, usually on a mount", "Energy dissipated and confused in that mount's domain."],
        ["Triangle", "Three lines forming a closed triangle", "Generally fortunate: talent and success in that mount's domain."],
      ]} />
      <p>The two great <strong>spaces</strong>: the <strong>Quadrangle</strong>, between Heart and Head lines (wide — generous, broad-minded; narrow — narrow views; very wide — looseness of judgement), and the <strong>Great Triangle</strong>, formed by the Life, Head and Mercury lines (large and well-formed — magnanimity; small — a constricted outlook). Width profiles are recorded as structured data, not free prose.</p></>),
  },
  {
    title: "The minor lines",
    body: (<><p>For every minor line, <strong>absence is a reading in its own right</strong> — usually neutral or favourable, never missing data.</p>
      <ul><li><strong>Sun line (Apollo / Success / Brilliancy)</strong> — rises under the ring finger. Recognition, “luck,” creative success. Cheiro: without it, “even the greatest talents lie in darkness.” It is read from <em>when it appears</em>. From the Head line: success by mental effort after mid-life. From Luna: success by the favour of the public. Absent: no spotlight line; success, if it comes, comes by effort through Fate and Head.</li>
      <li><strong>Mercury line (Hepatica)</strong> — runs toward the little finger. Benham insisted on <em>Hepatica</em>; French tradition also reads it as a business line. <strong>Absent is traditionally a good sign.</strong> Straight, deep, clear and not joined to the Life line: a settled constitution and good business acumen in traditional terms. The app repeats only the traditional symbolism — it is never a health diagnosis.</li>
      <li><strong>Line of Mars</strong> — inside and parallel to the Life line: extra vitality, an inner reserve, a “guardian line.”</li>
      <li><strong>Girdle of Venus</strong> — a broken arc above the Heart line: heightened emotional sensitivity, passion, artistic feeling; fragmented, restless sensitivity. See Jaquin's correction below.</li>
      <li><strong>Ring of Solomon</strong> — an arc at the base of the index finger: wisdom, insight into people, a gift for teaching and counsel. The rare <strong>Ring of Saturn</strong> at the middle finger's base reads as solitary, restricted feeling.</li>
      <li><strong>Line of Intuition</strong> — a curve on the Luna side toward Mercury: strong instinct. <strong>Travel lines</strong> enter from the little-finger edge across Luna: long and deep, a life-shaping journey.</li>
      <li><strong>Relationship (Marriage) lines</strong> — short horizontals on the little-finger edge between the Heart line and the little finger's base. Modern reading: significant emotional unions, <em>not a literal count of marriages</em>. Long, straight and clear: a happy, settled union. A fork at the palm end, drooping toward the Heart: separation in the tradition.</li>
      <li><strong>Rascettes (Bracelets)</strong> — the creases at the wrist. Three clear and unbroken are the folk “magical girdle” in traditional symbolism only — the old year-numbers attached to each bracelet are never a lifespan, and this reading does not quote them. A chained first bracelet: unsettled early fortune in the tradition.</li></ul></>),
  },
  {
    title: "The two hands",
    body: (<><ul><li><strong>Dominant hand = the Active hand:</strong> the <em>developed</em> life — present character, conscious choices, what the person has made of their potential. In the tradition, its lines can change over a lifetime.</li>
      <li><strong>Non-dominant hand = the Passive hand:</strong> the <em>inherited</em> life — innate potential, family tendencies, the inner nature: “what you were dealt.”</li>
      <li><strong>Both are always read.</strong> Benham-era teaching blames most failed readings on reading a single hand. This app reads the dominant hand first, then the other, and makes the <em>comparison</em> a section of its own.</li>
      <li>Hands very similar: a life lived close to the inherited pattern. Dominant stronger and clearer: potential built on and exceeded. Passive stronger: endowment not yet used. A sign on the passive hand only: an inherited tendency not yet expressed, or overcome. On the dominant only: acquired by the person's own action.</li>
      <li><strong>Left and right as such mean nothing</strong> — dominance is what matters. For a left-hander, the left hand is the active one.</li></ul>
      <p>An older regional variant exists: traditional Indian (Samudrika) and older Chinese practice often used a gendered rule — for men, right active and left inherited; for women, reversed. Many modern Indian palmists have abandoned it for the universal dominant-hand rule; the reading follows the modern rule and notes the variant only here.</p></>),
  },
  {
    title: "Timing — how the books date events",
    body: (<><p>Timing is the least standardised part of the system. All timing is <strong>proportional along the line's own course in that hand</strong> — never absolute millimetres — and adjusted for hand type. The books also instruct the reader to calibrate: check the scale against a known past event visible on the line, and shift it to fit before dating anything else.</p>
      <p><strong>The Life line</strong> is read from its start, by the thumb and index, down to the wrist. Cheiro’s <em>System of Seven</em>: divide the line into periods of seven years. The Desbarrolles thread method measures the line, halves it, and divides each half in five, giving equal spaces labelled with increasing years: 6, 12, 18, 24, 30 at the midpoint, then 36, 43, 51, 60, 70. A geometric shortcut drops verticals onto the line: from the gap between index and middle fingers ≈ age 21; from the centre of the middle finger ≈ age 35.</p>
      <p><strong>The Fate line</strong> is read from the wrist upward: at the wrist, about age 5; crossing the <strong>Head line, 35</strong>; crossing the <strong>Heart line, 50</strong> in the Cheiro/Desbarrolles thread system — many modern books say <strong>55</strong>, and there is no consensus, so a reading must state which it uses (this one uses 50); the root of the middle finger, about 70. The Sun line is timed on the same scale. Relationship lines are timed in their own space: close to the Heart line ≈ 18–21, midway to the finger’s base ≈ 30–35 — and Cheiro insists any date so found be corroborated on the Fate line.</p>
      <p>Sen's phalange-year cross-check (see Samudrika) is kept separate: years located on finger phalanges, used only as a “period of emphasis” cross-checked against the palm lines — never a dated event, never lifespan. Sen himself declined to reproduce the <em>Hasta Sanjivani</em> month method, finding it unreliable; that honesty precedent is followed here.</p></>),
  },
  {
    title: "How a complete reading proceeds",
    body: (<><p>The books do not start with lines. Cheiro’s two-part structure — <em>cheirognomy</em> (shape) first, then <em>cheiromancy</em> (lines) — and Benham’s type-first method converge on the order this app follows, which is also Saint-Germain's Model Chart order (see below), used as format only:</p>
      <ol><li><strong>Both hands, general impression</strong> — size, colour, skin texture, consistency, flexibility. Note which hand is dominant.</li>
      <li><strong>Hand shape</strong> — the temperament baseline.</li>
      <li><strong>Mounts</strong> — find the dominant one or two: Benham’s “type.”</li>
      <li><strong>Thumb</strong> — how much execution stands behind everything else.</li>
      <li><strong>Fingers</strong> — relative lengths (Jupiter against Apollo first), leaning, gaps, joints, phalanges, tips.</li>
      <li><strong>The major lines, in order: Heart, Head, Life, Fate</strong> — presence, start, course, end, depth and clarity, markings, each marking timed; and their inter-relations.</li>
      <li><strong>Minor lines</strong> — as confirmation and colour. <strong>Markings and spaces</strong>, with the relationship lines traditionally read <em>last</em>.</li>
      <li><strong>Synthesis — the governing rule:</strong> <em>no sign is read alone.</em> The comparison of the two hands closes the reading: inherited pattern → developed pattern → indicated direction.</li>
      <li><strong>The delivery ethic of the manuals:</strong> readings show tendencies, not fixed fate; lines are held to change as life and character change; emphasise agency; never pronounce doom. This reading adds the modern guardrail the old texts lacked: no medical, lifespan or guaranteed-event claims, even where a 1900 page makes them.</li></ol></>),
  },
  /* ---- The five additional books ---- */
  {
    title: "Desbarrolles — Les Mystères de la Main (1859) · The Three Worlds",
    body: (<><p>Adrien Adolphe Desbarrolles (1801–1886), Paris, 1859; followed by <em>Révélations Complètes</em> (1874). Order of reading: chirognomy first (thumb, fingertips, finger knots — explicitly borrowed from D'Arpentigny, which Desbarrolles claimed to “clarify and simplify”), then mounts, then each of the seven main lines, then quadrangle, triangle and rascettes, then signs and marks.</p>
      <p><strong>The Three Worlds — his signature organising idea.</strong> The divine (intellectual/mental), abstract and material worlds are mapped onto <em>every</em> finger: nail (1st) phalanx = divine world — the ideal/spiritual aim given to that finger's quality; 2nd phalanx = abstract world — practical/business application; 3rd (base) phalanx = material world — coarse/material expression. For the thumb: 1st phalanx = will/invention/power (divine), 2nd = logic/perception/judgment (abstract), Mount of Venus counted as the 3rd phalanx = love (material). Practical rule: whichever phalanx is longest/largest on a finger governs whether that finger's quality is spent mentally, commercially or materially — for example, a long 1st phalanx on Jupiter = control for love of order and justice; a long 1st on Saturn = wisdom and love of science for its own sake.</p>
      <p>Desbarrolles also reads the letter “M” formed by the main lines as showing the three worlds in balance — a whole-palm gestalt sign, not a single line. His profession-choosing sections match hand patterns to vocations, usable only as soft “suited to” tendencies, never as a job prediction. His Kabbalistic frame (astral light, astrology, numerology) and his period “animal electricity” explanation are noted historically, not served as reasons. His timing scales are already in use in this app (see Timing) and are not re-presented as new.</p>
      <p className="note"><strong>Excluded from Desbarrolles:</strong> all health-diagnosis marks and any lifespan doctrine. None of it is rendered in this app.</p></>),
  },
  {
    title: "D'Arpentigny — La Chirognomie (1839) · Shape first, tip by tip",
    body: (<><p>Captain Casimir Stanislas D'Arpentigny, <em>La Chirognomie</em> (1839); English translation by Edward Heron-Allen as <em>The Science of the Hand</em> (1885). His only written work — and remarkably, it says <strong>absolutely nothing about the lines</strong>. It is pure chirognomy (form): hand shape, palm, fingers, thumb, knots, fingertips, nails, consistency. Any line reading attributed to him in later books is borrowed from Desbarrolles or others.</p>
      <p><strong>Seven hand types</strong> (six + catch-all), in neutral language: (1) <strong>Elementary / Large-palmed</strong> — large broad thick hard palm, thick stiff fingers, short thumb often turned back, few lines; (2) <strong>Spatulate / Necessary</strong> — palm widening toward fingers, flattened/spatulate tips, large thumb; (3) <strong>Conical / Artistic</strong> — tapering rounded tips, harmonious proportions; (4) <strong>Square / Useful</strong> — square palm and square tips; (5) <strong>Philosophic / Knotted</strong> — rather large bony palm, <em>both</em> knots well marked, nailed phalanx half-square half-conical forming an egg-shaped spatula with the upper knot, large thumb with two phalanges of nearly equal length; (6) <strong>Psychic / Pointed</strong> — long slender pointed fingers, delicate; (7) <strong>Mixed</strong> — hands fitting none of the six cleanly, which in practice is most hands.</p>
      <p><strong>The tip × knot matrix — the system's real advance, judged tip by tip:</strong> <em>smooth vs knotty</em> — smooth fingers = inspiration, intuition, passion, synthetic mind, seeing wholes, acting on impulse; knotty fingers = induction, order, arrangement, analysis, judgment, method. “Man becomes the more orderly, the less credulous, and the more logical, in proportion as the articular prominences become more strongly defined,” and knots become more marked with age. Large knots = analytical mind, small knots = synthetical mind. <em>First vs second knot:</em> the upper (first) knot = mental order/arrangement; the lower (second) knot = material order, calculation, economy, arrangement in the practical world. A finger can therefore be mentally orderly but materially disorderly and vice versa. <em>Fingertips:</em> pointed = psychic/ideal; conical = art, poetry, beauty of form; square = social utility, practical average ideas, realizable combinations, formalism; spatulate (flaring) = material usefulness, action, sense of touch. Tip shape and knot quality cross-combine — for example, conical tips + knotty joints = artistic intuition disciplined by method.</p>
      <p><strong>The Fingers profile in this app</strong> is this matrix, finger by finger, with a blend statement for the whole hand (for example, “predominantly square with a conical Mercury tip”), never a forced single type — Benham's later amendment, “shape is best judged tip by tip,” is the usable form of it. <strong>Back-of-hand rule:</strong> tips, knots and phalange lengths must be judged from the <em>back</em> of the hand, not the palm — so the shape layer ideally wants both sides of the hand, and a palm photograph alone is reported with that limit. <strong>Palm consistency</strong> is graded as its own input (thick+hard, thick+supple, hard+elastic, soft, flexible, elastic, hollow+firm) — but from a photograph it can only be appearance, with low confidence, never touch. The thumb “individualises the man” (the phrase Cheiro quotes from him): size, setting and phalange ratio, a large thumb with equal phalanges = as much logic as will-power.</p>
      <p className="note"><strong>Neutral-language rule:</strong> D'Arpentigny's original Elementary-hand wording is pejorative and racialised, and his six types were stated for men's hands only with a separate women's section. Both are rewritten in neutral temperament language (for example, “practical, concrete, routine-oriented”) for all hands, or omitted. No character-verdict chapter from later compendia is attributed to him — his book is a shape book, with no line doctrine at all.</p></>),
  },
  {
    title: "Saint-Germain — The Practice of Palmistry (1897) · The Model Chart, format only",
    body: (<><p>“Comte C. de Saint-Germain” = Edgar de Valcourt-Vermont (b. 1846), Chicago Times journalist, founder of the short-lived first American Chirological Society, Chicago, 1897. Earlier books 1884–1897 (<em>Handbook of Modern Palmistry</em>, <em>Practical Palmistry</em>).</p>
      <p className="note"><strong>Plagiarism caveat — read before citing him.</strong> Modern historiography judges this one of the worst and most inaccurate palmistry books ever written: it presents a forged “introduction by Desbarrolles” (Desbarrolles had died in 1886, eleven years earlier), re-presents long sections of Desbarrolles' <em>Révélations Complètes</em> while excising the Kabbalistic material that was Desbarrolles' only distinctive contribution, and plagiarises D'Arpentigny, Ina Oxenford and Katharine St Hill, with the “special marks” drawn from Renaissance writer Taisnier — marks “not ever seen by any handreader since the fifteenth century.” <strong>Do not cite Saint-Germain as an authority without this caveat; cite Desbarrolles/D'Arpentigny as the underlying sources instead.</strong></p>
      <p><strong>What is incorporable is format, not doctrine.</strong> (a) The <strong>Model Chart for Complete Hand-Reading</strong> — a fixed reading order usable as the app's pipeline checklist: palm → fingers → thumb → mounts (ranked) → connecting lines including the Girdle → Life/Head/Heart/Fate/Sun/Liver/Union (each + influences) → quadrangle → triangle → finger/thumb signs → rascette, each recorded for left and right separately. This app follows that order as its pipeline. (b) The <strong>Palmistic Dictionary</strong> — an A-to-Z lookup (trait → combination of features) rather than a line-by-line narrative, a useful data model: each output trait backed by a named feature combination. (c) Systematic <strong>Lines of Influence</strong> recorded separately for Life, Fate and Sun lines, and “lines connecting mounts” as their own checklist item. His distinctive lines given their own chapters — Line of Mars (sister line inside the Life line), Line of Liver/Health, Via Lasciva (the “milky way” from wrist across Luna, parallel to the Liver line; as a <em>sister line</em> it “repairs many of [the Liver line's] defects” — the usable, non-moral part), Line of Intuition (curving Moon-to-Mercury arc) — are otherwise the standard set. His timing appendix (Christensen's table for Head and Heart lines) is treated as a historical timing variant to cross-check, not a replacement for the Desbarrolles scales already in use; its accuracy is asserted, not demonstrated, and its numeric values are not published here.</p>
      <p className="note"><strong>Excluded from Saint-Germain:</strong> the Dictionary's character-verdict and health-verdict entries, and the phrenology comparison chapter (not palmistry at all). The structure (dictionary + checklist) may be borrowed; the entries in these categories may not.</p></>),
  },
  {
    title: "Samudrika Shastra — the Indian tradition · Chinha marks & karma",
    body: (<><p>No single author. <em>Samudrika Shastra</em> (Sanskrit, “science of bodily marks,” attributed to the sage Samudra) is the whole-body science; <em>Hast Samudrika</em> is its hand branch. The usable English spine is <strong>K. C. Sen, <em>Hast Samudrika Shastra</em></strong> (compilation, early 20th c.), beside <strong>Garuda Purana, chapter LXV</strong>. Sen cites the deeper Sanskrit layer: Varahamihira's <em>Brihat Samhita</em>, <em>Samudrika Chintamani</em>, <em>Brihat Samudrika Shastra</em>, <em>Hasta Sanjivani</em>. A south-Indian rival school, <em>Sariraka/Shariraka Shastra</em> (Kartikeya/Skanda), claims up to 153 rekhas and reads the life line from palm base upward — noted as a variant, not merged with Sen.</p>
      <p><strong>Karma framing (distinctive, and safe as explanation):</strong> major lines = <em>prarabdha</em> karma (fixed/inherited, already set); minor lines = <em>kriyamana</em> karma (malleable by present free will); mounts = <em>sanchita</em> karma (the storehouse, changeable by prolonged effort). This gives a principled way to say major lines change slowly and minor lines more readily — the karma synthesis note carried into every full reading.</p>
      <p className="note"><strong>Name-crossing warning — get this right before importing anything.</strong> Sen's Hindu register names the same three creases differently, and the names cross: the Western <strong>heart</strong> line = <em>Ayu Rekha</em> (“life line”); the Western <strong>head</strong> line = <em>Matri Rekha</em> (“mother's line,” also read for wealth); the Western <strong>life</strong> line = <em>Pitri Rekha</em> (“father's line,” family line). An app that blends registers will tell users their life line is their heart line. Keep one register per reading, with the other shown only as a gloss.</p>
      <p><strong>The chinha doctrine: marks can outrank lines.</strong> Sen explains men of great fortune with faint fate lines by the marks they carry; a strong mark may headline a hand whose lines are ordinary. The auspicious-mark catalogue (shaped marks, not generic stars/crosses):</p>
      <div className="illusrow">{["fish", "conch", "lotus", "trident", "flag", "pitcher", "temple", "tree"].map((k) => <ChinhaFigure key={k} kind={k} />)}</div>
      <ul><li><strong>Matsya (fish)</strong> — supreme fortune mark, wealth, authority, charity, scholarly fame; sits above the wrist; <strong>direction matters: facing the fingers = prosperity through life, facing the wrist = benefits arriving late.</strong></li>
      <li><strong>Shankha (conch)</strong> — rare; greatness joined to purity; on Mercury or Moon regions = deep learning.</li>
      <li><strong>Padma (lotus)</strong> — rare, “avatar grade”; great wealth <em>and</em> great goodness together; one of Sen's four signs of greatness.</li>
      <li><strong>Trishula (trident)</strong> — near-universal mark of the successful; a Heart line ending in a triple fork under the index finger is, in Sen's words, a “magnificent sign.” <strong>Sen's trident note is carried into readings only where a forked Heart ending is actually traced.</strong></li>
      <li><strong>Dhwaja (flag)</strong> — strength of character and riches; under the little finger = the philosopher's mark.</li>
      <li><strong>Kalasha (pitcher/pot)</strong> — wealth; another of the four greatness marks.</li>
      <li><strong>Temple / Shivalaya</strong> — rare; great rich personages in high positions, royalty, prophets, saints; Sen locates it on Tagore's palm.</li>
      <li><strong>Tree / Briksh Rekha</strong> — a line branching like a tree; many people look up to the bearer for help. Sen's ideal-hand rule: all seven lines should branch into tree form.</li>
      <li>Also: <strong>canopy</strong> (umbrella — power, wealth, respect), <strong>circle</strong> (auspicious on the Mount of the Sun, not elsewhere), <strong>bow</strong> lines, <strong>moon-and-sun</strong> marks (honoured person, gentleness), <strong>balance</strong> (shopkeeper/trader).</li>
      <li><strong>Yav (barley/wheat-eye, an island-like eye shape)</strong> — at the thumb base/knuckle = brilliant mind and respected spouse / happiness through children by location; on the head line = great intellect, on the heart line = joy. <strong>Yav-vs-island warning (Sen's own): a Yav cannot appear on major lines except head/heart — anything else so labelled is probably an island.</strong></li>
      <li><strong>Diksha Rekha</strong> (line of renunciation, under Jupiter) — Vivekananda and Gandhi are Sen's examples; clearer/longer = stronger; a half-line = disinclined to work for material advancement. In modern wording: principled, service- or mission-oriented rather than wealth-oriented.</li>
      <li><strong>Urdh Rekha</strong> (upward lines) — “marks of a prince”: upward branches, especially from the life line to Sun/Jupiter, = rise to the top of one's profession and honour.</li>
      <li><strong>Chained rascettes</strong> — all three wrist bracelets chained = life hard, money earned by hard labour (a texture variant of the rascette, distinct from the Western count).</li></ul>
      <p><strong>Ideal-ending rules:</strong> the heart line should have three forks or a lotus on Jupiter; the sun line should have a triple fork on the Sun mount. <strong>Line-quality language:</strong> a heavily lined hand = trouble; pink/clear lines = vitality/happiness in the Garuda Purana's colour language, dark/tangled lines = suffering — usable only as “clarity” language, never as health diagnosis. <strong>Mounts:</strong> the nine <em>navagraha</em> planets (Sun, Moon, Mars, Mercury, Jupiter, Venus, Saturn, plus the shadow planets). <strong>Rahu</strong> (hollow of the palm) and <strong>Ketu</strong> (base above the wrist) are <strong>modern Hindi Vedic additions — they appear in neither Sen nor the Garuda Purana</strong>; label them “modern Vedic” if used, never “shastra.” They nevertheless give names to the palm's least-examined regions (hollow and base). <strong>Left vs right:</strong> Indian view — left = past-life/inherited karma (prarabdha, ancestral), right = present-life actions (kriyamana). The traditional gender rule (man's right primary, woman's left) is superseded in modern practice by the dominant-hand rule; use the dominant rule and note the tradition. <strong>The “32 marks” honesty note:</strong> the popular “32 auspicious palm marks” claim traces to the Buddhist <em>Lakkhana Sutta</em>'s 32 marks of a Great Man, which are whole-body marks (the wheel is on the soles, not the hands). Do not claim the Sutta lists palm marks. The swastika mark is named in text only, never rendered as an unlabelled glyph in a Western app.</p>
      <p className="note"><strong>Excluded from Samudrika:</strong> lifespan timed from line length or wrist bracelets, all health verdicts, all gendered or social-status verdicts read from the palm, fertility verdicts, and character branding. Serpent and sword marks are served only in softened form, as “opposition/obstacles,” never as character defamation. The traditional count lore (a hand with only eight lines is happy; only three denotes poverty) is not served as a verdict.</p></>),
  },
  {
    title: "Jaquin — The Hand of Man (1933) · Fingertips, texture & a correction",
    body: (<><p>Noel Jaquin (1893–1974), British chirologist; pupil of Benham as a young man; <em>The Hand of Man</em> (1933), <em>The Signature of Time</em> (1940), <em>The Hand Speaks</em> (1942), <em>Hand and Disease</em> (1926), <em>The Human Hand</em> (1956). Co-founder, Society for the Study of Physiological Patterns (1945). Starting point, explicitly against line-only palmistry: the shape of fingers, palms and nails, and the <strong>texture of the skin</strong>, are the primary personality indicators; lines are read second.</p>
      <p><strong>Dermatoglyphics — his original contribution.</strong> From the 1930s he was the first to assert <em>psychological</em> significance for fingerprint patterns, with five patterns, in modern wording:</p>
      <div className="illusrow">{["loop", "whorl", "arch", "tented arch", "composite"].map((k) => <RidgePattern key={k} kind={k} />)}</div>
      <ul><li><strong>Whorl</strong> — adds an individualistic quality to whatever finger it sits on; immersed in own ideas, difficulty changing attitudes, prefers to be in charge, deep thinker, slow to speak on unfamiliar matters; on the ring finger = creative/design bent; on the thumb = slow to make up one's mind.</li>
      <li><strong>Loop</strong> — emotional elasticity, adaptability, sociability, team-working, friendly/easy-going; predominantly looped hands = flexibility but possible lack of individuality / difficulty finishing.</li>
      <li><strong>Arch (simple)</strong> — in Jaquin's harsh original wording a sign of crudeness; modern rewrite required: practical, reliable, hands-on, trustworthy, slow to open up, constant, resistant to change.</li>
      <li><strong>Tented arch</strong> — highly strung, passionate, competitive, high energy, enthusiastic; usually only on the index finger in later literature.</li>
      <li><strong>Composite</strong> (two loops in opposite directions, S/Yin-Yang form) — in Jaquin: repressive/resentful; modern rewrite: open-minded, diplomatic, philosophical, but self-conscious/indecisive.</li></ul>
      <p>Rule: the pattern <em>modifies the finger it is on</em> (whorl on Jupiter = individualistic ambition; loop on Mercury = adaptable communication), and the overall count (many loops vs many whorls) gives the balance. Later critics note contradictions (arch-heavy hands belonging to refined professors; heavily whorled people-pleasers), so present as tendency with a confidence caveat, never as a verdict.</p>
      <p className="note"><strong>Fingertip-pattern rule (this app):</strong> ridge patterns are now read from the uploaded photograph where the ridges resolve, finger by finger; a finger whose ridges cannot be resolved in that photo is marked “not assessable from this photo” and no pattern is ever invented for it. The diagrams above are library illustrations.</p>
      <p><strong>Girdle-as-sensitivity correction — a genuine correction of Cheiro/Saint-Germain:</strong> where older books read the Girdle (and its sister line) as vice, lust and intemperance, Jaquin's researches “proved this to be wrong”: it indicates <strong>degree of emotional sensitivity</strong>, to be read in conjunction with Heart and Head lines. This correction is applied wherever this app reports a Girdle. <strong>Skin texture and line fineness</strong> as a primary input: few fine lines = sensitive thinker (Jaquin's Einstein print reading: mental line running to the percussion with a wide fork = calculative genius + balance; lines few and fine = sensitive genius, hand of a thinker). <strong>Latitude/longitude approach</strong> to Head and Heart lines: later literature credits Jaquin's grid approach — judging those lines by <em>where</em> they start and end across the palm — as the basis for its own system. The precise Jaquin grid coordinates were <strong>not verified</strong> from the primary text; do not invent a coordinate table. The usable principle is: record head/heart start-mount, end-mount and span as structured data, not free prose. The “Sydney line” variant (a head line detached from the life line running to the percussion) is recorded as a named head-line variant with neutral wording (independent thinking, wide mental scope). <strong>Method:</strong> empirical handprint collection — from 1922 he collected prints of eminent people; a 1926 <em>Pearson's Magazine</em> offer brought in 10,000+ pairs of handprints. The transferable lesson: read <em>both</em> hands from prints/photos and compare, and anchor every claim to a visible feature.</p>
      <p className="note"><strong>Excluded from Jaquin:</strong> the bulk of his programme is medical palmistry — none of it may be served as health output. His Scotland Yard link was fingerprint <em>identification</em> by whole handprint, not character prediction — do not present Jaquin as a character-verdict source. Timing: <em>The Signature of Time</em> (1940) is his timing work, but no distinctive Jaquin timing scale separable from the Desbarrolles/Cheiro scales was verified; do not claim one.</p></>),
  },
];

export function TraditionLibrary() {
  return (
    <div>
      <div className="card lib-card">
        <h3>Chart of the hand</h3>
        <p>The four major lines and the mounts, in their classical positions on a right palm. Fingers are named for their mounts: index is <strong>Jupiter</strong>, middle is <strong>Saturn</strong>, ring is <strong>Apollo</strong> (the Sun), little is <strong>Mercury</strong>. The thumb-side edge is the <em>radial</em> side; the little-finger edge is the <em>percussion</em>.</p>
        <PalmDiagram />
        <p style={{ marginTop: 10 }}>Horizontal lines are read from the radial side; vertical lines — Fate and Sun — are read upward from the wrist.</p>
      </div>
      {TRADITION_SECTIONS.map((s, i) => (
        <details className="lib" key={s.title} open={i === 0}>
          <summary>{s.title}</summary>
          <div className="body">{s.body}</div>
        </details>
      ))}
    </div>
  );
}

export const SOURCES: Array<{ title: string; note: string; href?: string }> = [
  { title: "Cheiro, The Language of the Hand (1900)", note: "Full text, Archive.org", href: "https://archive.org/stream/b28096563/b28096563_djvu.txt" },
  { title: "Cheiro, Palmistry for All (1916)", note: "Full text", href: "https://www.scribd.com/document/630463086/Palmistry-for-All-Cheiro-z-lib-org" },
  { title: "Cheiro, Guide to the Hand", note: "The “System of Seven” timing", href: "https://archive.org/download/cheirosguidetoha00chei_0/cheirosguidetoha00chei_0.pdf" },
  { title: "William G. Benham, The Laws of Scientific Hand Reading (1900)", note: "Full text (IAPSOP PDF)", href: "http://iapsop.com/ssoc/1901__benham___laws_of_scientific_hand_reading.pdf" },
  { title: "Desbarrolles, Les Mystères de la Main (1859) & Révélations Complètes (1874)", note: "Three Worlds; thread timing scales", href: "https://www.handreading.nz/history/desbarolles.htm" },
  { title: "D'Arpentigny, La Chirognomie (1839) / The Science of the Hand (1885 transl.)", note: "Shape-first; seven types; tip × knot matrix", href: "https://www.handreading.nz/history/darpentigny.htm" },
  { title: "Saint-Germain, The Practice of Palmistry for Professional Purposes (1897)", note: "Model Chart format only — see the plagiarism caveat in its library section", href: "https://archive.org/stream/practicepalmist01saingoog/practicepalmist01saingoog_djvu.txt" },
  { title: "K. C. Sen, Hast Samudrika Shastra (early 20th c.) & Garuda Purana ch. LXV", note: "Chinha marks; karma framing; name-crossing warning", href: "https://archive.org/stream/in.ernet.dli.2015.125592/2015.125592.Hast-Samudrika-Shastra_djvu.txt" },
  { title: "Noel Jaquin, The Hand of Man (1933)", note: "Fingertip patterns; Girdle-as-sensitivity correction", href: "https://archive.org/stream/dli.ministry.13750/E00715_The_Hand_of_Man_djvu.txt" },
  { title: "Desbarrolles' timing method (via Professional Palmistry)", note: "Life & Fate thread scales", href: "https://mail.chestofbooks.com/new-age/palmistry/Professional/How-To-Reckon-Time-In-The-Hand.html" },
];
