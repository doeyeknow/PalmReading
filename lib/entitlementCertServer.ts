/* Entitlement certificate signing (Adam, 2026-12-04).
 * Stripe never signs our certificate — this server does,
 * after payment proof. Written against WebCrypto only, so
 * the same code runs in a Cloudflare Worker or Node. The
 * private key lives only in the server env
 * ENTITLEMENT_SIGNING_KEY (PKCS8 PEM or base64url DER);
 * the matching public key is embedded in the client via
 * NEXT_PUBLIC_ENTITLEMENT_PUBLIC_KEY. */

export interface EntitlementCertPayload {
  app: "palm";
  readingId: string;
  pairId: string;
  tier: "basic" | "full";
  iat: number;
  sessionHash: string;
  kid: string;
}

function b64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function entitlementKid(): string {
  return process.env.ENTITLEMENT_KEY_ID || "palm-2026-12";
}

async function signingKey(): Promise<CryptoKey | null> {
  const raw = process.env.ENTITLEMENT_SIGNING_KEY || "";
  if (!raw) return null;
  try {
    const der = raw.includes("BEGIN")
      ? b64urlToBytes(raw.replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s+/g, ""))
      : b64urlToBytes(raw);
    return await crypto.subtle.importKey("pkcs8", der, { name: "Ed25519" }, false, ["sign"]);
  } catch {
    return null;
  }
}

async function sessionHash(sessionId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sessionId));
  return b64url(new Uint8Array(digest));
}

/** Sign one entitlement certificate. Returns null when the
 *  server signing key is not configured — callers must fail
 *  closed and leave the report locked. */
export async function signEntitlementCert(input: {
  readingId: string;
  pairId?: string;
  tier: "basic" | "full";
  sessionId: string;
}): Promise<string | null> {
  const key = await signingKey();
  if (!key) return null;
  const payload: EntitlementCertPayload = {
    app: "palm",
    readingId: input.readingId,
    pairId: input.pairId || "",
    tier: input.tier,
    iat: Math.floor(Date.now() / 1000),
    sessionHash: await sessionHash(input.sessionId),
    kid: entitlementKid(),
  };
  const segment = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign({ name: "Ed25519" }, key, new TextEncoder().encode(segment));
  return `${segment}.${b64url(new Uint8Array(signature))}`;
}
