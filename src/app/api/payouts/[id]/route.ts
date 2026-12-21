import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { TeamPayoutRecord } from "@/types/vault";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "deleting payout records"
    );
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const cleanId = decodeURIComponent(id || "").trim();
    if (!cleanId) {
      return NextResponse.json({ error: "Payout ID is required." }, { status: 400 });
    }

    const removed = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb
          .from("payout_records")
          .delete()
          .eq("id", cleanId)
          .select()
          .single();
        if (error || !data) return null;
        return data as TeamPayoutRecord;
      },
      (db) => {
        const idx = (db.payout_records || []).findIndex((p) => p.id === cleanId);
        if (idx === -1) return null;
        const [deleted] = db.payout_records.splice(idx, 1);
        return deleted;
      }
    );

    if (!removed) {
      return NextResponse.json({ error: "Payout record not found." }, { status: 404 });
    }

    await recordAuditLog({
      actor: auth.session.name,
      action: "PAYOUT_DELETED",
      target: `${removed.member_name} (${removed.vertical})`,
      old_value: `₹${removed.amount} (${removed.status})`,
      new_value: "deleted",
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, id: cleanId });
  } catch (err) {
    console.error("[PAYOUT_ID_DELETE_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete payout." },
      { status: 500 }
    );
  }
}
