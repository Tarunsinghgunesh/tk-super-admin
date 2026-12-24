import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { getSupabaseAdmin, loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { normalizeDateToIso, sanitizeText } from "@/lib/sanitize";
import { createPetrolLogSchema } from "@/lib/validation";
import { BikePetrolLog, CashbookEntry } from "@/types/vault";

export async function GET() {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "viewing bike petrol & KM logs"
    );
    if (!auth.ok) return auth.response;

    const sb = getSupabaseAdmin();
    let logs: BikePetrolLog[] = [];
    if (sb) {
      const { data, error } = await sb
        .from("bike_petrol_logs")
        .select("*")
        .order("date", { ascending: false })
        .order("created_at", { ascending: false });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 500 });
      }
      logs = (data as BikePetrolLog[]) || [];
    } else {
      const db = await loadVaultSnapshot();
      logs = db.bike_petrol_logs || [];
    }
    const totalKm = Number(logs.reduce((sum, l) => sum + Number(l.total_km || 0), 0).toFixed(1));
    const totalPetrolInr = Number(
      logs.reduce((sum, l) => sum + Number(l.petrol_inr || 0), 0).toFixed(2)
    );

    return NextResponse.json({
      logs,
      summary: { totalKm, totalPetrolInr, entries: logs.length },
    });
  } catch (err) {
    console.error("[PETROL_LOGS_GET_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load petrol logs." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "recording bike petrol & running KM logs"
    );
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createPetrolLogSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const totalKm = Number((d.end_km - d.start_km).toFixed(1));
    if (totalKm < 0) {
      return NextResponse.json(
        { error: "End KM reading must be >= Start KM reading." },
        { status: 400 }
      );
    }

    const entryDate = normalizeDateToIso(d.date, 0, false) as string;
    const row: BikePetrolLog = {
      id: crypto.randomUUID(),
      date: entryDate,
      rider: d.rider,
      start_km: Number(d.start_km.toFixed(1)),
      end_km: Number(d.end_km.toFixed(1)),
      total_km: totalKm,
      petrol_inr: Number(d.petrol_inr.toFixed(2)),
      purpose: sanitizeText(d.purpose, 240),
      recorded_by: auth.session.name,
      created_at: new Date().toISOString(),
    };

    const cashbookRow: CashbookEntry | null =
      d.sync_cashbook && row.petrol_inr > 0
        ? {
            id: crypto.randomUUID(),
            entry_type: "expense",
            amount: row.petrol_inr,
            party_name: `${row.rider} — Bike Petrol`,
            category: "Bike Petrol",
            vertical: "general",
            payment_mode: "cash",
            entry_date: entryDate,
            notes: `${row.total_km} km (${row.start_km} -> ${row.end_km}) | ${row.purpose}`,
            created_at: new Date().toISOString(),
          }
        : null;

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb.from("bike_petrol_logs").insert(row).select().single();
        if (error || !data) {
          throw new Error(
            error?.message ||
              "Failed to save petrol log. Run supabase/schema.sql migration to create bike_petrol_logs."
          );
        }
        if (cashbookRow) {
          const { error: cbErr } = await sb.from("cashbook_entries").insert(cashbookRow);
          if (cbErr) {
            throw new Error(`Petrol log saved, but Cashbook sync failed: ${cbErr.message}`);
          }
        }
        return data as BikePetrolLog;
      },
      (db) => {
        db.bike_petrol_logs = [row, ...(db.bike_petrol_logs || [])];
        if (cashbookRow) {
          db.cashbook_entries = [cashbookRow, ...(db.cashbook_entries || [])];
        }
        return row;
      }
    );

    await recordAuditLog({
      actor: auth.session.name,
      action: "BIKE_PETROL_LOG_ADDED",
      target: `${created.rider} (${created.total_km} km)`,
      new_value: `₹${created.petrol_inr} | ${created.purpose}`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, log: created }, { status: 201 });
  } catch (err) {
    console.error("[PETROL_LOGS_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save bike petrol log." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "deleting bike petrol logs"
    );
    if (!auth.ok) return auth.response;

    const id = new URL(req.url).searchParams.get("id")?.trim() || "";
    if (!id) {
      return NextResponse.json({ error: "Log ID is required." }, { status: 400 });
    }

    const removed = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb
          .from("bike_petrol_logs")
          .delete()
          .eq("id", id)
          .select()
          .single();
        if (error || !data) return null;
        return data as BikePetrolLog;
      },
      (db) => {
        const idx = (db.bike_petrol_logs || []).findIndex((l) => l.id === id);
        if (idx === -1) return null;
        const [deleted] = db.bike_petrol_logs.splice(idx, 1);
        return deleted;
      }
    );

    if (!removed) {
      return NextResponse.json({ error: "Petrol log entry not found." }, { status: 404 });
    }

    await recordAuditLog({
      actor: auth.session.name,
      action: "BIKE_PETROL_LOG_DELETED",
      target: `${removed.rider} (${removed.date})`,
      old_value: `${removed.total_km} km / ₹${removed.petrol_inr}`,
      new_value: "deleted",
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, id });
  } catch (err) {
    console.error("[PETROL_LOGS_DELETE_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete petrol log." },
      { status: 500 }
    );
  }
}
