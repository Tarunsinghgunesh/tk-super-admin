import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeEmail, sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { createUpiLinkToken } from "@/lib/upiLinkToken";
import { createUpiLinkSchema, updateUpiLinkSchema } from "@/lib/validation";
import { CashbookEntry, CustomUpiPaymentLink } from "@/types/vault";

export async function GET() {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager", "manager"],
      "viewing payment links"
    );
    if (!auth.ok) return auth.response;

    const db = await loadVaultSnapshot();
    const links = db.custom_upi_links || [];
    return NextResponse.json({
      links:
        auth.session.role === "manager"
          ? links.filter((l) => l.status === "pending" || l.created_by === auth.session.name)
          : links,
    });
  } catch (err) {
    console.error("[UPI_LINKS_GET_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load UPI links." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "generating custom UPI payment links & QR codes"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createUpiLinkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const db = await loadVaultSnapshot();
    const vpa = (db.settings.default_upi_vpa || "tarun.8240@ptyes").trim();
    const amount = Number(d.amount.toFixed(2));
    const refNo = `TK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
    const serviceLabel = sanitizeText(d.service_label, 180);
    const clientName = sanitizeText(d.client_name, 140);

    const upiUri = `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent("TK Web Solutions")}&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`${refNo} ${serviceLabel}`)}`;

    const linkId = crypto.randomUUID();
    const token = createUpiLinkToken({
      id: linkId,
      reference_no: refNo,
      client_name: clientName,
      service_label: serviceLabel,
      vertical: d.vertical,
      amount,
      vpa,
      upi_uri: upiUri,
      prepared_by: `${auth.session.name}, ${auth.session.designation}`,
    });

    const origin = new URL(req.url).origin;
    const shareUrl = `${origin}/r/pay?token=${encodeURIComponent(token)}`;

    const row: CustomUpiPaymentLink = {
      id: linkId,
      client_name: clientName,
      client_phone: sanitizeOptionalText(d.client_phone, 40),
      client_email: d.client_email ? sanitizeEmail(d.client_email) : null,
      service_label: serviceLabel,
      vertical: d.vertical,
      amount,
      upi_uri: upiUri,
      share_url: shareUrl,
      reference_no: refNo,
      status: "pending",
      utr_ref: null,
      created_by: auth.session.name,
      created_by_role: auth.session.role,
      created_at: new Date().toISOString(),
    };

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb.from("custom_upi_links").insert(row).select().single();
        if (error || !data) {
          throw new Error(error?.message || "Failed to save custom UPI payment link.");
        }
        return data as CustomUpiPaymentLink;
      },
      (local) => {
        local.custom_upi_links = [row, ...(local.custom_upi_links || [])];
        return row;
      }
    );

    await recordAuditLog({
      actor: auth.session.name,
      action: "CUSTOM_UPI_LINK_GENERATED",
      target: `${created.client_name} (${created.reference_no})`,
      new_value: `₹${created.amount} — ${created.service_label}`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, link: created }, { status: 201 });
  } catch (err) {
    console.error("[UPI_LINKS_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to generate custom UPI link." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "verifying or settling UPI payments"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateUpiLinkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const todayIso = new Date().toISOString().slice(0, 10);

    const result = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: before } = await sb
          .from("custom_upi_links")
          .select("*")
          .eq("id", d.id)
          .single();
        if (!before) return null;

        const patch: Partial<CustomUpiPaymentLink> = {
          status: d.status,
          utr_ref: d.utr_ref !== undefined ? sanitizeOptionalText(d.utr_ref, 120) : (before as CustomUpiPaymentLink).utr_ref,
        };
        const { data: after, error } = await sb
          .from("custom_upi_links")
          .update(patch)
          .eq("id", d.id)
          .select()
          .single();
        if (error || !after) return null;

        const prev = before as CustomUpiPaymentLink;
        const next = after as CustomUpiPaymentLink;
        if (d.sync_cashbook && (d.status === "verified" || d.status === "settled") && prev.status === "pending") {
          const incomeRow: CashbookEntry = {
            id: crypto.randomUUID(),
            entry_type: "income",
            amount: Number(next.amount),
            party_name: next.client_name,
            category: "Client Payment",
            vertical: next.vertical,
            payment_mode: "upi",
            entry_date: todayIso,
            notes: `UPI Link ${next.reference_no} (${next.service_label}) | UTR: ${next.utr_ref || "Verified"}`,
            created_at: new Date().toISOString(),
          };
          await sb.from("cashbook_entries").insert(incomeRow);
        }

        return { before: prev, after: next };
      },
      (local) => {
        const row = (local.custom_upi_links || []).find((l) => l.id === d.id);
        if (!row) return null;
        const before = { ...row };
        row.status = d.status;
        if (d.utr_ref !== undefined) row.utr_ref = sanitizeOptionalText(d.utr_ref, 120);
        if (d.sync_cashbook && (d.status === "verified" || d.status === "settled") && before.status === "pending") {
          const incomeRow: CashbookEntry = {
            id: crypto.randomUUID(),
            entry_type: "income",
            amount: Number(row.amount),
            party_name: row.client_name,
            category: "Client Payment",
            vertical: row.vertical,
            payment_mode: "upi",
            entry_date: todayIso,
            notes: `UPI Link ${row.reference_no} (${row.service_label}) | UTR: ${row.utr_ref || "Verified"}`,
            created_at: new Date().toISOString(),
          };
          local.cashbook_entries = [incomeRow, ...(local.cashbook_entries || [])];
        }
        return { before, after: row };
      }
    );

    if (!result) {
      return NextResponse.json({ error: "Custom UPI link not found." }, { status: 404 });
    }

    await recordAuditLog({
      actor: auth.session.name,
      action: "CUSTOM_UPI_LINK_VERIFIED",
      target: `${result.after.client_name} (${result.after.reference_no})`,
      old_value: result.before.status,
      new_value: `${result.after.status}${result.after.utr_ref ? ` | UTR: ${result.after.utr_ref}` : ""}`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, link: result.after });
  } catch (err) {
    console.error("[UPI_LINKS_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update UPI link status." },
      { status: 500 }
    );
  }
}
