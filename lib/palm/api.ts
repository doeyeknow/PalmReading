import type { PalmAnalysis, PalmScanInputs, PhotoGapAnswers, RidgePattern, ServerReading } from "./types";
import { generateBasicReport, generateFullReport, inputsFromLegacyAnalysis, previewFromInputs } from "./reportGen";
import { listLocalReadings, loadLocalReading, saveLocalReading, updateLocalInputs } from "./localStore";
import { loadEntitlementCert, storeEntitlementCert, verifyEntitlementCert } from "./entitlementCert";
import { REFMARK_KEY, readPngText } from "./refmark";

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

export async function saveReading(inputs: PalmScanInputs, pairId?: string | null): Promise<ServerReading> {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `palm-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  const createdAt = Date.now();
  await saveLocalReading({ id, createdAt, inputs });
  setLastReading(id);
  const hands = getHands();
  hands[inputs.handSide] = id;
  setHands(hands);
  if (pairId && pairId !== id) setPairLink(id, pairId);
  const pair = pairId && pairId !== id ? { pairId, pairClaim: getClaim(pairId) } : null;
  try {
    const res = await jsonFetch<{ ok: boolean; id: string; unlocked: boolean; basic?: boolean; claimToken?: string; pairId?: string }>(
      "/api/readings",
      {
        method: "POST",
        body: JSON.stringify({
          id,
          createdAt,
          handSide: inputs.handSide,
          ...(pair ? { pairId: pair.pairId, ...(pair.pairClaim ? { pairClaimToken: pair.pairClaim } : {}) } : {}),
        }),
      },
    );
    if (res.claimToken) setClaim(res.id, res.claimToken);
    if (res.pairId) setPairLink(id, res.pairId);
  } catch {
    /* Local scan is kept; entitlement registration can be
       retried by checkout. Report generation stays locked
       until a valid certificate is verified. */
  }
  return {
    id,
    createdAt,
    unlocked: false,
    basic: false,
    preview: previewFromInputs(inputs),
    localInputs: inputs,
    localOnly: true,
    ...(pairId ? { pairId } : {}),
  };
}

/** The other palm of this one reading — only an explicit
 *  pair link written when the second hand was scanned to
 *  complete this reading. Never inferred from other scans
 *  on the device. */
export function pairFor(id: string): { pairId: string; pairClaim: string | null } | null {
  const other = getPairId(id);
  return other && other !== id ? { pairId: other, pairClaim: getClaim(other) } : null;
}

async function fetchEntitlementCert(id: string): Promise<"basic" | "full" | null> {
  const claim = getClaim(id);
  const pair = pairFor(id);
  const params = new URLSearchParams();
  if (claim) params.set("claim", claim);
  if (pair) {
    params.set("pair", pair.pairId);
    if (pair.pairClaim) params.set("pairClaim", pair.pairClaim);
  }
  const q = params.toString() ? `?${params.toString()}` : "";
  try {
    const res = await jsonFetch<{ cert?: string; pairId?: string }>(`/api/readings/${encodeURIComponent(id)}/entitlement${q}`);
    if (res.cert) {
      const tier = await verifyEntitlementCert(res.cert, id);
      if (tier) {
        storeEntitlementCert(id, res.cert, res.pairId);
        return tier;
      }
    }
  } catch {
    /* Fall through to a stored certificate, verified locally. */
  }
  return verifyEntitlementCert(loadEntitlementCert(id), id);
}

export async function fetchReading(id: string): Promise<ServerReading> {
  const local = await loadLocalReading(id);
  const claim = getClaim(id);
  const pair = pairFor(id);
  const params = new URLSearchParams();
  if (claim) params.set("claim", claim);
  if (pair) {
    params.set("pair", pair.pairId);
    if (pair.pairClaim) params.set("pairClaim", pair.pairClaim);
  }
  const q = params.toString() ? `?${params.toString()}` : "";
  let server: ServerReading | null = null;
  try {
    server = await jsonFetch<ServerReading>(`/api/readings/${encodeURIComponent(id)}${q}`);
  } catch (e) {
    if (!local) throw e;
  }
  let inputs = local?.inputs ?? null;
  if (!inputs && server?.data) {
    inputs = inputsFromLegacyAnalysis(server.data as PalmAnalysis);
    await saveLocalReading({ id, createdAt: server.createdAt || Date.now(), inputs }).catch(() => {});
  }
  const certTier = await fetchEntitlementCert(id);
  const pairId = server?.pairId || pair?.pairId;
  if (inputs) {
    const base: ServerReading = {
      id,
      createdAt: local?.createdAt || server?.createdAt || Date.now(),
      unlocked: certTier === "full",
      basic: certTier === "basic" || certTier === "full",
      giftDiscount: server?.giftDiscount === true,
      preview: previewFromInputs(inputs),
      localInputs: inputs,
      localOnly: true,
      ...(pairId ? { pairId } : {}),
    };
    if (certTier === "full") base.data = generateFullReport(inputs);
    else if (certTier === "basic") base.basicData = generateBasicReport(inputs);
    return base;
  }
  if (!server) throw new Error("reading not found");
  /* Legacy server-only reading: without a valid certificate,
     expose preview only even if a legacy payload arrived. */
  return {
    ...server,
    unlocked: certTier === "full",
    basic: certTier === "basic" || certTier === "full",
    data: undefined,
    basicData: undefined,
  };
}

export interface MyReadingSummary {
  id: string;
  createdAt: number;
  unlocked: boolean;
  basic: boolean;
  preview: ServerReading["preview"];
}

export async function fetchMyReadings(): Promise<MyReadingSummary[]> {
  const locals = await listLocalReadings();
  const byId = new Map<string, MyReadingSummary>();
  for (const rec of locals) {
    const tier = await verifyEntitlementCert(loadEntitlementCert(rec.id), rec.id);
    byId.set(rec.id, {
      id: rec.id,
      createdAt: rec.createdAt,
      unlocked: tier === "full",
      basic: tier === "basic" || tier === "full",
      preview: previewFromInputs(rec.inputs),
    });
  }
  try {
    const res = await jsonFetch<{ readings: Array<MyReadingSummary & { localOnly?: boolean; handSide?: string | null }> }>("/api/readings");
    for (const r of res.readings || []) {
      const local = byId.get(r.id);
      if (local) {
        byId.set(r.id, {
          ...local,
          unlocked: local.unlocked || r.unlocked === true,
          basic: local.basic || r.basic === true,
        });
      } else if (!r.localOnly && r.preview?.element) {
        byId.set(r.id, r);
      }
    }
  } catch {
    /* Local readings still list, locked unless a stored
       certificate verifies. */
  }
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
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

/** Explicit share only: upload this device's scan-fact
 *  snapshot so the public video page can play. Nothing is
 *  uploaded by saving or opening a reading. Full-video links
 *  additionally require the server to confirm full entitlement
 *  and mint the token. */
export async function uploadShareSnapshot(readingId: string, full: boolean): Promise<string | null> {
  const local = await loadLocalReading(readingId);
  const claim = getClaim(readingId);
  const pair = pairFor(readingId);
  try {
    const res = await jsonFetch<{ url?: string }>(`/api/readings/${encodeURIComponent(readingId)}/video-share`, {
      method: "POST",
      body: JSON.stringify({
        full,
        ...(claim ? { claimToken: claim } : {}),
        ...(pair ? { pairId: pair.pairId, ...(pair.pairClaim ? { pairClaimToken: pair.pairClaim } : {}) } : {}),
        ...(local ? { preview: previewFromInputs(local.inputs), ...(full ? { inputs: local.inputs } : {}) } : {}),
      }),
    });
    return typeof res.url === "string" && res.url ? res.url : null;
  } catch {
    return null;
  }
}

export async function fetchFullVideoShareUrl(readingId: string): Promise<string | null> {
  return uploadShareSnapshot(readingId, true);
}

export interface ShareGateStatus {
  exists: boolean;
  shared: boolean;
  verified: boolean;
  satisfied: boolean;
  entitled: boolean;
  shareId: string | null;
  sharePath?: string;
  verificationMethod?: string | null;
  verificationSource?: string | null;
}

function shareGateAuthBody(readingId: string): Record<string, unknown> {
  const claim = getClaim(readingId);
  const pair = pairFor(readingId);
  return {
    readingId,
    ...(claim ? { claimToken: claim } : {}),
    ...(pair ? { pairId: pair.pairId, ...(pair.pairClaim ? { pairClaimToken: pair.pairClaim } : {}) } : {}),
  };
}

export async function startShareGate(readingId: string): Promise<ShareGateStatus | null> {
  const local = await loadLocalReading(readingId).catch(() => null);
  const preview = local ? previewFromInputs(local.inputs) : null;
  try {
    return await jsonFetch<ShareGateStatus>("/api/share-gate/start", {
      method: "POST",
      body: JSON.stringify({
        ...shareGateAuthBody(readingId),
        preview: preview
          ? {
              title: `I have ${/^[aeiou]/i.test(preview.element) ? "an" : "a"} ${preview.element} hand`,
              summary: preview.summary,
              bullets: preview.topFindings.map((f) => f.title),
              imagePath: "/logo.webp",
              ctaLabel: "Scan your palm free",
            }
          : undefined,
      }),
    });
  } catch {
    return null;
  }
}

export async function completeShareGate(
  readingId: string,
  shareId: string,
  target: string,
  method: "share_sheet" | "intent_opened",
): Promise<ShareGateStatus | null> {
  try {
    return await jsonFetch<ShareGateStatus>("/api/share-gate/complete", {
      method: "POST",
      body: JSON.stringify({ ...shareGateAuthBody(readingId), shareId, target, method }),
    });
  } catch {
    return null;
  }
}

export async function fetchShareGateStatus(readingId: string): Promise<ShareGateStatus | null> {
  try {
    return await jsonFetch<ShareGateStatus>("/api/share-gate/status", {
      method: "POST",
      body: JSON.stringify(shareGateAuthBody(readingId)),
    });
  } catch {
    return null;
  }
}

export interface AffiliateMedia {
  ok: boolean;
  app: string;
  code: string;
  slug: string | null;
  priceCents: number;
  link: string;
  referralImage: { endpoint: string; pngTextKey: string; stores: string };
  imageSpec: { width: number; height: number; format: string; referralInImage: string[]; filename: string };
  templates: Array<{ id: string; name: string; headline: string; copy: string; shareText: string }>;
}

export async function fetchAffiliateMedia(): Promise<AffiliateMedia | null> {
  try {
    return await jsonFetch<AffiliateMedia>("/api/affiliates/media");
  } catch {
    return null;
  }
}

export async function verifyCheckout(sessionId: string, readingId?: string): Promise<{ unlocked: boolean; basic: boolean }> {
  try {
    const params = new URLSearchParams({ session_id: sessionId });
    if (readingId) {
      params.set("reading", readingId);
      const pair = pairFor(readingId);
      if (pair) params.set("pair", pair.pairId);
    }
    const res = await jsonFetch<{ unlocked: boolean; basic?: boolean; cert?: string; readingId?: string }>(`/api/checkout/verify?${params.toString()}`);
    if (res.cert && res.readingId) {
      const tier = await verifyEntitlementCert(res.cert, res.readingId);
      if (tier) storeEntitlementCert(res.readingId, res.cert);
      return { unlocked: tier === "full", basic: tier === "basic" || tier === "full" };
    }
    return { unlocked: false, basic: false };
  } catch {
    return { unlocked: false, basic: false }; /* Fail closed. */
  }
}

// ---------------------------------------------------------------------------
// Affiliates + gifts (restructure, 2026-11-05)
// ---------------------------------------------------------------------------

function stampRefmark(code: string): void {
  try {
    void fetch("/api/refmark", {
      cache: "reload",
      credentials: "same-origin",
      headers: { "x-refmark-code": code },
    }).then((r) => r.arrayBuffer()).catch(() => undefined);
  } catch { /* image layer is best-effort */ }
}

async function recoverRefmark(): Promise<string | null> {
  try {
    const res = await fetch("/api/refmark", { cache: "force-cache", credentials: "same-origin" });
    if (!res.ok) return null;
    const code = readPngText(new Uint8Array(await res.arrayBuffer()), REFMARK_KEY);
    return code && /^[a-z0-9-]{3,32}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

/** Capture a ?ref= referral: the server validates it, records the
 *  click, sets the 30-day palm_ref cookie, and returns the
 *  canonical code. The code is also kept in localStorage and in
 *  the refmark image cache (PNG tEXt) as fallback layers. */
export async function captureRef(ref: string): Promise<void> {
  const clean = ref.trim().toLowerCase();
  if (!clean) return;
  storeRef(clean);
  try {
    const res = await jsonFetch<{ ok?: boolean; code?: string; priceCents?: number }>("/api/affiliates/click", {
      method: "POST",
      body: JSON.stringify({ code: clean, ref: clean }),
    });
    const code = typeof res.code === "string" && res.code ? res.code : clean;
    storeRef(code);
    stampRefmark(code);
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
      if (stored) {
        await captureRef(stored);
      } else {
        const recovered = await recoverRefmark();
        if (recovered) {
          storeRef(recovered);
          await captureRef(recovered);
        }
      }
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
    const raw = await jsonFetch<{
      affiliate: ({ code: string; slug: string | null; price_cents?: number; priceCents?: number } & Record<string, unknown>) | null;
      dashboard: AffiliateMe["dashboard"];
    }>("/api/affiliates/me");
    if (!raw.affiliate) return { affiliate: null, dashboard: null };
    return {
      affiliate: {
        code: raw.affiliate.code,
        slug: raw.affiliate.slug,
        price_cents: raw.affiliate.price_cents ?? raw.affiliate.priceCents ?? 599,
      },
      dashboard: raw.dashboard ?? (raw.affiliate as unknown as AffiliateMe["dashboard"]),
    };
  } catch {
    return null;
  }
}

export async function joinAffiliate(slug: string, priceCents = 599): Promise<{ ok?: boolean; error?: string }> {
  try {
    await jsonFetch("/api/affiliates/join", { method: "POST", body: JSON.stringify({ slug, priceCents, termsAgreed: true }) });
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

/** Merge finger close-up facts into this device's scan inputs.
 *  Legacy server readings without a local copy fall back to the
 *  server PATCH merge. No report text is generated here. */
export async function patchCloseups(
  readingId: string,
  payload: { fingersFront?: RidgePattern[]; fingersBack?: boolean; backCloseupAgrees?: boolean },
): Promise<{ ok: boolean }> {
  const updated = await updateLocalInputs(readingId, (inputs) => {
    inputs.photos = {
      front: true,
      back: !!inputs.photos?.back,
      fingersFront: payload.fingersFront !== undefined ? true : !!inputs.photos?.fingersFront,
      fingersBack: payload.fingersBack ? true : !!inputs.photos?.fingersBack,
      ...(inputs.photos?.palmClose ? { palmClose: true } : {}),
    };
    if (payload.fingersFront) {
      let replaced = 0;
      for (const entry of payload.fingersFront) {
        if (!entry.resolvable || !entry.pattern) continue;
        const idx = inputs.ridgePatterns.findIndex((r) => r.finger === entry.finger);
        const next = { ...entry, source: "close-up" as const };
        if (idx >= 0) inputs.ridgePatterns[idx] = next;
        else inputs.ridgePatterns.push(next);
        replaced++;
      }
      if (replaced > 0) {
        for (const r of inputs.ridgePatterns) if (!r.source) r.source = "whole-hand";
        inputs.ridgeSource = inputs.ridgePatterns.every((r) => r.source === "close-up") ? "close-up" : "mixed";
        const resolved = inputs.ridgePatterns.filter((r) => r.resolvable);
        const seed = inputs.findingSeeds.find((f) => f.key === "ridges");
        if (seed) seed.confidence = resolved.length ? Math.round(resolved.reduce((sum, r) => sum + (r.confidence || 0), 0) / resolved.length) : null;
      }
    }
    if (payload.backCloseupAgrees) inputs.backCloseupAgrees = true;
    return inputs;
  }).catch(() => false);
  if (updated) return { ok: true };
  const claim = getClaim(readingId);
  const legacy = { ...payload, ...(payload.backCloseupAgrees ? { backCloseupNote: "Back close-up agrees with the front reading." } : {}) };
  return jsonFetch<{ ok: boolean }>(`/api/readings/${encodeURIComponent(readingId)}`, {
    method: "PATCH",
    body: JSON.stringify(claim ? { ...legacy, claimToken: claim } : legacy),
  });
}

/** Save self-reported photo-gap answers into this device's
 *  scan inputs. Legacy server readings fall back to PATCH. */
export async function patchDetails(
  readingId: string,
  answers: PhotoGapAnswers,
): Promise<{ ok: boolean }> {
  const updated = await updateLocalInputs(readingId, (inputs) => {
    if (answers.dominantHand) inputs.dominantHand = answers.dominantHand;
    if (answers.thumbFlexibility) inputs.thumbFlexibility = answers.thumbFlexibility;
    if (answers.palmFirmness) inputs.palmFirmness = answers.palmFirmness;
    return inputs;
  }).catch(() => false);
  if (updated) return { ok: true };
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
