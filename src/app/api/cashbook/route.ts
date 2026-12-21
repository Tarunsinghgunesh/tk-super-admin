import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { getSupabaseAdmin, loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { normalizeDateToIso, sanitizeText } from "@/lib/sanitize";
import { createCashbookSchema, updateCashbookSchema } from "@/lib/validation";
import { CashbookEntry } from "@/types/vault";

function formatZodIssues(err: { flatten: () => { fieldErrors: Record<string, string[] | undefined> } }): string {
  const flat = err.flatten().fieldErrors;
  const messages = Object.entries(flat)
    .flatMap(([field, msgs]) => (msgs && msgs.length ? [`${field}: ${msgs[0]}`] : []));
  return messages.length > 0 ? messages.join(" | ") : "Validation failed.";
}

export async function GET() {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "viewing cashbook & agency fund"
    );
    if (!auth.ok) return auth.response;

    const sb = getSupabaseAdmin();
    if (sb) {
      const { data, error } = await sb
        .from("cashbook_entries")
        .select("*")
        .order("entry_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      return NextResponse.json({ entries: (data as CashbookEntry[]) || [] });
    }

    const db = await loadVaultSnapshot();
    return NextResponse.json({ entries: db.cashbook_entries || [] });
  } catch (err) {
    console.error("[CASHBOOK_GET_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load cashbook entries." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "viewing cashbook & agency fund"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createCashbookSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodIssues(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const row: CashbookEntry = {
      id: crypto.randomUUID(),
      entry_type: d.entry_type,
      amount: Number(Number(d.amount).toFixed(2)),
      party_name: sanitizeText(d.party_name, 160),
      category: d.category,
      vertical: d.vertical,
      payment_mode: d.payment_mode,
      entry_date: normalizeDateToIso(d.entry_date, 0, false) as string,
      notes: sanitizeText(d.notes || "", 1000),
      created_at: new Date().toISOString(),
    };

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb.from("cashbook_entries").insert(row).select().single();
        if (error || !data) {
          throw new Error(
            error?.message ||
              "Failed to insert cashbook entry. Make sure the cashbook_entries table exists in Supabase."
          );
        }
        return data as CashbookEntry;
      },
      (db) => {
        db.cashbook_entries = [row, ...(db.cashbook_entries || [])];
        return row;
      }
    );

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: created.entry_type === "income" ? "CASHBOOK_INCOME_ADDED" : "CASHBOOK_EXPENSE_ADDED",
        target: `${created.party_name} (${created.category})`,
        new_value: `${created.entry_type === "income" ? "+" : "-"}₹${created.amount} via ${created.payment_mode.toUpperCase()} on ${created.entry_date}`,
        ip_address: getClientIp(req.headers),
      });
    } catch (auditErr) {
      console.error("[CASHBOOK_POST_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, entry: created }, { status: 201 });
  } catch (err) {
    console.error("[CASHBOOK_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save cashbook entry." },
      { status: 500 }
    );
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "viewing cashbook & agency fund"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateCashbookSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: formatZodIssues(parsed.error), details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const result = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: before } = await sb
          .from("cashbook_entries")
          .select("*")
          .eq("id", d.id)
          .single();
        if (!before) return null;

        const patch: Partial<CashbookEntry> = {};
        if (d.entry_type !== undefined) patch.entry_type = d.entry_type;
        if (d.amount !== undefined) patch.amount = Number(Number(d.amount).toFixed(2));
        if (d.party_name !== undefined) patch.party_name = sanitizeText(d.party_name, 160);
        if (d.category !== undefined) patch.category = d.category;
        if (d.vertical !== undefined) patch.vertical = d.vertical;
        if (d.payment_mode !== undefined) patch.payment_mode = d.payment_mode;
        if (d.entry_date !== undefined) {
          patch.entry_date = normalizeDateToIso(d.entry_date, 0, false) as string;
        }
        if (d.notes !== undefined) patch.notes = sanitizeText(d.notes, 1000);

        const { data: after, error } = await sb
          .from("cashbook_entries")
          .update(patch)
          .eq("id", d.id)
          .select()
          .single();
        if (error) throw new Error(error.message || "Failed to update cashbook entry.");
        if (!after) return null;
        return { before: before as CashbookEntry, after: after as CashbookEntry };
      },
      (db) => {
        const idx = (db.cashbook_entries || []).findIndex((e) => e.id === d.id);
        if (idx === -1) return null;
        const before = { ...db.cashbook_entries[idx] };
        const next = { ...db.cashbook_entries[idx] };
        if (d.entry_type !== undefined) next.entry_type = d.entry_type;
        if (d.amount !== undefined) next.amount = Number(Number(d.amount).toFixed(2));
        if (d.party_name !== undefined) next.party_name = sanitizeText(d.party_name, 160);
        if (d.category !== undefined) next.category = d.category;
        if (d.vertical !== undefined) next.vertical = d.vertical;
        if (d.payment_mode !== undefined) next.payment_mode = d.payment_mode;
        if (d.entry_date !== undefined) {
          next.entry_date = normalizeDateToIso(d.entry_date, 0, false) as string;
        }
        if (d.notes !== undefined) next.notes = sanitizeText(d.notes, 1000);
        db.cashbook_entries[idx] = next;
        return { before, after: next };
      }
    );

    if (!result) {
      return NextResponse.json({ error: "Cashbook entry not found." }, { status: 404 });
    }

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: "CASHBOOK_ENTRY_UPDATED",
        target: `${result.after.party_name} (${result.after.category})`,
        old_value: `${result.before.entry_type} ₹${result.before.amount}`,
        new_value: `${result.after.entry_type} ₹${result.after.amount} on ${result.after.entry_date}`,
        ip_address: getClientIp(req.headers),
      });
    } catch (auditErr) {
      console.error("[CASHBOOK_PUT_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, entry: result.after });
  } catch (err) {
    console.error("[CASHBOOK_PUT_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update cashbook entry." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "viewing cashbook & agency fund"
    );
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    let id = url.searchParams.get("id") || "";
    if (!id) {
      try {
        const body = (await req.json()) as { id?: string };
        id = body?.id || "";
      } catch {
        // Ignore empty body when ?id= wasn't passed
      }
    }

    if (!id.trim()) {
      return NextResponse.json({ error: "Entry id is required." }, { status: 400 });
    }

    const deleted = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: existing } = await sb
          .from("cashbook_entries")
          .select("*")
          .eq("id", id)
          .single();
        if (!existing) return null;
        const { error } = await sb.from("cashbook_entries").delete().eq("id", id);
        if (error) throw new Error(error.message || "Failed to delete cashbook entry.");
        return existing as CashbookEntry;
      },
      (db) => {
        const idx = (db.cashbook_entries || []).findIndex((e) => e.id === id);
        if (idx === -1) return null;
        const [removed] = db.cashbook_entries.splice(idx, 1);
        return removed;
      }
    );

    if (!deleted) {
      return NextResponse.json({ error: "Cashbook entry not found." }, { status: 404 });
    }

    try {
      await recordAuditLog({
        actor: auth.session.name,
        action: "CASHBOOK_ENTRY_DELETED",
        target: `${deleted.party_name} (${deleted.category})`,
        old_value: `${deleted.entry_type} ₹${deleted.amount} on ${deleted.entry_date}`,
        new_value: "deleted",
        ip_address: getClientIp(req.headers),
      });
    } catch (auditErr) {
      console.error("[CASHBOOK_DELETE_AUDIT_ERROR]", auditErr);
    }

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error("[CASHBOOK_DELETE_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete cashbook entry." },
      { status: 500 }
    );
  }
}
