"use client";

import React, { useState } from "react";
import { Bot, Send, Sparkles, X } from "lucide-react";

interface AiMessage {
  role: "user" | "assistant";
  text: string;
  provider?: string;
}

const SUGGESTED_PROMPTS = [
  "Which TapServe hotel has the highest pending commission?",
  "Total revenue this month?",
  "Which BrandBoost client needs reels?",
  "Any pending team approvals or unpaid invoices?",
];

export function AskAiDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<AiMessage[]>([
    {
      role: "assistant",
      text: "Namaste Tarun! Ask me anything about TapServe commissions, WebCraft renewals, BrandBoost reels/ROAS, pending approvals, or revenue.",
    },
  ]);

  if (!open) return null;

  async function submitQuestion(text: string) {
    const clean = text.trim();
    if (!clean || loading) return;
    setMessages((prev) => [...prev, { role: "user", text: clean }]);
    setQuestion("");
    setLoading(true);
    try {
      const res = await fetch("/api/ai/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: clean }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", text: json.error || "Failed to analyze live metrics." },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", text: json.answer, provider: json.provider },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: "Network error reaching /api/ai/ask." },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end bg-[#1F171A]/30 backdrop-blur-sm">
      <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-[#FDE2E7] flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-r from-[#8B1E3F] to-[#6E142C] text-white">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-white/15 flex items-center justify-center">
              <Sparkles className="h-5 w-5 text-[#FDE2E7]" />
            </div>
            <div>
              <h2 className="text-sm font-bold">TK Vault AI Assistant</h2>
              <p className="text-[11px] text-[#FDE2E7]">Live Database Intelligence</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-xl p-1.5 hover:bg-white/15 transition-colors"
            aria-label="Close AI Drawer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="px-4 py-3 bg-[#FFF1F3] border-b border-[#FDE2E7] flex flex-wrap gap-1.5">
          {SUGGESTED_PROMPTS.map((p) => (
            <button
              key={p}
              onClick={() => submitQuestion(p)}
              className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white border border-[#FDE2E7] text-[#6E142C] hover:bg-[#FDE2E7]/60 transition-colors text-left"
            >
              {p}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === "user"
                    ? "bg-[#8B1E3F] text-white"
                    : "bg-[#FFF1F3] text-[#1F171A] border border-[#FDE2E7]"
                }`}
              >
                {m.role === "assistant" && (
                  <div className="flex items-center gap-1.5 mb-1 text-[10px] font-bold uppercase tracking-wider text-[#8B1E3F]">
                    <Bot className="h-3.5 w-3.5" />
                    <span>{m.provider === "gemini" ? "Gemini Live" : "Vault Analytics"}</span>
                  </div>
                )}
                {m.text}
              </div>
            </div>
          ))}
          {loading && (
            <div className="text-xs text-[#6B5A60] italic px-2">Analyzing live TK Vault metrics...</div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(question);
          }}
          className="p-4 border-t border-[#FDE2E7] flex items-center gap-2 bg-white"
        >
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about hotels, revenue, reels, approvals..."
            className="flex-1 rounded-xl border border-[#FDE2E7] bg-[#FFF1F3]/50 px-3.5 py-2.5 text-sm text-[#1F171A] focus:outline-none focus:border-[#8B1E3F]"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="rounded-xl bg-[#8B1E3F] hover:bg-[#6E142C] disabled:opacity-50 text-white p-2.5 transition-colors"
            aria-label="Send AI query"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
