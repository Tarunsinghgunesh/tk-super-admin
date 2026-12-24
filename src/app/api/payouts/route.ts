import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession, requireVaultRoles } from "@/lib/auth";
import { getSupabaseAdmin, loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { calculateInternalRevenueSplit } from "@/lib/revenueSplit";
import { sanitizeOptionalText, sanitizeText } from "@/lib/sanitize";
import { createPayoutSchema, updatePayoutSchema } from "@/lib/validation";
import { CashbookEntry, TeamPayoutRecord, VerticalType } from "@/types/vault";

export async function GET() {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    const { role, name } = auth.session;
    const sb = getSupabaseAdmin();
    let rows: TeamPayoutRecord[] = [];
    if (sb) {
      const { data, error } = await sb
        .from("payout_records")
        .select("*")
        .order("created_at", { ascending: false });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      rows = (data as TeamPayoutRecord[]) || [];
    } else {
      const db = await loadVaultSnapshot();
      rows = db.payout_records || [];
    }

    const payouts =
      role === "super_admin" || role === "account_manager"
        ? rows
        : rows.filter((p) => p.member_name.toLowerCase() === name.toLowerCase());

    return NextResponse.json({ payouts });
  } catch (err) {
    console.error("[PAYOUTS_GET_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load payouts." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "recording team payouts & 20% agency fund splits"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const raw = body as Record<string, unknown>;

    // Batch mode: calculate 20% agency fund + vertical team allocations from a client payment
    if (raw.action === "generate_vertical_split") {
      const vertical = String(raw.vertical || "brandboost") as VerticalType;
      const grossAmount = Number(raw.gross_amount || 0);
      const refLabel = sanitizeText(String(raw.reference || "Client Payment"), 160);

      if (!["webcraft", "brandboost", "tapserve"].includes(vertical) || grossAmount <= 0) {
        return NextResponse.json(
          { error: "Valid vertical and gross_amount > 0 are required." },
          { status: 400 }
        );
      }

      const split = calculateInternalRevenueSplit(vertical, grossAmount);
      const nowIso = new Date().toISOString();
      const todayIso = nowIso.slice(0, 10);

      const newPayouts: TeamPayoutRecord[] = split.memberAllocations.map((alloc) => ({
        id: crypto.randomUUID(),
        member_name: alloc.memberName,
        payout_type: "commission",
        vertical,
        gross_reference_amount: split.grossAmount,
        agency_fund_cut: split.agencyFundAmount,
        amount: alloc.amount,
        status: auth.session.role === "super_admin" ? "approved" : "pending",
        utr_ref: null,
        approved_by: auth.session.role === "super_admin" ? auth.session.name : null,
        paid_date: null,
        notes: `${alloc.percentage}% ${vertical.toUpperCase()} share (${refLabel}) after 20% Agency Fund`,
        created_at: nowIso,
      }));

      const agencyFundEntry: CashbookEntry = {
        id: crypto.randomUUID(),
        entry_type: "income",
        amount: split.agencyFundAmount,
        party_name: `20% Agency Fund — ${refLabel}`,
        category: "Agency Fund",
        vertical,
        payment_mode: "upi",
        entry_date: todayIso,
        notes: `20% reserve retained from ₹${split.grossAmount.toLocaleString("en-IN")} (${vertical.toUpperCase()})`,
        created_at: nowIso,
      };

      await mutateLocalOrSupabase(
        async (sb) => {
          const { error } = await sb.from("payout_records").insert(newPayouts);
          if (error) {
            throw new Error(error.message || "Failed to insert split payouts.");
          }
          const { error: cbErr } = await sb.from("cashbook_entries").insert(agencyFundEntry);
          if (cbErr) {
            throw new Error(`Split payouts saved, but Cashbook reserve failed: ${cbErr.message}`);
          }
          return newPayouts;
        },
        (db) => {
          db.payout_records = [...newPayouts, ...(db.payout_records || [])];
          db.cashbook_entries = [agencyFundEntry, ...(db.cashbook_entries || [])];
          return newPayouts;
        }
      );

      await recordAuditLog({
        actor: auth.session.name,
        action: "REVENUE_SPLIT_GENERATED",
        target: `${vertical.toUpperCase()} ₹${split.grossAmount} (${refLabel})`,
        new_value: `Agency Fund ₹${split.agencyFundAmount} + ${newPayouts.length} member allocations`,
        ip_address: getClientIp(req.headers),
      });

      return NextResponse.json({ ok: true, split, payouts: newPayouts }, { status: 201 });
    }

    // Manual single payout / salary / reimbursement entry
    const parsed = createPayoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const row: TeamPayoutRecord = {
      id: crypto.randomUUID(),
      member_name: d.member_name,
      payout_type: d.payout_type,
      vertical: d.vertical,
      gross_reference_amount: d.gross_reference_amount,
      agency_fund_cut: d.agency_fund_cut,
      amount: Number(d.amount.toFixed(2)),
      status: auth.session.role === "super_admin" ? "approved" : "pending",
      utr_ref: sanitizeOptionalText(d.utr_ref, 120),
      approved_by: auth.session.role === "super_admin" ? auth.session.name : null,
      paid_date: null,
      notes: sanitizeText(d.notes || "", 500),
      created_at: new Date().toISOString(),
    };

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb.from("payout_records").insert(row).select().single();
        if (error || !data) throw new Error(error?.message || "Failed to save payout.");
        return data as TeamPayoutRecord;
      },
      (db) => {
        db.payout_records = [row, ...(db.payout_records || [])];
        return row;
      }
    );

    await recordAuditLog({
      actor: auth.session.name,
      action: "PAYOUT_CREATED",
      target: `${created.member_name} (${created.payout_type})`,
      new_value: `₹${created.amount} (${created.status})`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, payout: created }, { status: 201 });
  } catch (err) {
    console.error("[PAYOUTS_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save payout record." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "approving or settling payouts"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updatePayoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (d.status === "approved" && auth.session.role !== "super_admin") {
      return NextResponse.json(
        { error: "403 Forbidden: Only Super Admin (Tarun Singh) can approve pending payouts." },
        { status: 403 }
      );
    }

    const todayIso = new Date().toISOString().slice(0, 10);
    const result = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: before } = await sb
          .from("payout_records")
          .select("*")
          .eq("id", d.id)
          .single();
        if (!before) return null;

        const patch: Partial<TeamPayoutRecord> = { status: d.status };
        if (d.utr_ref !== undefined) patch.utr_ref = sanitizeOptionalText(d.utr_ref, 120);
        if (d.status === "approved" && auth.session.role === "super_admin") {
          patch.approved_by = auth.session.name;
        }
        if (d.status === "paid") {
          patch.paid_date = todayIso;
          if (!(before as TeamPayoutRecord).approved_by) {
            patch.approved_by = auth.session.name;
          }
        }

        const { data: after, error } = await sb
          .from("payout_records")
          .update(patch)
          .eq("id", d.id)
          .select()
          .single();
        if (error || !after) return null;

        if (d.status === "paid" && d.sync_cashbook && (before as TeamPayoutRecord).status !== "paid") {
          const rec = after as TeamPayoutRecord;
          const expense: CashbookEntry = {
            id: crypto.randomUUID(),
            entry_type: "expense",
            amount: Number(rec.amount),
            party_name: `${rec.member_name} — ${rec.payout_type}`,
            category: "Salary/Team",
            vertical: rec.vertical,
            payment_mode: "upi",
            entry_date: todayIso,
            notes: `Payout UTR: ${rec.utr_ref || "Settled"} | ${rec.notes}`,
            created_at: new Date().toISOString(),
          };
          const { error: cbErr } = await sb.from("cashbook_entries").insert(expense);
          if (cbErr) {
            throw new Error(`Payout updated, but Cashbook sync failed: ${cbErr.message}`);
          }
        }

        return { before: before as TeamPayoutRecord, after: after as TeamPayoutRecord };
      },
      (db) => {
        const row = (db.payout_records || []).find((p) => p.id === d.id);
        if (!row) return null;
        const before = { ...row };
        row.status = d.status;
        if (d.utr_ref !== undefined) row.utr_ref = sanitizeOptionalText(d.utr_ref, 120);
        if (d.status === "approved" && auth.session.role === "super_admin") {
          row.approved_by = auth.session.name;
        }
        if (d.status === "paid") {
          row.paid_date = todayIso;
          if (!row.approved_by) row.approved_by = auth.session.name;
          if (d.sync_cashbook && before.status !== "paid") {
            const expense: CashbookEntry = {
              id: crypto.randomUUID(),
              entry_type: "expense",
              amount: Number(row.amount),
              party_name: `${row.member_name} — ${row.payout_type}`,
              category: "Salary/Team",
              vertical: row.vertical,
              payment_mode: "upi",
              entry_date: todayIso,
              notes: `Payout UTR: ${row.utr_ref || "Settled"} | ${row.notes}`,
              created_at: new Date().toISOString(),
            };
            db.cashbook_entries = [expense, ...(db.cashbook_entries || [])];
          }
        }
        return { before, after: row };
      }
    );

    if (!result) {
      return NextResponse.json({ error: "Payout record not found." }, { status: 404 });
    }

    await recordAuditLog({
      actor: auth.session.name,
      action: "PAYOUT_STATUS_UPDATED",
      target: `${result.after.member_name} (₹${result.after.amount})`,
      old_value: result.before.status,
      new_value: `${result.after.status}${result.after.utr_ref ? ` | UTR: ${result.after.utr_ref}` : ""}`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, payout: result.after });
  } catch (err) {
    console.error("[PAYOUTS_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update payout status." },
      { status: 500 }
    );
  }
}
