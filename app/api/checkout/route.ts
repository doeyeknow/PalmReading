import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { dbConfigured, ensureSchema, hashClaimToken } from "@/lib/db";
import { getBasicPriceCents } from "@/lib/pricing";
import { getStripe } from "@/lib/stripe";
import { resolveFullPrice, resolveReadingRow } from "@/lib/checkoutResolve";

export const dynamic = "force-dynamic";

/** Start a Stripe Checkout for one reading. kind "full" (default)
 *  or "basic" ($3, flat — never affiliate-priced, never
 *  gift-discounted). The price ALWAYS comes from the server; the
 *  amount is recorded in the session metadata and re-checked at
 *  settlement. */
export async function POST(req: NextRequest) {
  if (!dbConfigured()) return NextResponse.json({ error: "not configured" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as {
    readingId?: string;
    claimToken?: string;
    kind?: string;
    ref?: string;
  } | null;
  const readingId = body?.readingId ?? "";
  const claimToken = body?.claimToken ?? "";
  const kind = body?.kind === "basic" ? "basic" : "full";
  if (!readingId) return NextResponse.json({ error: "reading not found" }, { status: 404 });
  await ensureSchema();
  const { row, userId } = await resolveReadingRow(req, readingId, claimToken);
  if (!row) return NextResponse.json({ error: "reading not found" }, { status: 404 });

  if (kind === "basic") {
    if (row.unlocked === true) return NextResponse.json({ ok: true, alreadyUnlocked: true });
    if (row.basic === true) return NextResponse.json({ ok: true, alreadyBasic: true });
  } else if (row.unlocked === true) {
    return NextResponse.json({ ok: true, alreadyUnlocked: true });
  }

  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json({ error: "stripe not configured" }, { status: 503 });
  }

  const resolved =
    kind === "basic"
      ? { priceCents: getBasicPriceCents(), affiliateCode: null as string | null }
      : await resolveFullPrice(req, row, body?.ref ?? null);
  const priceCents = resolved.priceCents;

  const base = process.env.NEXT_PUBLIC_BASE_URL;
  const origin = (base ? base.replace(/\/$/, "") : "") || req.nextUrl.origin;
  const readingPath = `/reading/${encodeURIComponent(readingId)}`;
  let session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: "payment",
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: priceCents,
            product_data:
              kind === "basic"
                ? {
                    name: "Palm Reading — Basic reading",
                    description: "Your 5 most confident findings in full, plus your hand chart.",
                  }
                : {
                    name: "Palm Reading — Full detailed reading",
                    description: "Unlocks the complete palm reading report for one reading.",
                  },
          },
          quantity: 1,
        },
      ],
      metadata: {
        readingId,
        kind,
        priceCents: String(priceCents),
        affiliateCode: resolved.affiliateCode ?? "",
        userId: userId ?? "",
        claimTokenHash: claimToken ? hashClaimToken(claimToken) : "",
      },
      success_url: `${origin}${readingPath}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}${readingPath}`,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "unknown error";
    return NextResponse.json({ error: `Stripe: ${msg}` }, { status: 502 });
  }
  if (!session.url) {
    return NextResponse.json({ error: "Stripe: no checkout URL" }, { status: 502 });
  }
  return NextResponse.json({ url: session.url });
}
