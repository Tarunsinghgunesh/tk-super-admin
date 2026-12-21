"use client";

import React, { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Edit3,
  FileCheck2,
  Loader2,
  Mail,
  Plus,
  Send,
  Trash2,
  X,
} from "lucide-react";
import { SendPdfEmailModal } from "@/components/SendPdfEmailModal";
import { useVault } from "@/components/VaultProvider";
import { formatIstRelativeAndExact } from "@/lib/istTime";
import { TEAM_ROSTER } from "@/lib/rbac";
import { parseApiResponse } from "@/lib/safeFetch";
import { getTeamAgreementTemplate } from "@/lib/teamAgreementTemplates";
import { TeamAgreement, TeamMember } from "@/types/vault";

export function TeamAgreementsSection({
  mode,
}: {
  mode: "super_admin_billing" | "member_dashboard";
}) {
  const { data, session, refreshData, notify } = useVault();
  const isSuperAdmin = session.role === "super_admin";
  const agreements = useMemo(() => data?.team_agreements || [], [data?.team_agreements]);

  const [selected, setSelected] = useState<TeamAgreement | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [emailModalAgr, setEmailModalAgr] = useState<TeamAgreement | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const initialTpl = getTeamAgreementTemplate("krishna-lodhi");
  const [form, setForm] = useState({
    member_id: initialTpl.memberId,
    member_name: initialTpl.memberName as TeamMember,
    member_email: initialTpl.memberEmail,
    member_role_label: initialTpl.roleLabel,
    title: initialTpl.title,
    effective_date: new Date().toISOString().slice(0, 10),
    payout_notes: initialTpl.payoutNotes,
    clauses_text: initialTpl.clauses.join("\n"),
    terms: initialTpl.terms,
  });

  useEffect(() => {
    if (selected) {
      const fresh = agreements.find((a) => a.id === selected.id);
      if (fresh) {
        setSelected(fresh);
        return;
      }
    }
    if (agreements.length > 0) {
      setSelected(agreements[0]);
    } else {
      setSelected(null);
    }
  }, [agreements, selected]);

  function openNewForMember(memberId: string) {
    const tpl = getTeamAgreementTemplate(memberId);
    setEditingId(null);
    setFormError(null);
    setForm({
      member_id: tpl.memberId,
      member_name: tpl.memberName,
      member_email: tpl.memberEmail,
      member_role_label: tpl.roleLabel,
      title: tpl.title,
      effective_date: new Date().toISOString().slice(0, 10),
      payout_notes: tpl.payoutNotes,
      clauses_text: tpl.clauses.join("\n"),
      terms: tpl.terms,
    });
    setModalOpen(true);
  }

  function openEditAgreement(agr: TeamAgreement) {
    setEditingId(agr.id);
    setFormError(null);
    setForm({
      member_id: agr.member_id,
      member_name: agr.member_name,
      member_email: agr.member_email,
      member_role_label: agr.member_role_label,
      title: agr.title,
      effective_date: agr.effective_date,
      payout_notes: agr.payout_notes || "",
      clauses_text: (agr.clauses || []).join("\n"),
      terms: agr.terms || "",
    });
    setModalOpen(true);
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    const clauses = form.clauses_text
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!form.title.trim() || form.title.trim().length < 3) {
      setFormError("Agreement title (at least 3 characters) is required.");
      return;
    }
    if (!form.terms.trim() || form.terms.trim().length < 10) {
      setFormError("Terms & Conditions must contain clear binding clauses.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/team-agreements", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editingId
            ? {
                id: editingId,
                action: "update_draft",
                title: form.title.trim(),
                effective_date: form.effective_date,
                payout_notes: form.payout_notes.trim(),
                clauses,
                terms: form.terms.trim(),
              }
            : {
                member_id: form.member_id,
                member_name: form.member_name,
                member_email: form.member_email,
                member_role_label: form.member_role_label,
                title: form.title.trim(),
                effective_date: form.effective_date,
                payout_notes: form.payout_notes.trim(),
                clauses,
                terms: form.terms.trim(),
              }
        ),
      });
      const parsed = await parseApiResponse<{ team_agreement?: TeamAgreement }>(res);
      if (!parsed.ok) {
        setFormError(parsed.error || "Could not save team agreement.");
        return;
      }
      if (parsed.data.team_agreement) setSelected(parsed.data.team_agreement);
      setModalOpen(false);
      notify(
        editingId ? "Agreement Updated" : "Draft Saved (Not Sent Yet)",
        editingId
          ? "Edited terms saved cleanly."
          : "Stays in Draft until you click 'Send to Member Dashboard'.",
        "success"
      );
      await refreshData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Network error saving agreement.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDispatch(agr: TeamAgreement) {
    setBusyId(agr.id);
    try {
      const res = await fetch("/api/team-agreements", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: agr.id, action: "dispatch" }),
      });
      const parsed = await parseApiResponse<{ team_agreement?: TeamAgreement }>(res);
      if (!parsed.ok) {
        notify("Dispatch Failed", parsed.error || "Could not dispatch agreement.", "error");
        return;
      }
      if (parsed.data.team_agreement) setSelected(parsed.data.team_agreement);
      notify(
        "Dispatched to Member Dashboard",
        `${agr.member_name} can now view & acknowledge ${agr.agreement_number}.`,
        "success",
        true
      );
      await refreshData();
    } finally {
      setBusyId(null);
    }
  }

  async function handleAcknowledge(agr: TeamAgreement) {
    setBusyId(agr.id);
    try {
      const res = await fetch("/api/team-agreements", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: agr.id, action: "acknowledge" }),
      });
      const parsed = await parseApiResponse<{ team_agreement?: TeamAgreement }>(res);
      if (!parsed.ok) {
        notify("Acknowledge Failed", parsed.error || "Could not record acknowledgment.", "error");
        return;
      }
      if (parsed.data.team_agreement) setSelected(parsed.data.team_agreement);
      notify(
        "Agreement Acknowledged",
        `Accepted ${agr.agreement_number}. Recorded with timestamp.`,
        "success",
        true
      );
      await refreshData();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(agr: TeamAgreement) {
    setBusyId(agr.id);
    try {
      const res = await fetch(`/api/team-agreements?id=${encodeURIComponent(agr.id)}`, {
        method: "DELETE",
      });
      const parsed = await parseApiResponse(res);
      if (!parsed.ok) {
        notify("Delete Failed", parsed.error || "Could not remove agreement.", "error");
        return;
      }
      if (selected?.id === agr.id) setSelected(null);
      notify("Agreement Removed", `${agr.agreement_number} deleted.`);
      await refreshData();
    } finally {
      setBusyId(null);
    }
  }

  async function handleDownloadPdf(agr: TeamAgreement) {
    setBusyId(agr.id);
    try {
      const res = await fetch(
        `/api/pdf?type=team_agreement&id=${encodeURIComponent(agr.id)}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        notify("PDF Download Failed", err.error || "Could not generate PDF.", "error");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${agr.agreement_number}-${agr.member_name.replace(/\s+/g, "-")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      notify("PDF Downloaded", `${agr.agreement_number} saved as .pdf`);
    } finally {
      setBusyId(null);
    }
  }

  if (mode === "member_dashboard") {
    return (
      <div className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-[#8B1E3F]" />
            <h2 className="text-sm font-extrabold text-[#6E142C]">
              My Official Team Agreements ({agreements.length})
            </h2>
          </div>
          <span className="text-[11px] font-semibold text-[#6B5A60]">
            Dispatched by Super Admin ({data?.settings.founder_name || "Tarun Singh"})
          </span>
        </div>

        {agreements.length === 0 ? (
          <p className="text-xs text-[#6B5A60]">
            No team agreements have been dispatched to your dashboard yet. Draft agreements stay hidden until Super Admin dispatches them.
          </p>
        ) : (
          <div className="space-y-4">
            {agreements.map((agr) => (
              <div
                key={agr.id}
                className="rounded-2xl border border-[#FDE2E7] bg-[#FFF8F9] p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-[#8B1E3F]">
                        {agr.agreement_number}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                          agr.status === "acknowledged"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-900"
                        }`}
                      >
                        {agr.status === "acknowledged" ? "Acknowledged" : "Sent • Action Required"}
                      </span>
                    </div>
                    <h3 className="text-sm font-extrabold text-[#1F171A] mt-1">{agr.title}</h3>
                    <p className="text-xs text-[#5E4A51]">
                      Effective: {agr.effective_date} • Sent:{" "}
                      {agr.sent_at ? formatIstRelativeAndExact(agr.sent_at) : "Recently"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === agr.id}
                      onClick={() => handleDownloadPdf(agr)}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#FDE2E7] hover:bg-[#FFF1F3] px-3.5 py-2 text-xs font-bold text-[#6E142C]"
                    >
                      <Download className="h-3.5 w-3.5 text-[#8B1E3F]" />
                      Download PDF
                    </button>
                    {agr.status === "sent" && (
                      <button
                        type="button"
                        disabled={busyId === agr.id}
                        onClick={() => handleAcknowledge(agr)}
                        className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-bold shadow"
                      >
                        {busyId === agr.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        Acknowledge Terms
                      </button>
                    )}
                  </div>
                </div>

                {agr.payout_notes && (
                  <div className="rounded-xl bg-white border border-[#FDE2E7] p-3 text-xs text-[#6E142C] font-semibold">
                    {agr.payout_notes}
                  </div>
                )}

                {agr.clauses && agr.clauses.length > 0 && (
                  <ul className="list-disc pl-5 space-y-1 text-xs text-[#1F171A]">
                    {agr.clauses.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                )}

                <details className="rounded-xl bg-white border border-[#FDE2E7] p-3 text-xs">
                  <summary className="cursor-pointer font-bold text-[#8B1E3F]">
                    Read Full Binding Terms &amp; Signature Record
                  </summary>
                  <p className="mt-2 whitespace-pre-wrap text-[#4A3B40] leading-relaxed">
                    {agr.terms}
                  </p>
                  <div className="mt-3 pt-3 border-t border-[#FDE2E7] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <Image
                        src="/images/signature.webp"
                        alt="Tarun Singh Signature"
                        width={96}
                        height={34}
                        className="h-8 w-auto object-contain"
                      />
                      <span className="text-[11px] font-bold text-[#6E142C]">
                        Authorized by {data?.settings.founder_name || "Tarun Singh"}
                      </span>
                    </div>
                    {agr.acknowledged_at && (
                      <span className="text-[11px] font-bold text-emerald-700">
                        Acknowledged: {formatIstRelativeAndExact(agr.acknowledged_at)}
                      </span>
                    )}
                  </div>
                </details>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Super Admin Quick Role Template Strip */}
      {isSuperAdmin && (
        <div className="glass-card rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-extrabold text-[#6E142C]">
                Team Member Agreements (Explicit Dispatch Gate)
              </h2>
              <p className="text-xs text-[#6B5A60]">
                Every agreement saves in <strong>Draft</strong> first. Edit clauses/payout notes, then click <strong>Send to Member Dashboard</strong> when ready.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openNewForMember("krishna-lodhi")}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
            >
              <Plus className="h-4 w-4" />
              New Team Draft
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {TEAM_ROSTER.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => openNewForMember(m.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] hover:border-[#8B1E3F] px-3 py-1.5 text-xs font-bold text-[#6E142C]"
              >
                <Plus className="h-3.5 w-3.5 text-[#8B1E3F]" />
                {m.name} ({m.designation.split(" ")[0]})
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left List */}
        <div className="lg:col-span-4 space-y-3">
          {agreements.length === 0 ? (
            <div className="glass-card rounded-2xl p-6 text-center text-xs text-[#6B5A60]">
              No team agreements yet. Pick a team member template above to create a Draft.
            </div>
          ) : (
            agreements.map((agr) => (
              <div
                key={agr.id}
                onClick={() => setSelected(agr)}
                className={`cursor-pointer rounded-2xl p-4 border transition-all ${
                  selected?.id === agr.id
                    ? "bg-[#FFF1F3] border-[#8B1E3F] shadow-md"
                    : "glass-card hover:bg-[#FFF1F3]/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-extrabold text-[#8B1E3F]">
                    {agr.agreement_number}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase ${
                      agr.status === "acknowledged"
                        ? "bg-emerald-100 text-emerald-800"
                        : agr.status === "sent"
                          ? "bg-amber-100 text-amber-900"
                          : "bg-slate-200 text-slate-800"
                    }`}
                  >
                    {agr.status}
                  </span>
                </div>
                <p className="text-sm font-bold text-[#1F171A] mt-1">{agr.member_name}</p>
                <p className="text-xs text-[#6B5A60] truncate">{agr.title}</p>
                {agr.pdf_emailed_at && (
                  <p className="text-[10px] font-semibold text-emerald-700 mt-1">
                    PDF Emailed: {formatIstRelativeAndExact(agr.pdf_emailed_at)}
                  </p>
                )}
              </div>
            ))
          )}
        </div>

        {/* Right Preview & Action Toolbar */}
        <div className="lg:col-span-8 space-y-3">
          {selected && (
            <>
              <div className="no-print glass-card rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => openEditAgreement(selected)}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-[#FFF1F3] border border-[#FDE2E7] hover:bg-[#FDE2E7] px-3.5 py-2 text-xs font-bold text-[#6E142C]"
                    >
                      <Edit3 className="h-3.5 w-3.5 text-[#8B1E3F]" />
                      Edit Terms
                    </button>
                  )}

                  {isSuperAdmin && selected.status === "draft" && (
                    <button
                      type="button"
                      disabled={busyId === selected.id}
                      onClick={() => handleDispatch(selected)}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-bold shadow"
                    >
                      {busyId === selected.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Send to Member Dashboard
                    </button>
                  )}

                  {isSuperAdmin && selected.status !== "draft" && (
                    <button
                      type="button"
                      onClick={() => setEmailModalAgr(selected)}
                      className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-3.5 py-2 text-xs font-bold shadow"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Email PDF + Greeting
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busyId === selected.id}
                    onClick={() => handleDownloadPdf(selected)}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3.5 py-2 text-xs font-bold shadow"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download PDF
                  </button>
                  {isSuperAdmin && (
                    <button
                      type="button"
                      disabled={busyId === selected.id}
                      onClick={() => handleDelete(selected)}
                      className="min-h-[42px] inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-2 text-xs font-bold text-rose-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="print-only-area bg-white rounded-3xl border-2 border-[#FDE2E7] shadow-xl overflow-hidden">
                <div className="bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white p-6 sm:p-7 flex flex-wrap justify-between gap-4">
                  <div>
                    <p className="text-xl font-extrabold tracking-tight">
                      {data?.settings.company_name || "TK Web Solutions"}
                    </p>
                    <p className="text-xs text-[#FDE2E7] mt-1">
                      {data?.settings.company_address}
                    </p>
                    <p className="text-xs text-[#FDE2E7]">
                      {selected.member_email} • Effective: {selected.effective_date}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase">
                      TEAM AGREEMENT ({selected.status.toUpperCase()})
                    </span>
                    <p className="text-lg font-mono font-extrabold mt-2">
                      {selected.agreement_number}
                    </p>
                    {selected.sent_at && (
                      <p className="text-[11px] text-[#FDE2E7]">
                        Dispatched: {selected.sent_at.slice(0, 10)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="p-6 sm:p-7 space-y-5 text-xs text-[#1F171A]">
                  <div className="rounded-2xl bg-[#FFF1F3] border border-[#FDE2E7] p-4">
                    <p className="text-base font-extrabold text-[#6E142C]">{selected.title}</p>
                    <p className="mt-1">
                      Member: <strong>{selected.member_name}</strong> ({selected.member_role_label}) •{" "}
                      <span className="font-mono">{selected.member_email}</span>
                    </p>
                  </div>

                  {selected.payout_notes && (
                    <div>
                      <p className="font-bold uppercase text-[#8B1E3F] mb-1">
                        Compensation &amp; Agency-First Settlement Policy
                      </p>
                      <p className="rounded-xl border border-[#FDE2E7] bg-[#FFF8F9] p-3 font-semibold text-[#6E142C]">
                        {selected.payout_notes}
                      </p>
                    </div>
                  )}

                  {selected.clauses && selected.clauses.length > 0 && (
                    <div>
                      <p className="font-bold uppercase text-[#8B1E3F] mb-2">
                        Role Responsibilities
                      </p>
                      <ul className="list-disc pl-5 space-y-1">
                        {selected.clauses.map((c, idx) => (
                          <li key={idx}>{c}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div>
                    <p className="font-bold uppercase text-[#8B1E3F] mb-1">
                      Binding Governance Terms
                    </p>
                    <p className="leading-relaxed text-[#4A3B40] whitespace-pre-wrap">
                      {selected.terms}
                    </p>
                  </div>

                  <div className="pt-6 border-t border-[#FDE2E7] flex flex-wrap items-end justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div>
                        <Image
                          src="/images/signature.webp"
                          alt="Tarun Singh Signature"
                          width={120}
                          height={42}
                          className="h-10 w-auto object-contain mb-1"
                        />
                        <p className="text-sm font-extrabold text-[#6E142C]">
                          {data?.settings.founder_name || "Tarun Singh"}
                        </p>
                        <p className="text-[10px] font-bold uppercase text-[#6B5A60] border-t border-[#FDE2E7] pt-1">
                          For {data?.settings.company_name || "TK Web Solutions"}
                        </p>
                      </div>
                      <svg width="68" height="68" viewBox="0 0 100 100" className="shrink-0">
                        <circle cx="50" cy="50" r="44" fill="#FFFFFF" stroke="#8B1E3F" strokeWidth="2.5" />
                        <circle cx="50" cy="50" r="38" fill="none" stroke="#8B1E3F" strokeWidth="1" strokeDasharray="3 2" />
                        <circle cx="50" cy="50" r="24" fill="#FFF1F3" stroke="#8B1E3F" strokeWidth="1.5" />
                        <text x="50" y="21" textAnchor="middle" fill="#8B1E3F" fontSize="6.5" fontWeight="800" letterSpacing="1">TK WEB SOLUTIONS</text>
                        <text x="50" y="51" textAnchor="middle" fill="#6E142C" fontSize="14" fontWeight="900">TK</text>
                        <text x="50" y="61" textAnchor="middle" fill="#8B1E3F" fontSize="6.5" fontWeight="800">VERIFIED</text>
                        <text x="50" y="84" textAnchor="middle" fill="#8B1E3F" fontSize="6" fontWeight="800" letterSpacing="0.8">BHARATPUR • RJ</text>
                      </svg>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-bold text-[#1F171A]">{selected.member_name}</p>
                      <p className="text-[10px] font-bold uppercase text-[#6B5A60] border-t border-[#FDE2E7] pt-1">
                        {selected.acknowledged_at
                          ? `Acknowledged: ${selected.acknowledged_at.slice(0, 10)}`
                          : "Team Member Acceptance"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create / Edit Draft Modal */}
      {modalOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4 overflow-y-auto">
          <form
            noValidate
            onSubmit={handleSaveForm}
            className="w-full max-w-2xl bg-white rounded-3xl p-5 sm:p-6 shadow-2xl border border-[#FDE2E7] space-y-3 my-8 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#6E142C]">
                {editingId ? "Edit Team Agreement Draft / Terms" : "New Team Member Agreement (Draft)"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl p-1.5 text-[#6B5A60] hover:bg-[#FFF1F3]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Team Member
                </label>
                <select
                  disabled={Boolean(editingId)}
                  value={form.member_id}
                  onChange={(e) => {
                    const tpl = getTeamAgreementTemplate(e.target.value);
                    setForm((f) => ({
                      ...f,
                      member_id: tpl.memberId,
                      member_name: tpl.memberName,
                      member_email: tpl.memberEmail,
                      member_role_label: tpl.roleLabel,
                      title: tpl.title,
                      payout_notes: tpl.payoutNotes,
                      clauses_text: tpl.clauses.join("\n"),
                      terms: tpl.terms,
                    }));
                  }}
                  className="w-full min-h-[42px] rounded-xl border border-[#FDE2E7] bg-white px-3 py-2 text-sm font-semibold disabled:opacity-70"
                >
                  {TEAM_ROSTER.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.designation})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                  Effective Date
                </label>
                <input
                  type="date"
                  value={form.effective_date}
                  onChange={(e) => setForm((f) => ({ ...f, effective_date: e.target.value }))}
                  className="w-full min-h-[42px] rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Agreement Title
              </label>
              <input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                className="w-full min-h-[42px] rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Payout &amp; Role Compensation Notes
              </label>
              <textarea
                rows={2}
                value={form.payout_notes}
                onChange={(e) => setForm((f) => ({ ...f, payout_notes: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Role Responsibilities (One per line)
              </label>
              <textarea
                rows={3}
                value={form.clauses_text}
                onChange={(e) => setForm((f) => ({ ...f, clauses_text: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-[#4A3B40] mb-1">
                Binding Terms (Confidentiality, IP, Agency-First Settlement, Petrol Policy, Notice)
              </label>
              <textarea
                rows={6}
                value={form.terms}
                onChange={(e) => setForm((f) => ({ ...f, terms: e.target.value }))}
                className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-xs leading-relaxed"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setModalOpen(false)}
                className="min-h-[42px] rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] text-white px-5 py-2 text-xs font-bold disabled:opacity-60"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {editingId ? "Save Changes" : "Save as Draft"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Email Team PDF + Greeting Modal */}
      {emailModalAgr && (
        <SendPdfEmailModal
          docType="team_agreement"
          docId={emailModalAgr.id}
          docNumber={emailModalAgr.agreement_number}
          pdfFilename={`${emailModalAgr.agreement_number}-${emailModalAgr.member_name.replace(/\s+/g, "-")}.pdf`}
          defaultToEmail={emailModalAgr.member_email}
          defaultGreeting={`Namaste ${emailModalAgr.member_name} ji,`}
          defaultSubject={`Official Team Agreement ${emailModalAgr.agreement_number} — ${emailModalAgr.member_name} | TK Web Solutions`}
          defaultMessageBody={`Please find attached your official TK Web Solutions Team Member Agreement (${emailModalAgr.agreement_number}) effective ${emailModalAgr.effective_date}.\n\nKindly review the confidentiality, Agency-First payout policy, IP, and operational guidelines inside the attached PDF, and click Acknowledge inside your Vault Team Dashboard.`}
          onClose={() => setEmailModalAgr(null)}
          onSuccess={async ({ to }) => {
            notify("Team Agreement PDF Emailed", `Attached PDF delivered to ${to}.`, "success", true);
            await refreshData();
          }}
        />
      )}
    </div>
  );
}
