"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { CheckCircle2, Inbox, Mail, MailCheck, MessageCircle, Plus, Star, Webhook } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { useVault } from "@/components/VaultProvider";
import { formatIstRelativeAndExact } from "@/lib/istTime";
import { InboxChannel, InboxMessage } from "@/types/vault";

const TABS: Array<{ id: "all" | InboxChannel; label: string }> = [
  { id: "all", label: "All" },
  { id: "gmail", label: "Gmail" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "instagram", label: "Instagram" },
  { id: "website_lead", label: "Website Leads" },
];

export default function UnifiedInboxPage() {
  const { data, loading, refreshData, notify } = useVault();
  const [channelTab, setChannelTab] = useState<"all" | InboxChannel>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [reviewServiceTag, setReviewServiceTag] = useState("WebCraft");
  const [sendingReview, setSendingReview] = useState<"whatsapp" | "email" | null>(null);

  async function handleSendLeadReview(channel: "whatsapp" | "email") {
    if (!activeMessage) return;
    setSendingReview(channel);
    try {
      const res = await fetch("/api/reviews/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: activeMessage.sender_name,
          contact_target: activeMessage.sender_handle,
          channel,
          service_tag: reviewServiceTag,
          source_type: "inbox",
          source_id: activeMessage.id,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        notify("Review Send Failed", json.error || "Check contact or GOOGLE_REVIEW_URL.", "error");
        return;
      }
      if (channel === "whatsapp" && json.waUrl) {
        window.open(json.waUrl, "_blank", "noopener,noreferrer");
      }
      notify(
        "Google Review Dispatched",
        `${reviewServiceTag} review logged for ${activeMessage.sender_name}.`,
        "success",
        true
      );
      await refreshData();
    } catch {
      notify("Network Error", "Could not reach /api/reviews/send", "error");
    } finally {
      setSendingReview(null);
    }
  }
  const [leadForm, setLeadForm] = useState({
    channel: "website_lead" as InboxChannel,
    sender_name: "",
    sender_handle: "",
    subject: "",
    body: "",
    priority: "high" as InboxMessage["priority"],
  });

  const filtered = useMemo(() => {
    if (!data) return [];
    return data.inbox_messages.filter(
      (m) => channelTab === "all" || m.channel === channelTab
    );
  }, [data, channelTab]);

  const activeMessage = useMemo(() => {
    if (filtered.length === 0) return null;
    return filtered.find((m) => m.id === selectedId) || filtered[0];
  }, [filtered, selectedId]);

  async function updateMessage(id: string, patch: Partial<InboxMessage>) {
    const res = await fetch("/api/inbox", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    if (res.ok) {
      notify("Inbox Updated", "Message state saved.");
      await refreshData();
    }
  }

  async function handleIngestLead(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/webhooks/inbox", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(leadForm),
    });
    const json = await res.json();
    if (!res.ok) {
      notify("Ingest Failed", json.error || "Check input fields.", "error");
      return;
    }
    setAddModalOpen(false);
    setLeadForm({
      channel: "website_lead",
      sender_name: "",
      sender_handle: "",
      subject: "",
      body: "",
      priority: "high",
    });
    setSelectedId(json.message.id);
    notify("New Lead Received", `${json.message.sender_name} added to Inbox.`, "info", true);
    await refreshData();
  }

  return (
    <AppShell
      title="Unified Multi-Channel Inbox"
      subtitle="Gmail, WhatsApp, Instagram DMs & Website Leads with real-time webhook ingestion"
    >
      {loading || !data ? (
        <div className="glass-card rounded-2xl h-64 animate-pulse" />
      ) : (
        <div className="space-y-5">
          {/* Tabs + Webhook Trigger */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setChannelTab(t.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-all ${
                    channelTab === t.id
                      ? "bg-[#8B1E3F] text-white shadow"
                      : "bg-[#FFF1F3] text-[#6E142C] hover:bg-[#FDE2E7]"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/comms"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#F3C6D0] hover:bg-[#FFF1F3] text-[#6E142C] px-3.5 py-2 text-xs font-bold"
              >
                <MailCheck className="h-3.5 w-3.5 text-[#8B1E3F]" />
                Outbox &amp; Founder Mail
              </Link>
              <button
                onClick={() => setAddModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white px-4 py-2 text-xs font-bold shadow"
              >
                <Plus className="h-4 w-4" />
                Log / Test Webhook Lead
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Message List */}
            <div className="lg:col-span-5 space-y-2.5">
              {filtered.map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    setSelectedId(m.id);
                    setNoteDraft(m.reply_notes || "");
                  }}
                  className={`w-full text-left rounded-2xl p-4 border transition-all ${
                    activeMessage?.id === m.id
                      ? "bg-[#FFF1F3] border-[#8B1E3F]"
                      : m.is_read
                        ? "glass-card opacity-85"
                        : "glass-card border-[#8B1E3F]/30"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-white border border-[#FDE2E7] text-[#8B1E3F]">
                      {m.channel.replace("_", " ")}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {!m.is_read && <span className="h-2 w-2 rounded-full bg-[#8B1E3F]" />}
                      <span className="text-[10px] font-bold uppercase text-[#6B5A60]">
                        {m.priority}
                      </span>
                    </div>
                  </div>
                  <p className="text-sm font-bold text-[#1F171A] mt-1.5 truncate">
                    {m.sender_name}
                  </p>
                  <p className="text-xs font-semibold text-[#6E142C] truncate">{m.subject}</p>
                  <p className="text-xs text-[#6B5A60] truncate mt-0.5">{m.preview}</p>
                  <p className="text-[10px] font-semibold text-[#8B1E3F] mt-1">
                    {formatIstRelativeAndExact(m.created_at)}
                  </p>
                </button>
              ))}
              {filtered.length === 0 && (
                <div className="glass-card rounded-2xl p-8 text-center text-xs text-[#6B5A60]">
                  <Inbox className="h-8 w-8 mx-auto text-[#8B1E3F] mb-2" />
                  No messages in this channel.
                </div>
              )}
            </div>

            {/* Detail Pane */}
            <div className="lg:col-span-7 space-y-4">
              {activeMessage && (
                <div className="glass-card rounded-2xl p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#FFF1F3] pb-4">
                    <div>
                      <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-[#FFF1F3] text-[#8B1E3F]">
                        {activeMessage.channel.replace("_", " ")} • {activeMessage.sender_handle}
                      </span>
                      <h2 className="text-lg font-extrabold text-[#1F171A] mt-2">
                        {activeMessage.subject}
                      </h2>
                      <p className="text-xs text-[#6B5A60]">
                        From: <strong>{activeMessage.sender_name}</strong> •{" "}
                        <span className="text-[#8B1E3F] font-semibold">
                          {formatIstRelativeAndExact(activeMessage.created_at)}
                        </span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() =>
                          updateMessage(activeMessage.id, { is_read: !activeMessage.is_read })
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-[#FFF1F3] px-3 py-1.5 text-xs font-bold text-[#8B1E3F]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {activeMessage.is_read ? "Mark Unread" : "Mark Read"}
                      </button>
                      <select
                        value={activeMessage.status}
                        onChange={(e) =>
                          updateMessage(activeMessage.id, {
                            status: e.target.value as InboxMessage["status"],
                          })
                        }
                        className="rounded-xl border border-[#FDE2E7] bg-white px-2.5 py-1.5 text-xs font-bold"
                      >
                        <option value="open">Open</option>
                        <option value="replied">Replied</option>
                        <option value="archived">Archived</option>
                      </select>
                    </div>
                  </div>

                  <p className="text-sm leading-relaxed text-[#1F171A] whitespace-pre-wrap">
                    {activeMessage.body}
                  </p>

                  {/* Readymade Google Review Sender */}
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                        <Star className="h-4 w-4 text-amber-600" />
                        Send Service-Aware Google Review Link
                      </p>
                      {activeMessage.google_review_sent_at && (
                        <span className="rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 text-[10px] font-bold">
                          Sent ({activeMessage.review_service_tag || "Service"}) •{" "}
                          {formatIstRelativeAndExact(activeMessage.google_review_sent_at)}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={reviewServiceTag}
                        onChange={(e) => setReviewServiceTag(e.target.value)}
                        className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-bold text-[#1F171A]"
                      >
                        <option value="WebCraft">WebCraft (Website / App)</option>
                        <option value="BrandBoost">BrandBoost (Reels / Meta Ads)</option>
                        <option value="TapServe">TapServe (Hospitality QR)</option>
                        <option value={activeMessage.subject || "Custom Digital Service"}>
                          Custom ({activeMessage.subject || "Lead Subject"})
                        </option>
                      </select>
                      <button
                        type="button"
                        disabled={sendingReview !== null}
                        onClick={() => handleSendLeadReview("whatsapp")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        {sendingReview === "whatsapp" ? "Preparing..." : "Send Google Review (WA)"}
                      </button>
                      <button
                        type="button"
                        disabled={sendingReview !== null}
                        onClick={() => handleSendLeadReview("email")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        {sendingReview === "email" ? "Sending..." : "Send Google Review (Mail)"}
                      </button>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#FFF1F3] space-y-2">
                    <label className="text-xs font-bold text-[#6E142C]">
                      Founder Reply / Follow-up Notes
                    </label>
                    <textarea
                      rows={3}
                      value={noteDraft || activeMessage.reply_notes}
                      onChange={(e) => setNoteDraft(e.target.value)}
                      placeholder="Add internal follow-up notes or reply draft..."
                      className="w-full rounded-xl border border-[#FDE2E7] bg-white p-3 text-xs"
                    />
                    <button
                      onClick={() =>
                        updateMessage(activeMessage.id, {
                          reply_notes: noteDraft || activeMessage.reply_notes,
                          status: "replied",
                          is_read: true,
                        })
                      }
                      className="rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] text-white px-4 py-2 text-xs font-bold"
                    >
                      Save Note & Mark Replied
                    </button>
                  </div>
                </div>
              )}

              <div className="glass-pink rounded-2xl p-4 text-xs text-[#4A3B40] flex items-start gap-3">
                <Webhook className="h-5 w-5 text-[#8B1E3F] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-[#6E142C]">
                    Ready Webhook Endpoint: <code>POST /api/webhooks/inbox</code>
                  </p>
                  <p className="mt-0.5">
                    Connect Meta Lead Ads, WhatsApp Cloud API, Google Apps Script (Gmail), or n8n by sending JSON with header <code>x-tk-webhook-secret</code>.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F171A]/35 backdrop-blur-sm p-4">
          <form
            onSubmit={handleIngestLead}
            className="w-full max-w-md bg-white rounded-3xl p-6 shadow-2xl border border-[#FDE2E7] space-y-3"
          >
            <h3 className="text-base font-extrabold text-[#6E142C]">
              Ingest Lead / Test Webhook
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <select
                value={leadForm.channel}
                onChange={(e) =>
                  setLeadForm((f) => ({ ...f, channel: e.target.value as InboxChannel }))
                }
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              >
                <option value="website_lead">Website Lead</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="instagram">Instagram</option>
                <option value="gmail">Gmail</option>
              </select>
              <select
                value={leadForm.priority}
                onChange={(e) =>
                  setLeadForm((f) => ({
                    ...f,
                    priority: e.target.value as InboxMessage["priority"],
                  }))
                }
                className="rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
              >
                <option value="urgent">Urgent</option>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </select>
            </div>
            <input
              required
              placeholder="Sender Name"
              value={leadForm.sender_name}
              onChange={(e) => setLeadForm((f) => ({ ...f, sender_name: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Phone / Email / @handle"
              value={leadForm.sender_handle}
              onChange={(e) => setLeadForm((f) => ({ ...f, sender_handle: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <input
              required
              placeholder="Subject"
              value={leadForm.subject}
              onChange={(e) => setLeadForm((f) => ({ ...f, subject: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <textarea
              required
              rows={3}
              placeholder="Full message body..."
              value={leadForm.body}
              onChange={(e) => setLeadForm((f) => ({ ...f, body: e.target.value }))}
              className="w-full rounded-xl border border-[#FDE2E7] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-xl px-4 py-2 text-xs font-bold text-[#6B5A60]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#8B1E3F] text-white px-4 py-2 text-xs font-bold"
              >
                Dispatch to Inbox
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
