import { NextRequest, NextResponse } from "next/server";
import { dbConfigured, ensureSchema, query } from "@/lib/db";
import { getStripe } from "@/lib/stripe";
import { settleCheckoutSession } from "@/lib/settle";
import { signEntitlementCert } from "@/lib/entitlementCertServer";

export const dynamic = "force-dynamic";

/** After Stripe redirects back: confirm payment server-side and
 *  settle through lib/settle.ts (the same code the webhook runs).
 *  Stripe does not sign our certificate — this server does,
 *  after payment proof. On checkout return the client calls
 *  this automatically with session_id plus its reading/pair
 *  binding; the live Stripe session is retrieved, checked paid
 *  with matching metadata binding, settled immediately (even
 *  before the webhook), and a signed certificate is returned
 *  for the client to store and verify locally. A recorded
 *  purchase is the backstop proof. ANY error or mismatch
 *  resolves locked — never "true" by default. */
export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get("session_id") ?? "";
  const boundReadingId = req.nextUrl.searchParams.get("reading") ?? "";
  const boundPairId = req.nextUrl.searchParams.get("pair") ?? "";
  if (!sessionId) return NextResponse.json({ unlocked: false, basic: false });
  try {
    if (dbConfigured()) {
      await ensureSchema();
      const purchases = await query<{ reading_id: string }>(
        `SELECT reading_id FROM palm_purchases WHERE stripe_session_id = $1`,
        [sessionId],
      );
      if (purchases[0] && (!boundReadingId || purchases[0].reading_id === boundReadingId || purchases[0].reading_id === boundPairId)) {
        const rows = await query<{ unlocked: boolean; basic: boolean }>(
          `SELECT unlocked, basic FROM palm_readings WHERE reading_id = $1`,
          [purchases[0].reading_id],
        );
        const unlocked = rows[0]?.unlocked === true;
        const basic = rows[0]?.basic === true;
        const cert = unlocked || basic
          ? await signEntitlementCert({ readingId: purchases[0].reading_id, tier: unlocked ? "full" : "basic", sessionId })
          : null;
        return NextResponse.json({
          unlocked,
          basic,
          readingId: purchases[0].reading_id,
          ...(cert ? { cert } : {}),
        });
      }
    }
    const stripe = getStripe();
    if (!stripe) return NextResponse.json({ unlocked: false, basic: false });
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (!dbConfigured()) return NextResponse.json({ unlocked: false, basic: false });
    const metaReadingId = session.metadata?.readingId ?? "";
    const metaPairId = session.metadata?.pairId ?? "";
    if (session.payment_status !== "paid") return NextResponse.json({ unlocked: false, basic: false });
    if (boundReadingId && metaReadingId !== boundReadingId && metaPairId !== boundReadingId) {
      return NextResponse.json({ unlocked: false, basic: false });
    }
    if (boundPairId && metaPairId && metaPairId !== boundPairId && metaReadingId !== boundPairId) {
      return NextResponse.json({ unlocked: false, basic: false });
    }
    const outcome = await settleCheckoutSession({
      id: session.id,
      payment_status: session.payment_status,
      amount_total: session.amount_total,
      metadata: session.metadata,
    });
    const readingId = session.metadata?.readingId ?? "";
    const cert = readingId && (outcome.unlocked || outcome.basic)
      ? await signEntitlementCert({
          readingId,
          pairId: session.metadata?.pairId || "",
          tier: outcome.unlocked ? "full" : "basic",
          sessionId: session.id,
        })
      : null;
    return NextResponse.json({
      unlocked: outcome.unlocked,
      basic: outcome.basic,
      ...(readingId ? { readingId } : {}),
      ...(cert ? { cert } : {}),
    });
  } catch {
    return NextResponse.json({ unlocked: false, basic: false });
  }
}
