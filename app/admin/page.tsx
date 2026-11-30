import AdminPalm from "../../components/AdminPalm";

/** eyeKnow-style owner dashboard for Palm Reading: affiliates,
 *  sales, and payout requests. The page shell is public; every
 *  datum comes from /api/admin/overview, which is owner-gated
 *  (401 signed-out, 403 non-owner) — the gate lives in the API. */
export default function AdminPage() {
  return <AdminPalm />;
}
