import { VaultDatabase } from "@/types/vault";

function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

export function buildLiveMetricsContext(db: VaultDatabase) {
  const tapserveSettled = db.tapserve_ledger
    .filter((l) => l.status === "settled")
    .reduce((sum, l) => sum + Number(l.commission_amount), 0);
  const tapservePending = db.tapserve_ledger
    .filter((l) => l.status === "unpaid")
    .reduce((sum, l) => sum + Number(l.commission_amount), 0);

  const webcraftPaid = db.webcraft_clients.reduce((sum, c) => sum + Number(c.paid_amount), 0);
  const webcraftDue = db.webcraft_clients.reduce(
    (sum, c) => sum + Math.max(0, Number(c.project_value) - Number(c.paid_amount)),
    0
  );

  const brandboostRetainer = db.brandboost_clients
    .filter((c) => c.status === "active")
    .reduce((sum, c) => sum + Number(c.monthly_retainer), 0);
  const metaAdSpend = db.brandboost_clients.reduce((sum, c) => sum + Number(c.meta_ad_spend), 0);
  const googleAdSpend = db.brandboost_clients.reduce((sum, c) => sum + Number(c.google_ad_spend), 0);

  const pendingByProperty = db.properties.map((p) => {
    const unpaid = db.tapserve_ledger
      .filter((l) => l.property_id === p.id && l.status === "unpaid")
      .reduce((sum, l) => sum + Number(l.commission_amount), 0);
    return {
      name: p.name,
      city: p.city,
      property_code: p.property_code,
      status: p.status,
      commission_rate: p.commission_rate,
      pending_commission: unpaid,
    };
  });

  const reelsBehind = db.brandboost_clients.map((c) => ({
    business_name: c.business_name,
    reels_delivered: c.reels_delivered,
    reels_committed: c.reels_committed,
    remaining_reels: Math.max(0, c.reels_committed - c.reels_delivered),
    roas: c.roas,
  }));

  const pendingApprovals = db.team_tasks.filter((t) => t.needs_approval && !t.approved_at);
  const unreadInbox = db.inbox_messages.filter((m) => !m.is_read);
  const unpaidInvoices = db.invoices.filter((i) => i.payment_status !== "paid");

  return {
    tapserveSettled,
    tapservePending,
    webcraftPaid,
    webcraftDue,
    brandboostRetainer,
    metaAdSpend,
    googleAdSpend,
    totalRevenueRecognized: tapserveSettled + webcraftPaid + brandboostRetainer,
    pendingByProperty,
    reelsBehind,
    pendingApprovals,
    unreadInbox,
    unpaidInvoices,
  };
}

export function generateFallbackAiAnswer(question: string, db: VaultDatabase): string {
  const q = question.toLowerCase();
  const m = buildLiveMetricsContext(db);

  if (q.includes("highest") || q.includes("pending") || q.includes("tapserve") || q.includes("hotel")) {
    const sorted = [...m.pendingByProperty].sort((a, b) => b.pending_commission - a.pending_commission);
    const top = sorted[0];
    if (!top) return "No TapServe properties are currently onboarded.";
    const lines = sorted
      .slice(0, 4)
      .map(
        (p) =>
          `• ${p.name} (${p.property_code}, ${p.commission_rate}%): ${formatINR(p.pending_commission)} pending [${p.status.toUpperCase()}]`
      )
      .join("\n");
    return `Highest pending TapServe commission is **${top.name}** with **${formatINR(top.pending_commission)}** unpaid.\n\nTotal pending across TapServe: **${formatINR(m.tapservePending)}**\n\nBreakdown:\n${lines}`;
  }

  if (q.includes("reel") || q.includes("brandboost") || q.includes("roas") || q.includes("ad")) {
    const sortedReels = [...m.reelsBehind].sort((a, b) => b.remaining_reels - a.remaining_reels);
    const top = sortedReels[0];
    const lines = sortedReels
      .map(
        (c) =>
          `• ${c.business_name}: ${c.reels_delivered}/${c.reels_committed} reels (${c.remaining_reels} left) | ROAS ${c.roas}x`
      )
      .join("\n");
    return `${
      top && top.remaining_reels > 0
        ? `**${top.business_name}** needs the most reels (${top.remaining_reels} remaining out of ${top.reels_committed}).`
        : "All BrandBoost clients are on track for monthly reel commitments."
    }\n\nTotal Ad Spend managed: **${formatINR(m.metaAdSpend + m.googleAdSpend)}** (Meta ${formatINR(m.metaAdSpend)} + Google ${formatINR(m.googleAdSpend)}).\n\n${lines}`;
  }

  if (q.includes("revenue") || q.includes("month") || q.includes("total") || q.includes("earn")) {
    return `**TK Web Solutions Revenue Snapshot:**\n• Total Recognized Revenue: **${formatINR(m.totalRevenueRecognized)}**\n• TapServe Settled Commission: **${formatINR(m.tapserveSettled)}** (plus **${formatINR(m.tapservePending)}** pending)\n• WebCraft Collected: **${formatINR(m.webcraftPaid)}** (**${formatINR(m.webcraftDue)}** milestone due)\n• BrandBoost Monthly Retainers: **${formatINR(m.brandboostRetainer)}**`;
  }

  if (q.includes("approval") || q.includes("team") || q.includes("task") || q.includes("inbox")) {
    return `**Operations Pulse:**\n• Pending Approvals: **${m.pendingApprovals.length}** (${m.pendingApprovals.map((t) => `${t.title} — ${t.assignee}`).join("; ") || "None"})\n• Unread Inbox Messages: **${m.unreadInbox.length}**\n• Unpaid/Overdue Invoices: **${m.unpaidInvoices.length}**`;
  }

  return `**TK Super Admin OS Live Summary:**\n• Recognized Revenue: **${formatINR(m.totalRevenueRecognized)}** | Pending TapServe: **${formatINR(m.tapservePending)}**\n• Active Properties: **${db.properties.filter((p) => p.status === "active").length}/${db.properties.length}** | WebCraft Clients: **${db.webcraft_clients.length}** | BrandBoost Clients: **${db.brandboost_clients.length}**\n• Managed Ad Spend: **${formatINR(m.metaAdSpend + m.googleAdSpend)}**\n• Attention Needed: **${m.unpaidInvoices.length}** unpaid invoices, **${m.pendingApprovals.length}** team approvals, **${m.unreadInbox.length}** unread messages.`;
}

export async function askFounderAi(question: string, db: VaultDatabase): Promise<{
  answer: string;
  provider: "gemini" | "vault-analytics";
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const metrics = buildLiveMetricsContext(db);

  if (!apiKey) {
    return {
      answer: generateFallbackAiAnswer(question, db),
      provider: "vault-analytics",
    };
  }

  try {
    const prompt = `You are TK AI, the confidential Founder's Executive Assistant for TK Web Solutions (Founder: Tarun Singh, Bharatpur, Rajasthan).
Answer concisely with exact INR (₹) figures from the live database metrics below. Do not invent numbers.

LIVE DATABASE SNAPSHOT:
${JSON.stringify({
  settings: {
    global_commission_rate: db.settings.global_commission_rate,
    default_upi_vpa: db.settings.default_upi_vpa,
  },
  summary: {
    totalRevenueRecognized: metrics.totalRevenueRecognized,
    tapserveSettled: metrics.tapserveSettled,
    tapservePending: metrics.tapservePending,
    webcraftPaid: metrics.webcraftPaid,
    webcraftDue: metrics.webcraftDue,
    brandboostRetainer: metrics.brandboostRetainer,
    metaAdSpend: metrics.metaAdSpend,
    googleAdSpend: metrics.googleAdSpend,
  },
  properties: metrics.pendingByProperty,
  brandboost_reels: metrics.reelsBehind,
  webcraft_clients: db.webcraft_clients.map((c) => ({
    business_name: c.business_name,
    domain: c.domain,
    project_value: c.project_value,
    paid_amount: c.paid_amount,
    renewal_date: c.renewal_date,
    hosting_status: c.hosting_status,
  })),
  unpaid_invoices: metrics.unpaidInvoices.map((i) => ({
    invoice_number: i.invoice_number,
    business_name: i.business_name,
    total_amount: i.total_amount,
    payment_status: i.payment_status,
    due_date: i.due_date,
  })),
  pending_approvals: metrics.pendingApprovals.map((t) => ({
    title: t.title,
    assignee: t.assignee,
    due_date: t.due_date,
  })),
  unread_inbox_count: metrics.unreadInbox.length,
})}

FOUNDER QUESTION: ${question}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 500 },
        }),
      }
    );

    if (!res.ok) {
      return {
        answer: generateFallbackAiAnswer(question, db),
        provider: "vault-analytics",
      };
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) {
      return {
        answer: generateFallbackAiAnswer(question, db),
        provider: "vault-analytics",
      };
    }

    return { answer: text, provider: "gemini" };
  } catch {
    return {
      answer: generateFallbackAiAnswer(question, db),
      provider: "vault-analytics",
    };
  }
}
