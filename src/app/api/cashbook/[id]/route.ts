import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { CashbookEntry } from "@/types/vault";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "deleting cashbook entries"
    );
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const cleanId = decodeURIComponent(id || "").trim();
    if (!cleanId) {
      return NextResponse.json({ error: "Entry ID is required." }, { status: 400 });
    }

    const removed = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb
          .from("cashbook_entries")
          .delete()
          .eq("id", cleanId)
          .select()
          .single();
        if (error || !data) return null;
        return data as CashbookEntry;
      },
      (db) => {
        const idx = (db.cashbook_entries || []).findIndex((e) => e.id === cleanId);
        if (idx === -1) return null;
        const [deleted] = db.cashbook_entries.splice(idx, 1);
        return deleted;
      }
    );

    if (!removed) {
      return NextResponse.json({ error: "Cashbook entry not found." }, { status: 404 });
    }

    await recordAuditLog({
      actor: auth.session.name,
      action: "CASHBOOK_ENTRY_DELETED",
      target: `${removed.party_name} (${removed.category})`,
      old_value: `${removed.entry_type} ₹${removed.amount} on ${removed.entry_date}`,
      new_value: "deleted",
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, id: cleanId });
  } catch (err) {
    console.error("[CASHBOOK_ID_DELETE_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete cashbook entry." },
      { status: 500 }
    );
  }
}
