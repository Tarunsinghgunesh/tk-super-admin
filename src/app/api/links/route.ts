import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireVaultRoles } from "@/lib/auth";
import { mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { getClientIp } from "@/lib/rateLimit";
import { sanitizeText, sanitizeUrl } from "@/lib/sanitize";
import { quickLinkActionSchema } from "@/lib/validation";
import { QuickLink } from "@/types/vault";

export async function POST(req: Request) {
  const auth = await requireVaultRoles(["super_admin", "manager"], "managing quick links");
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = quickLinkActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Validation failed." }, { status: 400 });
  }

  const d = parsed.data;
  const ip = getClientIp(req.headers);

  if (d.action === "create") {
    const row: QuickLink = {
      id: crypto.randomUUID(),
      label: sanitizeText(d.label, 120),
      slug: sanitizeText(d.slug, 60).toLowerCase(),
      target_url: sanitizeUrl(d.target_url),
      vertical: d.vertical,
      clicks: 0,
      created_at: new Date().toISOString(),
    };
    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { data, error } = await sb.from("quick_links").insert(row).select().single();
        if (error || !data) throw new Error(error?.message || "Failed to create link");
        return data as QuickLink;
      },
      (db) => {
        db.quick_links.unshift(row);
        return row;
      }
    );
    await recordAuditLog({
      actor: auth.session.name,
      action: "QUICK_LINK_CREATED",
      target: `${created.label} (/r/${created.slug})`,
      new_value: created.target_url,
      ip_address: ip,
    });
    return NextResponse.json({ ok: true, link: created }, { status: 201 });
  }

  if (d.action === "track_click") {
    const updated = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: existing } = await sb
          .from("quick_links")
          .select("clicks")
          .eq("id", d.id)
          .single();
        if (!existing) return null;
        const { data } = await sb
          .from("quick_links")
          .update({ clicks: (existing.clicks ?? 0) + 1 })
          .eq("id", d.id)
          .select()
          .single();
        return (data as QuickLink) || null;
      },
      (db) => {
        const row = db.quick_links.find((l) => l.id === d.id);
        if (!row) return null;
        row.clicks += 1;
        return row;
      }
    );
    if (!updated) return NextResponse.json({ error: "Link not found." }, { status: 404 });
    return NextResponse.json({ ok: true, link: updated });
  }

  // delete
  const deleted = await mutateLocalOrSupabase(
    async (sb) => {
      const { data } = await sb.from("quick_links").delete().eq("id", d.id).select().single();
      return (data as QuickLink) || null;
    },
    (db) => {
      const idx = db.quick_links.findIndex((l) => l.id === d.id);
      if (idx === -1) return null;
      const [removed] = db.quick_links.splice(idx, 1);
      return removed;
    }
  );
  if (!deleted) return NextResponse.json({ error: "Link not found." }, { status: 404 });
  await recordAuditLog({
    actor: auth.session.name,
    action: "QUICK_LINK_DELETED",
    target: deleted.label,
    old_value: `/r/${deleted.slug}`,
    ip_address: ip,
  });
  return NextResponse.json({ ok: true });
}
