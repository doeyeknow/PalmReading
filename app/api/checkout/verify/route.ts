import { NextRequest, NextResponse } from "next/server";
import { dbConfigured, ensureSchema, query } from "@/lib/db";
import { getStripe } from "@/lib/stripe";
import { settleCheckoutSession } from "@/lib/settle";

export const dynamic = "force-dynamic";

/** After Stripe redirects back: confirm payment server-side and
 *  settle through lib/settle.ts (the same code the webhook runs).
 *  A recorded purchase for the session settles immediately;
 *  otherwise the live Stripe session is retrieved and settled
 *  only when paid AND the amount matches the price recorded at
 *  creation. ANY error or mismatch resolves to the reading's
 *  current flags — never "true" by default. */
export async function GET(req: NextRequest) {
  const sessionId = req.nextUrl.searchParams.get("session_id") ?? "";
  if (!sessionId) return NextResponse.json({ unlocked: false, basic: false });
  try {
    if (dbConfigured()) {
      await ensureSchema();
      const purchases = await query<{ reading_id: string }>(
        `SELECT reading_id FROM palm_purchases WHERE stripe_session_id = $1`,
        [sessionId],
      );
      if (purchases[0]) {
        const rows = await query<{ unlocked: boolean; basic: boolean }>(
          `SELECT unlocked, basic FROM palm_readings WHERE reading_id = $1`,
          [purchases[0].reading_id],
        );
        return NextResponse.json({
          unlocked: rows[0]?.unlocked === true,
          basic: rows[0]?.basic === true,
        });
      }
    }
    const stripe = getStripe();
    if (!stripe) return NextResponse.json({ unlocked: false, basic: false });
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (!dbConfigured()) return NextResponse.json({ unlocked: false, basic: false });
    const outcome = await settleCheckoutSession({
      id: session.id,
      payment_status: session.payment_status,
      amount_total: session.amount_total,
      metadata: session.metadata,
    });
    return NextResponse.json({ unlocked: outcome.unlocked, basic: outcome.basic });
  } catch {
    return NextResponse.json({ unlocked: false, basic: false });
  }
}
