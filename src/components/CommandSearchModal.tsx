"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CheckSquare,
  FileText,
  Globe,
  Inbox,
  Megaphone,
  Search,
  Wallet,
  X,
} from "lucide-react";
import { useVault } from "./VaultProvider";

interface SearchHit {
  id: string;
  category: string;
  title: string;
  subtitle: string;
  href: string;
  badge?: string;
}

export function CommandSearchModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { data } = useVault();
  const router = useRouter();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const results = useMemo<SearchHit[]>(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const hits: SearchHit[] = [];

    data.properties.forEach((p) => {
      hits.push({
        id: `prop-${p.id}`,
        category: "TapServe",
        title: p.name,
        subtitle: `${p.property_code} • ${p.city} • ${p.commission_rate}%`,
        href: "/tapserve",
        badge: p.status.toUpperCase(),
      });
    });

    data.webcraft_clients.forEach((w) => {
      hits.push({
        id: `wc-${w.id}`,
        category: "WebCraft",
        title: w.business_name,
        subtitle: `${w.domain} • ${w.client_name}`,
        href: "/webcraft",
        badge: w.hosting_status.replace("_", " ").toUpperCase(),
      });
    });

    data.brandboost_clients.forEach((b) => {
      hits.push({
        id: `bb-${b.id}`,
        category: "BrandBoost",
        title: b.business_name,
        subtitle: `${b.client_name} • ${b.reels_delivered}/${b.reels_committed} reels • ROAS ${b.roas}x`,
        href: "/brandboost",
        badge: b.status.toUpperCase(),
      });
    });

    data.invoices.forEach((inv) => {
      hits.push({
        id: `inv-${inv.id}`,
        category: "Invoices",
        title: `${inv.invoice_number} — ${inv.business_name}`,
        subtitle: `₹${inv.total_amount.toLocaleString("en-IN")} • ${inv.vertical.toUpperCase()}`,
        href: "/billing",
        badge: inv.payment_status.toUpperCase(),
      });
    });

    data.agreements.forEach((agr) => {
      hits.push({
        id: `agr-${agr.id}`,
        category: "Agreements",
        title: `${agr.agreement_number} — ${agr.business_name}`,
        subtitle: agr.title,
        href: "/billing",
        badge: agr.status.toUpperCase(),
      });
    });

    data.inbox_messages.forEach((msg) => {
      hits.push({
        id: `msg-${msg.id}`,
        category: "Inbox",
        title: `${msg.sender_name}: ${msg.subject}`,
        subtitle: `${msg.channel.toUpperCase()} • ${msg.sender_handle}`,
        href: "/inbox",
        badge: msg.is_read ? "READ" : "UNREAD",
      });
    });

    data.team_tasks.forEach((task) => {
      hits.push({
        id: `task-${task.id}`,
        category: "Team",
        title: task.title,
        subtitle: `${task.assignee} • Due ${task.due_date}`,
        href: "/team",
        badge: task.needs_approval ? "NEEDS APPROVAL" : task.status.toUpperCase(),
      });
    });

    (data.cashbook_entries || []).forEach((entry) => {
      hits.push({
        id: `cb-${entry.id}`,
        category: "Cashbook",
        title: `${entry.entry_type === "income" ? "+" : "-"}₹${Number(entry.amount).toLocaleString("en-IN")} — ${entry.party_name}`,
        subtitle: `${entry.category} • ${entry.vertical.toUpperCase()} • ${entry.entry_date}`,
        href: "/finance",
        badge: entry.entry_type.toUpperCase(),
      });
    });

    if (!q) return hits.slice(0, 12);
    return hits
      .filter(
        (h) =>
          h.title.toLowerCase().includes(q) ||
          h.subtitle.toLowerCase().includes(q) ||
          h.category.toLowerCase().includes(q)
      )
      .slice(0, 16);
  }, [data, query]);

  if (!open) return null;

  const iconFor = (cat: string) => {
    switch (cat) {
      case "TapServe":
        return <Building2 className="h-4 w-4 text-[#8B1E3F]" />;
      case "WebCraft":
        return <Globe className="h-4 w-4 text-[#8B1E3F]" />;
      case "BrandBoost":
        return <Megaphone className="h-4 w-4 text-[#8B1E3F]" />;
      case "Inbox":
        return <Inbox className="h-4 w-4 text-[#8B1E3F]" />;
      case "Team":
        return <CheckSquare className="h-4 w-4 text-[#8B1E3F]" />;
      case "Cashbook":
        return <Wallet className="h-4 w-4 text-[#8B1E3F]" />;
      default:
        return <FileText className="h-4 w-4 text-[#8B1E3F]" />;
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-start justify-center bg-[#1F171A]/35 backdrop-blur-sm pt-20 px-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-3xl bg-white/95 backdrop-blur-2xl border border-[#FDE2E7] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-5 py-4 border-b border-[#FFF1F3]">
          <Search className="h-5 w-5 text-[#8B1E3F]" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search TapServe hotels, WebCraft/BrandBoost clients, invoices, tasks..."
            className="w-full bg-transparent text-sm text-[#1F171A] placeholder:text-[#9A858C] focus:outline-none"
          />
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#6B5A60] hover:bg-[#FFF1F3] hover:text-[#8B1E3F]"
            aria-label="Close search"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto divide-y divide-[#FFF1F3]">
          {results.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#6B5A60]">
              No matching records found in TK Vault.
            </div>
          ) : (
            results.map((hit) => (
              <button
                key={hit.id}
                onClick={() => {
                  router.push(hit.href);
                  onClose();
                }}
                className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-[#FFF1F3]/70 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-9 w-9 rounded-xl bg-[#FFF1F3] flex items-center justify-center shrink-0">
                    {iconFor(hit.category)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1F171A] truncate">{hit.title}</p>
                    <p className="text-xs text-[#6B5A60] truncate">
                      <span className="font-semibold text-[#8B1E3F]">{hit.category}</span> •{" "}
                      {hit.subtitle}
                    </p>
                  </div>
                </div>
                {hit.badge && (
                  <span className="shrink-0 rounded-full bg-[#FFF1F3] border border-[#FDE2E7] px-2.5 py-0.5 text-[10px] font-bold text-[#8B1E3F]">
                    {hit.badge}
                  </span>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
