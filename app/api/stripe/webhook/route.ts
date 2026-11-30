import { NextRequest, NextResponse } from "next/server";
import { dbConfigured } from "@/lib/db";
import { getStripe } from "@/lib/stripe";
import { settleCheckoutSession } from "@/lib/settle";

export const dynamic = "force-dynamic";

/** Backstop settlement: settle on checkout.session.completed even
 *  if the buyer never returns to the site. The signature is
 *  verified BEFORE anything is acted on; a bad signature is a 400
 *  and no row is touched. Settlement itself lives in lib/settle.ts
 *  and is shared with the verify route — idempotent, amount-checked,
 *  tier-aware (basic settles only at exactly $3). */
export async function POST(req: NextRequest) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret || !dbConfigured()) {
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }
  const sig = req.headers.get("stripe-signature");
  if (!sig) return NextResponse.json({ error: "no signature" }, { status: 400 });
  const raw = await req.text();
  let event;
  try {
    event = stripe.webhooks.constructEvent(raw, sig, secret);
  } catch {
    return NextResponse.json({ error: "bad signature" }, { status: 400 });
  }
  if (event.type === "checkout.session.completed") {
    const session = event.data.object as {
      id: string;
      payment_status?: string;
      amount_total?: number | null;
      metadata?: Record<string, string | undefined>;
    };
    if (session.metadata?.readingId && session.payment_status === "paid") {
      await settleCheckoutSession({
        id: session.id,
        payment_status: session.payment_status,
        amount_total: session.amount_total,
        metadata: session.metadata,
      }).catch(() => {});
    }
  }
  return NextResponse.json({ received: true });
}
