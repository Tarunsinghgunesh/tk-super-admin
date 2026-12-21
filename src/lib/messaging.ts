import {
  AppSettings,
  BrandBoostClient,
  Invoice,
  Property,
  WebCraftClient,
} from "@/types/vault";

function formatINR(v: number): string {
  return `₹${Math.round(v).toLocaleString("en-IN")}`;
}

export const DEFAULT_GOOGLE_REVIEW_URL = "https://g.page/r/CcyzR1ERbtXcECE/review";

export function normalizeIndianWhatsAppPhone(phone?: string | null): string {
  const digits = (phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("91") && digits.length === 12) return digits;
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

export function computeInvoiceTotals(inv: Invoice) {
  const payments = inv.payments || [];
  const txPaid = payments
    .filter((p) => p.status === "SUCCESS")
    .reduce((s, p) => s + Number(p.amount), 0);
  const paid =
    payments.length > 0 ? txPaid : inv.payment_status === "paid" ? inv.total_amount : 0;
  const due = Math.max(0, inv.total_amount - paid);
  const latestUtr = payments[payments.length - 1]?.utr_ref || "";
  return { paid, due, latestUtr };
}

export function computeAdvanceAmount(inv: Invoice): number {
  const { paid, due } = computeInvoiceTotals(inv);
  if (paid <= 0) {
    return Math.max(0, Math.round(inv.total_amount * 0.5));
  }
  return Math.max(0, Math.round(due * 0.5));
}

export function mapPaymentMethodToCashbookMode(method: string): "upi" | "cash" | "bank" {
  const lower = (method || "").toLowerCase();
  if (lower.includes("cash")) return "cash";
  if (lower.includes("bank") || lower.includes("neft") || lower.includes("rtgs") || lower.includes("imps")) {
    return "bank";
  }
  return "upi";
}

export async function syncPaymentToCashbook(params: {
  amount: number;
  partyName: string;
  vertical: "webcraft" | "brandboost" | "tapserve" | "general";
  method: string;
  date: string;
  notes: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/cashbook", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entry_type: "income",
        amount: params.amount,
        party_name: params.partyName,
        category: "Client Payment",
        vertical: params.vertical,
        payment_mode: mapPaymentMethodToCashbookMode(params.method),
        entry_date: params.date,
        notes: params.notes,
      }),
    });
    const raw = await res.text();
    let json: { error?: string } = {};
    try {
      json = raw ? (JSON.parse(raw) as { error?: string }) : {};
    } catch {
      json = {};
    }
    if (!res.ok) {
      return { ok: false, error: json.error || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

export function buildWhatsAppInvoiceUrl(
  inv: Invoice,
  settings: AppSettings,
  pdfUrl?: string | null
): string | null {
  const waNum = normalizeIndianWhatsAppPhone(inv.client_phone);
  if (!waNum) return null;

  const { paid, due, latestUtr } = computeInvoiceTotals(inv);
  const plansText = inv.items
    .map((item, idx) => `${idx + 1}. ${item.service || item.description} — ${formatINR(item.amount)}`)
    .join("\n");

  const greeting =
    paid > 0
      ? `Namaste ${inv.client_name} ji, thank you so much for your payment! We truly appreciate your trust in *${settings.company_name}*.`
      : `Namaste ${inv.client_name} ji, hope you're doing well! Here is your official invoice from *${settings.company_name}*.`;

  const lines = [
    greeting,
    ``,
    `*Business:* ${inv.business_name}`,
    `*Invoice No:* ${inv.invoice_number}`,
    `*Services / Plans:*`,
    plansText,
    ``,
    `*Total Value:* ${formatINR(inv.total_amount)} (GST 0% / Exempt)`,
    `*Paid to Date:* ${formatINR(paid)}${latestUtr ? ` (UTR: ${latestUtr})` : ""}`,
    `*Remaining Balance Due:* ${formatINR(due)}`,
    due > 0
      ? `\nPlease pay balance via UPI: *${settings.default_upi_vpa}*`
      : `\nStatus: *PAID IN FULL*. Thank you!`,
    pdfUrl ? `\n*View / Print PDF Invoice:*\n${pdfUrl}` : "",
    ``,
    `— ${settings.founder_name} | ${settings.company_website}`,
  ].filter((l) => l !== "");

  return `https://wa.me/${waNum}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export function buildWhatsAppReminderUrl(
  inv: Invoice,
  settings: AppSettings,
  pdfUrl?: string | null
): string | null {
  const waNum = normalizeIndianWhatsAppPhone(inv.client_phone);
  if (!waNum) return null;

  const { paid, due, latestUtr } = computeInvoiceTotals(inv);
  const plansText = inv.items
    .map((item, idx) => `${idx + 1}. ${item.service || item.description} — ${formatINR(item.amount)}`)
    .join("\n");

  const lines = [
    `Namaste ${inv.client_name} ji, hope you're doing well! Here is a gentle payment reminder from *${settings.company_name}* for *${inv.business_name}*.`,
    ``,
    `*Invoice No:* ${inv.invoice_number}`,
    `*Services:*`,
    plansText,
    ``,
    `*Total:* ${formatINR(inv.total_amount)} | *Paid:* ${formatINR(paid)}${latestUtr ? ` (UTR: ${latestUtr})` : ""}`,
    `*Pending Balance Due:* ${formatINR(due)}`,
    `*Due Date:* ${inv.due_date}`,
    ``,
    `Aap UPI ID *${settings.default_upi_vpa}* par payment complete karke UTR share kar sakte hain.`,
    pdfUrl ? `\n*View / Print PDF Invoice:*\n${pdfUrl}` : "",
    `Thank you! — ${settings.founder_name} | ${settings.company_website}`,
  ].filter((l) => l !== "");

  return `https://wa.me/${waNum}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export function buildWhatsAppAdvanceUrl(
  inv: Invoice,
  settings: AppSettings,
  advanceAmountOverride?: number,
  pdfUrl?: string | null
): string | null {
  const waNum = normalizeIndianWhatsAppPhone(inv.client_phone);
  if (!waNum) return null;

  const { paid } = computeInvoiceTotals(inv);
  const advAmount =
    advanceAmountOverride && advanceAmountOverride > 0
      ? Math.round(advanceAmountOverride)
      : computeAdvanceAmount(inv);
  const remainingBalance = Math.max(0, Math.round(inv.total_amount - paid - advAmount));
  const upiId = settings.default_upi_vpa?.trim() || "tarun.8240@ptyes";
  const projectLabel =
    inv.items.map((item) => item.service || item.description).filter(Boolean).join(", ") ||
    inv.business_name;

  const lines = [
    `Namaste ${inv.client_name} ji, *${settings.company_name}* mein aapka swagat hai!`,
    ``,
    `*Project / Business:* ${inv.business_name} (${projectLabel})`,
    `*Total Project Cost:* ${formatINR(inv.total_amount)}`,
    `*50% Advance Amount:* ${formatINR(advAmount)}`,
    `*Remaining Balance (After Work):* ${formatINR(remainingBalance)}`,
    ``,
    `*Payment Details (UPI):*`,
    `UPI ID: *${upiId}*`,
    `Number: *9079368240*`,
    `Name: *Tarun Singh*`,
    ``,
    `Advance confirm hote hi hum aaj hi kaam start kar denge.`,
    pdfUrl ? `\n*View Project Invoice / Estimate PDF:*\n${pdfUrl}` : "",
    ``,
    `— *Tarun Singh* | ${settings.company_name} (${settings.company_website})`,
  ].filter((l) => l !== "");

  return `https://wa.me/${waNum}?text=${encodeURIComponent(lines.join("\n"))}`;
}

export function buildServiceReviewCopy(
  clientName: string,
  serviceTag: string,
  reviewUrl: string
): { whatsappText: string; emailSubject: string; emailBody: string } {
  const cleanName = clientName.trim() || "Ji";
  const lower = serviceTag.toLowerCase();

  let projectPhrase = serviceTag;
  if (lower.includes("webcraft") || lower.includes("website") || lower.includes("app")) {
    projectPhrase = "your WebCraft website / app build";
  } else if (lower.includes("brandboost") || lower.includes("reel") || lower.includes("meta")) {
    projectPhrase = "your BrandBoost reels & marketing campaign";
  } else if (lower.includes("tapserve") || lower.includes("hotel") || lower.includes("cafe")) {
    projectPhrase = "your TapServe smart QR / hospitality system";
  }

  const whatsappText = [
    `Namaste ${cleanName} ji!`,
    ``,
    `Thank you for partnering with *TK Web Solutions* on *${projectPhrase}*.`,
    `If you liked working with our team, your quick 20-second feedback on Google really helps small businesses in India find trusted digital partners:`,
    ``,
    `${reviewUrl}`,
    ``,
    `Thank you once again!`,
    `— *Tarun Singh* & Team | tkwebsolutions.in`,
  ].join("\n");

  const emailSubject = `Quick Feedback on ${serviceTag} — TK Web Solutions`;
  const emailBody = [
    `Namaste ${cleanName},`,
    ``,
    `Thank you for trusting TK Web Solutions for ${projectPhrase}.`,
    `If our work met your expectations, could you spare 20 seconds to share an honest review on Google?`,
    ``,
    `Google Review Link: ${reviewUrl}`,
    ``,
    `Your feedback helps us serve businesses across Bharatpur & India even better.`,
    ``,
    `Warm regards,`,
    `Tarun Singh & Team`,
    `TK Web Solutions | tkwebsolutions.in`,
  ].join("\n");

  return { whatsappText, emailSubject, emailBody };
}

export function webcraftToInvoice(c: WebCraftClient, settings: AppSettings): Invoice {
  const items =
    c.plans && c.plans.length > 0
      ? c.plans.map((p) => ({
          service: p.plan_name,
          description: p.description || p.plan_name,
          qty: p.qty,
          rate: p.unit_price,
          amount: p.amount,
        }))
      : [
          {
            service: `WebCraft (${c.domain})`,
            description: c.tech_stack,
            qty: 1,
            rate: c.project_value,
            amount: c.project_value,
          },
        ];

  const payments = c.payments || [];
  const txPaid = payments
    .filter((p) => p.status === "SUCCESS")
    .reduce((s, p) => s + Number(p.amount), 0);
  const effectivePaid = payments.length > 0 ? txPaid : c.paid_amount;

  return {
    id: c.id,
    invoice_number: `${settings.invoice_prefix}${c.id.slice(0, 6).toUpperCase()}`,
    vertical: "webcraft",
    client_name: c.client_name,
    business_name: c.business_name,
    client_email: c.email || null,
    client_phone: c.phone || null,
    client_address: null,
    lead_id: c.lead_id || null,
    invoice_date: c.created_at.slice(0, 10),
    items,
    payments,
    subtotal: c.project_value,
    discount_amount: 0,
    gst_rate: 0,
    gst_amount: 0,
    total_amount: c.project_value,
    payment_status:
      effectivePaid >= c.project_value && c.project_value > 0
        ? "paid"
        : effectivePaid > 0
          ? "partial"
          : "unpaid",
    due_date: c.renewal_date,
    notes: `Domain: ${c.domain} • Payable via UPI to ${settings.default_upi_vpa}`,
    google_review_sent_at: c.google_review_sent_at ?? null,
    created_at: c.created_at,
  };
}

export function brandboostToInvoice(c: BrandBoostClient, settings: AppSettings): Invoice {
  const items =
    c.plans && c.plans.length > 0
      ? c.plans.map((p) => ({
          service: p.plan_name,
          description: p.description || p.plan_name,
          qty: p.qty,
          rate: p.unit_price,
          amount: p.amount,
        }))
      : [
          {
            service: "BrandBoost Monthly Growth Retainer",
            description: `${c.reels_committed} Reels/mo • Meta + Google Ads Management`,
            qty: 1,
            rate: c.monthly_retainer,
            amount: c.monthly_retainer,
          },
        ];

  const payments = c.payments || [];
  const txPaid = payments
    .filter((p) => p.status === "SUCCESS")
    .reduce((s, p) => s + Number(p.amount), 0);

  return {
    id: c.id,
    invoice_number: `${settings.invoice_prefix}${c.id.slice(0, 6).toUpperCase()}`,
    vertical: "brandboost",
    client_name: c.client_name,
    business_name: c.business_name,
    client_email: c.email || null,
    client_phone: c.phone || null,
    client_address: null,
    lead_id: c.lead_id || null,
    invoice_date: c.created_at.slice(0, 10),
    items,
    payments,
    subtotal: c.monthly_retainer,
    discount_amount: 0,
    gst_rate: 0,
    gst_amount: 0,
    total_amount: c.monthly_retainer,
    payment_status:
      txPaid >= c.monthly_retainer && c.monthly_retainer > 0
        ? "paid"
        : txPaid > 0
          ? "partial"
          : "unpaid",
    due_date: new Date().toISOString().slice(0, 10),
    notes: c.campaign_notes || `Payable via UPI to ${settings.default_upi_vpa}`,
    google_review_sent_at: c.google_review_sent_at ?? null,
    created_at: c.created_at,
  };
}

export function tapservePropertyToInvoice(
  prop: Property,
  unpaidAmount: number,
  settings: AppSettings
): Invoice {
  const hasPlans = Array.isArray(prop.plans) && prop.plans.length > 0;
  const planTotal = hasPlans
    ? prop.plans!.reduce((s, p) => s + Number(p.amount || 0), 0)
    : 0;
  const totalAmount = unpaidAmount > 0 ? unpaidAmount : planTotal;
  const items =
    unpaidAmount > 0
      ? [
          {
            service: "TapServe Platform Commission Settlement",
            description: `Pending weekly commission @ ${prop.commission_rate}% for ${prop.name}`,
            qty: 1,
            rate: unpaidAmount,
            amount: unpaidAmount,
          },
        ]
      : hasPlans
        ? prop.plans!.map((p) => ({
            service: p.plan_name,
            description: p.description || p.plan_name,
            qty: p.qty,
            rate: p.unit_price,
            amount: p.amount,
          }))
        : [
            {
              service: "TapServe Platform Onboarding",
              description: `${prop.name} (${prop.property_code})`,
              qty: 1,
              rate: 0,
              amount: 0,
            },
          ];

  return {
    id: prop.id,
    invoice_number: `${settings.invoice_prefix}${prop.property_code}`,
    vertical: "tapserve",
    client_name: prop.name,
    business_name: `${prop.name} (${prop.property_code})`,
    client_email: prop.contact_email || null,
    client_phone: prop.contact_phone || null,
    client_address: prop.city,
    lead_id: prop.property_code,
    invoice_date: new Date().toISOString().slice(0, 10),
    items,
    payments: [],
    subtotal: totalAmount,
    discount_amount: 0,
    gst_rate: 0,
    gst_amount: 0,
    total_amount: totalAmount,
    payment_status: totalAmount > 0 ? "unpaid" : "paid",
    due_date: new Date().toISOString().slice(0, 10),
    notes: `TapServe Platform & Settlement • UPI: ${settings.default_upi_vpa}`,
    google_review_sent_at: prop.google_review_sent_at ?? null,
    created_at: prop.created_at,
  };
}
