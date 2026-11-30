import { NextRequest, NextResponse } from "next/server";
import { createSession, sessionCookie, verifyPassword } from "@/lib/auth";
import { dbConfigured, ensureSchema, query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!dbConfigured()) {
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }
  const body = (await req.json().catch(() => null)) as {
    email?: string;
    password?: string;
  } | null;
  const email = (body?.email ?? "").trim().toLowerCase();
  const password = body?.password ?? "";
  await ensureSchema();
  const rows = await query<{ id: string; password_hash: string | null }>(
    `SELECT id, password_hash FROM palm_users WHERE email = $1`,
    [email],
  );
  const row = rows[0];
  // One message for unknown email and wrong password alike.
  if (!row || !row.password_hash || !(await verifyPassword(password, row.password_hash))) {
    return NextResponse.json({ error: "Email or password didn't match." }, { status: 401 });
  }
  const user = { id: row.id, email };
  const { token, maxAge } = await createSession(user.id);
  return NextResponse.json(
    { user },
    { headers: { "Set-Cookie": sessionCookie(token, maxAge) } },
  );
}
