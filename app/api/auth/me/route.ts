import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { dbConfigured } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ configured: false, user: null });
  // A session error must never throw here: the user is simply null.
  const user = await getSessionUser(req).catch(() => null);
  return NextResponse.json({ configured: true, user });
}
