import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { BikePetrolLog } from "@/types/vault";

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireVaultRoles(
      ["super_admin", "account_manager"],
      "deleting bike petrol logs"
    );
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const cleanId = decodeURIComponent(id || "").trim();
    if (!cleanId) {
      return NextResponse.json({ error: "Petrol log ID is required." }, { status: 400 });
    }

    const removed = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb
          .from("bike_petrol_logs")
          .delete()
          .eq("id", cleanId)
          .select()
          .single();
        if (error || !data) return null;
        return data as BikePetrolLog;
      },
      (db) => {
        const idx = (db.bike_petrol_logs || []).findIndex((l) => l.id === cleanId);
        if (idx === -1) return null;
        const [deleted] = db.bike_petrol_logs.splice(idx, 1);
        return deleted;
      }
    );

    if (!removed) {
      return NextResponse.json({ error: "Petrol log not found." }, { status: 404 });
    }

    await recordAuditLog({
      actor: auth.session.name,
      action: "BIKE_PETROL_LOG_DELETED",
      target: `${removed.rider} (${removed.date})`,
      old_value: `${removed.total_km} km / ₹${removed.petrol_inr}`,
      new_value: "deleted",
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, id: cleanId });
  } catch (err) {
    console.error("[PETROL_ID_DELETE_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to delete petrol log." },
      { status: 500 }
    );
  }
}
