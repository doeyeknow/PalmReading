// Accounts: email + password (bcrypt), server-side sessions via an
// httpOnly cookie holding a random token (only its hash is stored).
// No Google OAuth.

import bcrypt from "bcryptjs";
import { createHash, createHmac, randomBytes } from "crypto";
import type { NextRequest } from "next/server";
import { ensureSchema, query } from "./db";

export const SESSION_COOKIE = "palm_session";
const SESSION_DAYS = 30;

export interface AccountUser {
  id: string;
  email: string;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

// Session tokens are stored only as a hash. When SESSION_SECRET is
// set the token is HMAC-SHA256'd with it; when unset it falls back
// to plain SHA-256. (Note: rotating SESSION_SECRET invalidates all
// existing sessions, by design.)
function tokenHash(token: string): string {
  const secret = process.env.SESSION_SECRET;
  if (secret) return createHmac("sha256", secret).update(token).digest("hex");
  return createHash("sha256").update(token).digest("hex");
}

export async function createSession(userId: string): Promise<{ token: string; maxAge: number }> {
  await ensureSchema();
  const token = randomBytes(32).toString("hex");
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  await query(
    `INSERT INTO palm_sessions (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + ($3 || ' seconds')::interval)`,
    [tokenHash(token), userId, String(maxAge)],
  );
  return { token, maxAge };
}

export async function destroySession(token: string): Promise<void> {
  await ensureSchema();
  await query(`DELETE FROM palm_sessions WHERE token_hash = $1`, [tokenHash(token)]);
}

export function sessionCookie(token: string, maxAge: number): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    `Max-Age=${maxAge}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

export function clearedSessionCookie(): string {
  const parts = [`${SESSION_COOKIE}=`, "Path=/", "Max-Age=0", "HttpOnly", "SameSite=Lax"];
  if (process.env.NODE_ENV === "production") parts.push("Secure");
  return parts.join("; ");
}

export async function getSessionUser(req: NextRequest): Promise<AccountUser | null> {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  await ensureSchema();
  const rows = await query<{ id: string; email: string }>(
    `SELECT u.id, u.email FROM palm_sessions s
     JOIN palm_users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash(token)],
  );
  return rows[0] ?? null;
}
