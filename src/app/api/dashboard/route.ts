import { NextResponse } from "next/server";
import { requireFounderSession } from "@/lib/auth";
import { isSupabaseConfigured, loadVaultSnapshot } from "@/lib/db";
import { filterCommunicationLogsForSession } from "@/lib/commsOutbox";
import { DEFAULT_GOOGLE_REVIEW_URL } from "@/lib/messaging";
import { getRolePermissions } from "@/lib/rbac";

export async function GET() {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  const { session } = auth;
  const permissions = getRolePermissions(session.role);
  const snapshot = await loadVaultSnapshot();

  // Strictly scope payload based on authenticated role
  const scopedSnapshot = { ...snapshot };
  scopedSnapshot.communication_logs = filterCommunicationLogsForSession(
    snapshot.communication_logs || [],
    session
  );

  if (session.role !== "super_admin") {
    scopedSnapshot.leave_requests = (snapshot.leave_requests || []).filter(
      (lv) =>
        lv.member_email.toLowerCase() === session.email.toLowerCase() ||
        lv.member_name.toLowerCase() === session.name.toLowerCase()
    );
  } else {
    scopedSnapshot.leave_requests = snapshot.leave_requests || [];
  }

  // Explicit Dispatch Gate for Team Member Agreements:
  // Non-super-admin roles ONLY see agreements explicitly dispatched ("sent" or "acknowledged") to THEM.
  if (session.role !== "super_admin") {
    scopedSnapshot.team_agreements = (snapshot.team_agreements || []).filter(
      (a) =>
        a.status !== "draft" &&
        (a.member_email.toLowerCase() === session.email.toLowerCase() ||
          a.member_name.toLowerCase() === session.name.toLowerCase())
    );
  }

  if (!permissions.canViewCashbookAndAgencyFund) {
    scopedSnapshot.cashbook_entries = [];
    scopedSnapshot.bike_petrol_logs = [];
    scopedSnapshot.audit_logs = [];
  }

  if (session.role === "media") {
    scopedSnapshot.team_tasks = snapshot.team_tasks.filter(
      (t) => t.assignee.toLowerCase() === session.name.toLowerCase()
    );
    scopedSnapshot.payout_records = snapshot.payout_records.filter(
      (p) => p.member_name.toLowerCase() === session.name.toLowerCase()
    );
    scopedSnapshot.properties = [];
    scopedSnapshot.tapserve_ledger = [];
    scopedSnapshot.qr_scans = [];
    scopedSnapshot.webcraft_clients = [];
    scopedSnapshot.brandboost_clients = [];
    scopedSnapshot.invoices = [];
    scopedSnapshot.agreements = [];
    scopedSnapshot.inbox_messages = [];
    scopedSnapshot.custom_upi_links = [];
    scopedSnapshot.quick_links = [];
    scopedSnapshot.push_subscriptions = [];
    scopedSnapshot.review_requests = [];
  } else if (session.role === "manager") {
    scopedSnapshot.payout_records = snapshot.payout_records.filter(
      (p) => p.member_name.toLowerCase() === session.name.toLowerCase()
    );
    scopedSnapshot.tapserve_ledger = [];
    scopedSnapshot.custom_upi_links = snapshot.custom_upi_links.filter(
      (l) => l.status === "pending" || l.created_by === session.name
    );
  } else if (session.role === "account_manager") {
    scopedSnapshot.team_tasks = snapshot.team_tasks.filter(
      (t) => t.assignee.toLowerCase() === session.name.toLowerCase()
    );
    scopedSnapshot.agreements = [];
    scopedSnapshot.inbox_messages = [];
    scopedSnapshot.quick_links = [];
    scopedSnapshot.push_subscriptions = [];
    scopedSnapshot.review_requests = [];
    scopedSnapshot.tapserve_ledger = snapshot.tapserve_ledger;
  }

  return NextResponse.json({
    ...scopedSnapshot,
    session: {
      email: session.email,
      name: session.name,
      role: session.role,
      designation: session.designation,
    },
    permissions,
    integrations: {
      supabase: isSupabaseConfigured(),
      gemini: Boolean(process.env.GEMINI_API_KEY?.trim()),
      vapid: Boolean(
        process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() &&
          process.env.VAPID_PRIVATE_KEY?.trim()
      ),
      resend: Boolean(process.env.RESEND_API_KEY?.trim()),
      webhook: Boolean(process.env.INBOX_WEBHOOK_SECRET?.trim()),
      googleReview: Boolean(
        process.env.GOOGLE_REVIEW_URL?.trim() ||
          process.env.NEXT_PUBLIC_GOOGLE_REVIEW_URL?.trim() ||
          DEFAULT_GOOGLE_REVIEW_URL
      ),
    },
  });
}
