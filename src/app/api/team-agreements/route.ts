import crypto from "crypto";
import { NextResponse } from "next/server";
import { requireFounderSession, requireVaultRoles } from "@/lib/auth";
import { loadVaultSnapshot, mutateLocalOrSupabase, recordAuditLog } from "@/lib/db";
import { dispatchWebPushNotifications } from "@/lib/push";
import { getClientIp } from "@/lib/rateLimit";
import { normalizeDateToIso, sanitizeEmail, sanitizeText } from "@/lib/sanitize";
import { createTeamAgreementSchema, updateTeamAgreementSchema } from "@/lib/validation";
import { TeamAgreement } from "@/types/vault";

export async function GET() {
  const auth = await requireFounderSession();
  if (!auth.ok) return auth.response;

  const db = await loadVaultSnapshot();
  const all = db.team_agreements || [];
  const { role, email, name } = auth.session;

  const scoped =
    role === "super_admin"
      ? all
      : all.filter(
          (a) =>
            a.status !== "draft" &&
            (a.member_email.toLowerCase() === email.toLowerCase() ||
              a.member_name.toLowerCase() === name.toLowerCase())
        );

  return NextResponse.json({ ok: true, team_agreements: scoped });
}

export async function POST(req: Request) {
  try {
    const auth = await requireVaultRoles(["super_admin"], "creating team agreements");
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = createTeamAgreementSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const nowIso = new Date().toISOString();
    const effectiveDateIso = normalizeDateToIso(d.effective_date, 0, false) as string;
    const cleanClauses = d.clauses.map((c) => sanitizeText(c, 600)).filter(Boolean);

    const created = await mutateLocalOrSupabase(
      async (sb) => {
        const { count } = await sb
          .from("team_agreements")
          .select("*", { count: "exact", head: true });
        const seq = (count ?? 0) + 101;
        const agreementNumber = `TK-TEAM-2026-${String(seq).padStart(3, "0")}`;
        const row: TeamAgreement = {
          id: crypto.randomUUID(),
          agreement_number: agreementNumber,
          member_id: sanitizeText(d.member_id, 80),
          member_name: d.member_name,
          member_email: sanitizeEmail(d.member_email),
          member_role_label: sanitizeText(d.member_role_label, 160),
          title: sanitizeText(d.title, 200),
          effective_date: effectiveDateIso,
          payout_notes: sanitizeText(d.payout_notes || "", 1000),
          clauses: cleanClauses,
          terms: sanitizeText(d.terms, 8000),
          status: "draft", // Explicit Dispatch Gate: ALWAYS created in Draft first
          sent_at: null,
          sent_by: null,
          acknowledged_at: null,
          acknowledged_ip: null,
          pdf_emailed_at: null,
          prepared_by: `${auth.session.name}, ${auth.session.designation}`,
          created_at: nowIso,
          updated_at: nowIso,
        };
        const { data, error } = await sb.from("team_agreements").insert(row).select().single();
        if (error || !data) {
          throw new Error(error?.message || "Failed to save team agreement in Supabase.");
        }
        return data as TeamAgreement;
      },
      (db) => {
        const nextSeq = (db.counters.team_agreement_seq ?? 100) + 1;
        db.counters.team_agreement_seq = nextSeq;
        const row: TeamAgreement = {
          id: crypto.randomUUID(),
          agreement_number: `TK-TEAM-2026-${String(nextSeq).padStart(3, "0")}`,
          member_id: sanitizeText(d.member_id, 80),
          member_name: d.member_name,
          member_email: sanitizeEmail(d.member_email),
          member_role_label: sanitizeText(d.member_role_label, 160),
          title: sanitizeText(d.title, 200),
          effective_date: effectiveDateIso,
          payout_notes: sanitizeText(d.payout_notes || "", 1000),
          clauses: cleanClauses,
          terms: sanitizeText(d.terms, 8000),
          status: "draft",
          sent_at: null,
          sent_by: null,
          acknowledged_at: null,
          acknowledged_ip: null,
          pdf_emailed_at: null,
          prepared_by: `${auth.session.name}, ${auth.session.designation}`,
          created_at: nowIso,
          updated_at: nowIso,
        };
        if (!db.team_agreements) db.team_agreements = [];
        db.team_agreements.unshift(row);
        return row;
      }
    );

    await recordAuditLog({
      actor: auth.session.name,
      action: "TEAM_AGREEMENT_DRAFT_CREATED",
      target: `${created.agreement_number} (${created.member_name})`,
      new_value: `status=draft | ${created.title}`,
      ip_address: getClientIp(req.headers),
    });

    return NextResponse.json({ ok: true, team_agreement: created }, { status: 201 });
  } catch (err) {
    console.error("[TEAM_AGREEMENT_POST_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create team agreement." },
      { status: 500 }
    );
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireFounderSession();
    if (!auth.ok) return auth.response;

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const parsed = updateTeamAgreementSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation failed." },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const { role, name, email } = auth.session;
    const ip = getClientIp(req.headers);

    if (d.action !== "acknowledge" && role !== "super_admin") {
      return NextResponse.json(
        { error: "403 Forbidden: Only Super Admin can edit or dispatch team agreements." },
        { status: 403 }
      );
    }

    const nowIso = new Date().toISOString();
    const result = await mutateLocalOrSupabase(
      async (sb) => {
        const { data: before } = await sb
          .from("team_agreements")
          .select("*")
          .eq("id", d.id)
          .single();
        if (!before) return null;
        const curr = before as TeamAgreement;

        const patch: Partial<TeamAgreement> = { updated_at: nowIso };
        if (d.action === "update_draft") {
          if (d.title !== undefined) patch.title = sanitizeText(d.title, 200);
          if (d.effective_date !== undefined) {
            patch.effective_date = normalizeDateToIso(d.effective_date, 0, false) as string;
          }
          if (d.payout_notes !== undefined) patch.payout_notes = sanitizeText(d.payout_notes, 1000);
          if (d.clauses !== undefined) {
            patch.clauses = d.clauses.map((c) => sanitizeText(c, 600)).filter(Boolean);
          }
          if (d.terms !== undefined) patch.terms = sanitizeText(d.terms, 8000);
        } else if (d.action === "dispatch") {
          patch.status = "sent";
          patch.sent_at = nowIso;
          patch.sent_by = name;
        } else if (d.action === "acknowledge") {
          const isRecipient =
            curr.member_email.toLowerCase() === email.toLowerCase() ||
            curr.member_name.toLowerCase() === name.toLowerCase();
          if (!isRecipient) {
            throw new Error("FORBIDDEN_RECIPIENT");
          }
          if (curr.status === "draft") {
            throw new Error("CANNOT_ACK_DRAFT");
          }
          patch.status = "acknowledged";
          patch.acknowledged_at = nowIso;
          patch.acknowledged_ip = ip;
        }

        const { data: after, error } = await sb
          .from("team_agreements")
          .update(patch)
          .eq("id", d.id)
          .select()
          .single();
        if (error || !after) throw new Error(error?.message || "Update failed");
        return { before: curr, after: after as TeamAgreement };
      },
      (db) => {
        if (!db.team_agreements) db.team_agreements = [];
        const row = db.team_agreements.find((a) => a.id === d.id);
        if (!row) return null;
        const before = { ...row };

        if (d.action === "update_draft") {
          if (d.title !== undefined) row.title = sanitizeText(d.title, 200);
          if (d.effective_date !== undefined) {
            row.effective_date = normalizeDateToIso(d.effective_date, 0, false) as string;
          }
          if (d.payout_notes !== undefined) row.payout_notes = sanitizeText(d.payout_notes, 1000);
          if (d.clauses !== undefined) {
            row.clauses = d.clauses.map((c) => sanitizeText(c, 600)).filter(Boolean);
          }
          if (d.terms !== undefined) row.terms = sanitizeText(d.terms, 8000);
        } else if (d.action === "dispatch") {
          row.status = "sent";
          row.sent_at = nowIso;
          row.sent_by = name;
        } else if (d.action === "acknowledge") {
          const isRecipient =
            row.member_email.toLowerCase() === email.toLowerCase() ||
            row.member_name.toLowerCase() === name.toLowerCase();
          if (!isRecipient) {
            throw new Error("FORBIDDEN_RECIPIENT");
          }
          if (row.status === "draft") {
            throw new Error("CANNOT_ACK_DRAFT");
          }
          row.status = "acknowledged";
          row.acknowledged_at = nowIso;
          row.acknowledged_ip = ip;
        }
        row.updated_at = nowIso;
        return { before, after: row };
      }
    ).catch((err) => {
      if (err instanceof Error && err.message === "FORBIDDEN_RECIPIENT") {
        return "FORBIDDEN_RECIPIENT" as const;
      }
      if (err instanceof Error && err.message === "CANNOT_ACK_DRAFT") {
        return "CANNOT_ACK_DRAFT" as const;
      }
      throw err;
    });

    if (result === "FORBIDDEN_RECIPIENT") {
      return NextResponse.json(
        { error: "403 Forbidden: Only the assigned team member can acknowledge this agreement." },
        { status: 403 }
      );
    }
    if (result === "CANNOT_ACK_DRAFT") {
      return NextResponse.json(
        { error: "Draft agreements must be dispatched by Super Admin first." },
        { status: 400 }
      );
    }
    if (!result) {
      return NextResponse.json({ error: "Team agreement not found." }, { status: 404 });
    }

    await recordAuditLog({
      actor: name,
      action:
        d.action === "dispatch"
          ? "TEAM_AGREEMENT_DISPATCHED"
          : d.action === "acknowledge"
            ? "TEAM_AGREEMENT_ACKNOWLEDGED"
            : "TEAM_AGREEMENT_EDITED",
      target: `${result.after.agreement_number} (${result.after.member_name})`,
      old_value: result.before.status,
      new_value: result.after.status,
      ip_address: ip,
    });

    if (d.action === "dispatch") {
      try {
        const snapshot = await loadVaultSnapshot();
        await dispatchWebPushNotifications(snapshot.push_subscriptions, {
          title: `New Team Agreement: ${result.after.agreement_number}`,
          body: `${result.after.member_name}: Review & acknowledge in Team Board.`,
          url: "/team",
        });
      } catch {
        // Non-blocking
      }
    }

    return NextResponse.json({ ok: true, team_agreement: result.after });
  } catch (err) {
    console.error("[TEAM_AGREEMENT_PATCH_ERROR]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update team agreement." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const auth = await requireVaultRoles(["super_admin"], "deleting team agreements");
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "id is required." }, { status: 400 });
  }

  const deleted = await mutateLocalOrSupabase(
    async (sb) => {
      const { data: before } = await sb
        .from("team_agreements")
        .select("*")
        .eq("id", id)
        .maybeSingle();
      if (!before) return null;
      const { error } = await sb.from("team_agreements").delete().eq("id", id);
      if (error) throw new Error(error.message);
      return before as TeamAgreement;
    },
    (db) => {
      if (!db.team_agreements) return null;
      const idx = db.team_agreements.findIndex((a) => a.id === id);
      if (idx === -1) return null;
      const [removed] = db.team_agreements.splice(idx, 1);
      return removed;
    }
  );

  if (!deleted) {
    return NextResponse.json({ error: "Team agreement not found." }, { status: 404 });
  }

  await recordAuditLog({
    actor: auth.session.name,
    action: "TEAM_AGREEMENT_DELETED",
    target: `${deleted.agreement_number} (${deleted.member_name})`,
    old_value: deleted.status,
    ip_address: getClientIp(req.headers),
  });

  return NextResponse.json({ ok: true });
}
