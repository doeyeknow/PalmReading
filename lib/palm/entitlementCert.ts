/* Client-side entitlement certificates (Adam, 2026-12-04):
 * after the server verifies payment/entitlement it signs an
 * Ed25519 certificate binding this app, reading/pair and tier.
 * The client stores the certificate on-device and verifies
 * the signature and binding locally before generating any
 * basic/full report or full video. Missing, invalid or
 * wrong-binding certificates fail closed. */

export interface EntitlementCertPayload {
  app: string;
  readingId: string;
  pairId: string;
  tier: "basic" | "full";
  iat: number;
  sessionHash: string;
  kid: string;
}

const PUBLIC_KEY_B64URL = process.env.NEXT_PUBLIC_ENTITLEMENT_PUBLIC_KEY || "";
const KID = process.env.NEXT_PUBLIC_ENTITLEMENT_KEY_ID || "palm-2026-12";

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function certKey(readingId: string): string {
  return `palm-cert-${readingId}`;
}

export function storeEntitlementCert(readingId: string, cert: string, pairId?: string): void {
  try {
    if (!readingId || !cert) return;
    localStorage.setItem(certKey(readingId), cert);
    if (pairId && pairId !== readingId) localStorage.setItem(certKey(pairId), cert);
  } catch { /* storage trouble fails closed on next verify */ }
}

export function loadEntitlementCert(readingId: string): string | null {
  try {
    return localStorage.getItem(certKey(readingId));
  } catch {
    return null;
  }
}

export async function verifyEntitlementCert(
  cert: string | null | undefined,
  readingId: string,
): Promise<"basic" | "full" | null> {
  try {
    if (!cert || !PUBLIC_KEY_B64URL || !readingId) return null;
    const parts = cert.split(".");
    if (parts.length !== 2) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0]))) as EntitlementCertPayload;
    if (payload.app !== "palm") return null;
    if (payload.kid !== KID) return null;
    if (payload.tier !== "basic" && payload.tier !== "full") return null;
    if (payload.readingId !== readingId && payload.pairId !== readingId) return null;
    if (!payload.sessionHash || typeof payload.iat !== "number") return null;
    const key = await crypto.subtle.importKey(
      "raw",
      b64urlToBytes(PUBLIC_KEY_B64URL),
      { name: "Ed25519" },
      false,
      ["verify"],
    );
    const ok = await crypto.subtle.verify(
      { name: "Ed25519" },
      key,
      b64urlToBytes(parts[1]),
      new TextEncoder().encode(parts[0]),
    );
    return ok ? payload.tier : null;
  } catch {
    return null;
  }
}
