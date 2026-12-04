import type { PalmAnalysis, PhotoGapAnswers, RidgePattern, ServerReading } from "./types";

export interface MeResponse {
  configured: boolean;
  user: { id: string; email: string } | null;
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers || {}) } });
  if (!res.ok) {
    const err = new Error(`Request failed (${res.status})`) as Error & { status: number };
    err.status = res.status;
    throw err;
  }
  return res.json() as Promise<T>;
}

export async function fetchMe(): Promise<MeResponse | null> {
  try {
    return await jsonFetch<MeResponse>("/api/auth/me");
  } catch {
    return null; /* Fail closed: an unknown account state is treated as locked. */
  }
}

export async function register(email: string, password: string) {
  return jsonFetch<{ ok: boolean }>("/api/auth/register", { method: "POST", body: JSON.stringify({ email, password }) });
}
export async function login(email: string, password: string) {
  return jsonFetch<{ ok: boolean }>("/api/auth/login", { method: "POST", body: JSON.stringify({ email, password }) });
}
export async function logout() {
  try { await jsonFetch("/api/auth/logout", { method: "POST", body: JSON.stringify({}) }); } catch { /* ignore */ }
}

export function claimKey(id: string) { return `palm-claim-${id}`; }
export function getClaim(id: string): string | null {
  try { return localStorage.getItem(claimKey(id)); } catch { return null; }
}
export function setClaim(id: string, token: string) {
  try {
    localStorage.setItem(claimKey(id), token);
    const ids = getGuestReadingIds();
    if (!ids.includes(id)) localStorage.setItem("palm-guest-readings", JSON.stringify([...ids, id]));
  } catch { /* ignore */ }
}
export function getGuestReadingIds(): string[] {
  const ids = new Set<string>();
  try {
    const raw = JSON.parse(localStorage.getItem("palm-guest-readings") || "[]");
    if (Array.isArray(raw)) raw.forEach((v) => { if (typeof v === "string") ids.add(v); });
  } catch { /* ignore */ }
  const last = getLastReading();
  if (last) ids.add(last);
  Object.values(getHands()).forEach((id) => ids.add(id));
  return [...ids].filter((id) => getClaim(id));
}
function forgetGuestReading(id: string) {
  try {
    localStorage.removeItem(claimKey(id));
    const raw = JSON.parse(localStorage.getItem("palm-guest-readings") || "[]");
    if (Array.isArray(raw)) localStorage.setItem("palm-guest-readings", JSON.stringify(raw.filter((v) => v !== id)));
  } catch { /* ignore */ }
}
export function setHands(hands: Record<string, string>) {
  try { localStorage.setItem("palm-hands", JSON.stringify(hands)); } catch { /* ignore */ }
}
export function getHands(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem("palm-hands") || "{}"); } catch { return {}; }
}
/* Explicit hand pairing (Adam, 2026-12-02): two palms are
 * one reading only when the second scan was started to
 * complete the first — the link is written then, naming
 * both readings. The old global "latest left + latest
 * right" pairing borrowed an old opposite hand (and its
 * unlock) into a fresh single-hand scan. */
export function pairKey(id: string) { return `palm-pair-${id}`; }
export function getPairId(id: string): string | null {
  try { return localStorage.getItem(pairKey(id)); } catch { return null; }
}
export function setPairLink(a: string, b: string) {
  try {
    localStorage.setItem(pairKey(a), b);
    localStorage.setItem(pairKey(b), a);
  } catch { /* ignore */ }
}

export function setLastReading(id: string) {
  try { localStorage.setItem("palm-last-reading", id); } catch { /* ignore */ }
}
export function getLastReading(): string | null {
  try { return localStorage.getItem("palm-last-reading"); } catch { return null; }
}

export async function saveReading(analysis: PalmAnalysis, pairId?: string | null): Promise<ServerReading> {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `palm-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  const res = await jsonFetch<{ ok: boolean; id: string; unlocked: boolean; claimToken?: string }>(
    "/api/readings",
    { method: "POST", body: JSON.stringify({ id, createdAt: Date.now(), data: analysis }) }
  );
  if (res.claimToken) setClaim(res.id, res.claimToken);
  setLastReading(res.id);
  const hands = getHands();
  hands[analysis.handSide] = res.id;
  setHands(hands);
  if (pairId && pairId !== res.id) setPairLink(res.id, pairId);
  /* Re-read from the server: the server response is the only source of
     truth for unlock state. The local full copy is discarded by callers. */
  return fetchReading(res.id);
}

/** The other palm of this one reading — only an explicit
 *  pair link written when the second hand was scanned to
 *  complete this reading. Never inferred from other scans
 *  on the device. */
export function pairFor(id: string): { pairId: string; pairClaim: string | null } | null {
  const other = getPairId(id);
  return other && other !== id ? { pairId: other, pairClaim: getClaim(other) } : null;
}

export async function fetchReading(id: string): Promise<ServerReading> {
  const claim = getClaim(id);
  const pair = pairFor(id);
  const params = new URLSearchParams();
  if (claim) params.set("claim", claim);
  if (pair) {
    params.set("pair", pair.pairId);
    if (pair.pairClaim) params.set("pairClaim", pair.pairClaim);
  }
  const q = params.toString() ? `?${params.toString()}` : "";
  const res = await jsonFetch<ServerReading>(`/api/readings/${id}${q}`);
  /* Fail closed: a response without an explicit unlocked flag is locked. */
  if (typeof res.unlocked !== "boolean") return { ...res, unlocked: false, basic: false, data: undefined, basicData: undefined };
  if (!res.unlocked) {
    /* Basic data rides along ONLY when the server says basic. */
    return { ...res, data: undefined, basicData: res.basic === true ? res.basicData : undefined };
  }
  return res;
}

export interface MyReadingSummary {
  id: string;
  createdAt: number;
  unlocked: boolean;
  basic: boolean;
  preview: ServerReading["preview"];
}

export async function fetchMyReadings(): Promise<MyReadingSummary[]> {
  try {
    const res = await jsonFetch<{ readings: MyReadingSummary[] }>("/api/readings");
    return res.readings || [];
  } catch {
    return [];
  }
}

export async function claimReading(readingId: string): Promise<boolean> {
  const token = getClaim(readingId);
  if (!token) return false;
  try {
    await jsonFetch("/api/readings/claim", { method: "POST", body: JSON.stringify({ readingId, claimToken: token }) });
    forgetGuestReading(readingId);
    return true;
  } catch {
    return false;
  }
}

export async function claimAllGuestReadings(): Promise<number> {
  let claimed = 0;
  for (const id of getGuestReadingIds()) {
    if (await claimReading(id)) claimed += 1;
  }
  return claimed;
}

export async function startCheckout(
  readingId: string,
  kind: "full" | "basic" = "full",
): Promise<{ url?: string; alreadyUnlocked?: boolean; alreadyBasic?: boolean; notConfigured?: boolean }> {
  const claim = getClaim(readingId);
  try {
    const storedRef = getStoredRef();
    const pair = pairFor(readingId);
    const res = await jsonFetch<{ url?: string; alreadyUnlocked?: boolean; alreadyBasic?: boolean }>("/api/checkout", {
      method: "POST",
      body: JSON.stringify({
        readingId,
        kind,
        ...(claim ? { claimToken: claim } : {}),
        ...(pair ? { pairId: pair.pairId, ...(pair.pairClaim ? { pairClaimToken: pair.pairClaim } : {}) } : {}),
        ...(storedRef ? { ref: storedRef } : {}),
      }),
    });
    return res;
  } catch (e) {
    if ((e as { status?: number }).status === 503) return { notConfigured: true };
    throw e;
  }
}

/** The prices the server would charge THIS visitor for THIS
 *  reading (affiliate price / gift discount resolved server-side).
 *  Used only for lock-panel labels — checkout re-resolves anyway. */
export interface PriceInfo {
  fullCents: number;
  basicCents: number;
  giftApplied: boolean;
  affiliate: boolean;
}

export async function fetchPriceInfo(readingId?: string): Promise<PriceInfo> {
  const fallback: PriceInfo = { fullCents: 599, basicCents: 300, giftApplied: false, affiliate: false };
  try {
    const claim = readingId ? getClaim(readingId) : null;
    const storedRef = getStoredRef();
    const q = readingId
      ? `?readingId=${encodeURIComponent(readingId)}${claim ? `&claim=${encodeURIComponent(claim)}` : ""}${storedRef ? `&ref=${encodeURIComponent(storedRef)}` : ""}`
      : storedRef
        ? `?ref=${encodeURIComponent(storedRef)}`
        : "";
    const res = await jsonFetch<PriceInfo>(`/api/checkout/price${q}`);
    return { ...fallback, ...res };
  } catch {
    return fallback;
  }
}

/** Submit a promo code to unlock one reading for free. The server
 *  decides: ok on a match (re-fetching decides the unlock state),
 *  invalid on a wrong/empty code, notConfigured when the server has
 *  no database — never a client-side unlock. */
export async function submitPromoCode(readingId: string, code: string): Promise<{ ok?: boolean; alreadyUnlocked?: boolean; invalid?: boolean; notConfigured?: boolean }> {
  const claim = getClaim(readingId);
  try {
    const res = await jsonFetch<{ ok?: boolean; alreadyUnlocked?: boolean }>("/api/promo", {
      method: "POST",
      body: JSON.stringify(claim ? { readingId, code, claimToken: claim } : { readingId, code }),
    });
    return { ok: true, alreadyUnlocked: res.alreadyUnlocked };
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 503) return { notConfigured: true };
    if (status === 400) return { invalid: true };
    throw e;
  }
}

/** Mint this reading's full-video share link (Adam,
 *  2026-12-03): the server confirms ownership and the
 *  full unlock, then returns the tokened /v URL that
 *  plays the full video. Null when it cannot be minted. */
export async function fetchFullVideoShareUrl(readingId: string): Promise<string | null> {
  const claim = getClaim(readingId);
  try {
    const res = await jsonFetch<{ url?: string }>(`/api/readings/${encodeURIComponent(readingId)}/video-share`, {
      method: "POST",
      body: JSON.stringify(claim ? { claimToken: claim } : {}),
    });
    return typeof res.url === "string" && res.url ? res.url : null;
  } catch {
    return null;
  }
}

export async function verifyCheckout(sessionId: string): Promise<{ unlocked: boolean; basic: boolean }> {
  try {
    const res = await jsonFetch<{ unlocked: boolean; basic?: boolean }>(`/api/checkout/verify?session_id=${encodeURIComponent(sessionId)}`);
    return { unlocked: res.unlocked === true, basic: res.basic === true };
  } catch {
    return { unlocked: false, basic: false }; /* Fail closed. */
  }
}

// ---------------------------------------------------------------------------
// Affiliates + gifts (restructure, 2026-11-05)
// ---------------------------------------------------------------------------

/** Capture a ?ref= referral: the server validates it, records the
 *  click, and sets the 30-day palm_ref cookie. Fire-and-forget. */
export async function captureRef(ref: string): Promise<void> {
  storeRef(ref);
  try {
    await jsonFetch("/api/affiliates/click", { method: "POST", body: JSON.stringify({ ref }) });
  } catch { /* ignore */ }
}

// Cookie-free fallback (2026-11-05): the referral code is ALSO
// kept in localStorage. If a visitor blocks cookies, the stored
// code restores the palm_ref cookie on the next page load and
// rides along with checkout requests; the server only ever uses
// it to look up the affiliate's stored price — the price itself
// never lives on the client.
const REF_KEY = "palm-ref";
export function storeRef(ref: string): void {
  try { if (ref) localStorage.setItem(REF_KEY, ref); } catch { /* ignore */ }
}
export function getStoredRef(): string | null {
  try { return localStorage.getItem(REF_KEY); } catch { return null; }
}

/** Mirror the palm_ref cookie into localStorage; if the cookie
 *  is gone (blocked/expired) but a stored code survives, restore
 *  the cookie through the click endpoint. Runs once per load. */
export async function syncRefStorage(): Promise<void> {
  try {
    const m = document.cookie.match(/(?:^|; )palm_ref=([^;]*)/);
    const cookieRef = m ? decodeURIComponent(m[1]) : null;
    if (cookieRef) {
      storeRef(cookieRef);
    } else {
      const stored = getStoredRef();
      if (stored) await captureRef(stored);
    }
  } catch { /* ignore */ }
}

export interface AffiliateMe {
  affiliate: { code: string; slug: string | null; price_cents: number } | null;
  dashboard: {
    clicks: number;
    earnedCents: number;
    balanceCents: number;
    sales: Array<{ charged_cents: number; share_cents: number; created_at: string }>;
    payouts: Array<{ id: string; amount_cents: number; status: string; created_at: string }>;
  } | null;
}

export async function fetchAffiliateMe(): Promise<AffiliateMe | null> {
  try {
    return await jsonFetch<AffiliateMe>("/api/affiliates/me");
  } catch {
    return null;
  }
}

export async function joinAffiliate(slug: string): Promise<{ ok?: boolean; error?: string }> {
  try {
    await jsonFetch("/api/affiliates/join", { method: "POST", body: JSON.stringify({ slug }) });
    return { ok: true };
  } catch (e) {
    const status = (e as { status?: number }).status;
    if (status === 409) return { error: "That link name is taken, or your link name is already set — link names are permanent." };
    if (status === 400) return { error: "Link names are 3–32 characters: lowercase letters, numbers and dashes." };
    return { error: "Could not join just now — try again." };
  }
}

export async function setAffiliatePrice(priceCents: number): Promise<boolean> {
  try {
    await jsonFetch("/api/affiliates/price", { method: "POST", body: JSON.stringify({ priceCents }) });
    return true;
  } catch {
    return false;
  }
}

export async function requestAffiliatePayout(): Promise<boolean> {
  try {
    const res = await jsonFetch<{ ok: boolean }>("/api/affiliates/payout", { method: "POST", body: JSON.stringify({}) });
    return res.ok === true;
  } catch {
    return false;
  }
}

export function giftTokenKey() { return "palm-gift-token"; }
export function getGiftToken(): string | null {
  try { return localStorage.getItem(giftTokenKey()); } catch { return null; }
}
export function setGiftToken(token: string) {
  try { localStorage.setItem(giftTokenKey(), token); } catch { /* ignore */ }
}
export function clearGiftToken() {
  try { localStorage.removeItem(giftTokenKey()); } catch { /* ignore */ }
}

export async function fetchGiftStatus(token: string): Promise<{ valid: boolean; claimed: boolean; refCode: string | null }> {
  try {
    return await jsonFetch(`/api/gifts/attach?token=${encodeURIComponent(token)}`);
  } catch {
    return { valid: false, claimed: false, refCode: null };
  }
}

/** Apply a stored gift link to a reading: grants basic + the 10%
 *  full-unlock discount on that reading, server-side. */
export async function attachGift(readingId: string, token: string): Promise<{ ok: boolean; refCode: string | null }> {
  const claim = getClaim(readingId);
  try {
    const res = await jsonFetch<{ ok: boolean; refCode?: string | null }>("/api/gifts/attach", {
      method: "POST",
      body: JSON.stringify(claim ? { token, readingId, claimToken: claim } : { token, readingId }),
    });
    return { ok: res.ok === true, refCode: res.refCode ?? null };
  } catch {
    return { ok: false, refCode: null };
  }
}

export async function fetchMyGifts(): Promise<Array<{ token: string; claimed: boolean }>> {
  try {
    const res = await jsonFetch<{ gifts: Array<{ token: string; claimed: boolean }> }>("/api/gifts/mine");
    return res.gifts || [];
  } catch {
    return [];
  }
}

/** Merge finger close-up analysis into a stored reading. The server
 *  merges only the allowed fields (ridge patterns, close-up flags,
 *  confirmation note) and never accepts unlock state or prices from
 *  the client. `fingersFront: []` means "provided but unassigned":
 *  the flag is recorded without changing any pattern. */
export async function patchCloseups(
  readingId: string,
  payload: { fingersFront?: RidgePattern[]; fingersBack?: boolean; backCloseupNote?: string },
): Promise<{ ok: boolean }> {
  const claim = getClaim(readingId);
  return jsonFetch<{ ok: boolean }>(`/api/readings/${encodeURIComponent(readingId)}`, {
    method: "PATCH",
    body: JSON.stringify(claim ? { ...payload, claimToken: claim } : payload),
  });
}

/** Save self-reported photo-gap answers into a stored reading. Only
 *  answered (non-null) fields are sent; the server merges strict
 *  enum values and never accepts unlock state or prices from the
 *  client. The reading page re-renders the derived sentences from
 *  the updated stored analysis. */
export async function patchDetails(
  readingId: string,
  answers: PhotoGapAnswers,
): Promise<{ ok: boolean }> {
  const claim = getClaim(readingId);
  const payload: Record<string, string> = {};
  if (answers.dominantHand) payload.dominantHand = answers.dominantHand;
  if (answers.thumbFlexibility) payload.thumbFlexibility = answers.thumbFlexibility;
  if (answers.palmFirmness) payload.palmFirmness = answers.palmFirmness;
  return jsonFetch<{ ok: boolean }>(`/api/readings/${encodeURIComponent(readingId)}`, {
    method: "PATCH",
    body: JSON.stringify(claim ? { ...payload, claimToken: claim } : payload),
  });
}
