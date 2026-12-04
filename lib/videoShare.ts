import { createHmac, timingSafeEqual } from "crypto";

/** Full-video share links (Adam, 2026-12-03): a full
 *  reading's video is shared as the full video, not the
 *  preview. The share URL carries an HMAC token minted
 *  only for the reading's owner (signed-in session or
 *  guest claim token) after the server confirms the full
 *  unlock, so the reading id alone never exposes the
 *  full video. */
export function videoShareToken(readingId: string): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) return "";
  return createHmac("sha256", secret)
    .update(`palm-full-video-share:v1:${readingId}`)
    .digest("base64url");
}

export function verifyVideoShareToken(readingId: string, token: string): boolean {
  const expected = videoShareToken(readingId);
  if (!expected || !token) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
