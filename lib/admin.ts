// Site-owner admin for /admin (restructure, 2026-11-05), mirroring
// eyeKnow: the dashboard shows every affiliate, their sales, and
// payout requests (which the owner marks paid/denied — payouts
// are fulfilled manually; there is no Stripe Issuing here).
// Owner emails come from PALM_ADMIN_EMAILS, falling back to the
// site owner's known accounts.
import { ensureSchema, query } from "./db";
import type { AccountUser } from "./auth";

const FALLBACK_ADMIN_EMAILS = ["taoswoodz@gmail.com", "bridgethegap801@gmail.com"];

export function adminEmails(): string[] {
  const raw = process.env.PALM_ADMIN_EMAILS;
  if (raw && raw.trim()) {
    return raw.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  }
  return FALLBACK_ADMIN_EMAILS;
}

export function isPalmAdmin(user: AccountUser | null): boolean {
  return !!user && adminEmails().includes(user.email.trim().toLowerCase());
}

export interface PalmAdminOverview {
  affiliates: Array<{
    email: string;
    code: string;
    slug: string | null;
    price_cents: number;
    clicks: number;
    sales_count: number;
    earned_cents: number;
  }>;
  sales: Array<{
    affiliate_email: string;
    charged_cents: number;
    share_cents: number;
    created_at: string;
  }>;
  payouts: Array<{
    id: string;
    affiliate_email: string;
    amount_cents: number;
    status: string;
    created_at: string;
  }>;
}

export async function getPalmAdminOverview(): Promise<PalmAdminOverview> {
  await ensureSchema();
  const affiliates = await query<PalmAdminOverview["affiliates"][number]>(
    `SELECT u.email AS email, a.code, a.slug, a.price_cents,
            (SELECT COUNT(*)::int FROM palm_affiliate_clicks c WHERE c.code = a.code) AS clicks,
            (SELECT COUNT(*)::int FROM palm_affiliate_sales s WHERE s.code = a.code) AS sales_count,
            COALESCE((SELECT SUM(share_cents)::int FROM palm_affiliate_sales s WHERE s.code = a.code), 0) AS earned_cents
       FROM palm_affiliates a JOIN palm_users u ON u.id = a.user_id
      ORDER BY a.created_at DESC`,
  );
  const sales = await query<PalmAdminOverview["sales"][number]>(
    `SELECT u.email AS affiliate_email, s.charged_cents, s.share_cents, s.created_at::text AS created_at
       FROM palm_affiliate_sales s
       JOIN palm_affiliates a ON a.code = s.code
       JOIN palm_users u ON u.id = a.user_id
      ORDER BY s.created_at DESC LIMIT 50`,
  );
  const payouts = await query<PalmAdminOverview["payouts"][number]>(
    `SELECT p.id, u.email AS affiliate_email, p.amount_cents, p.status, p.created_at::text AS created_at
       FROM palm_payout_requests p JOIN palm_users u ON u.id = p.user_id
      ORDER BY (p.status = 'pending') DESC, p.created_at DESC LIMIT 50`,
  );
  return { affiliates, sales, payouts };
}

export async function setPayoutStatus(id: string, status: string): Promise<boolean> {
  await ensureSchema();
  const rows = await query<{ id: string }>(
    `UPDATE palm_payout_requests
        SET status = $2, resolved_at = CASE WHEN $2 = 'pending' THEN NULL ELSE now() END
      WHERE id = $1 RETURNING id`,
    [id, status],
  );
  return rows.length > 0;
}
