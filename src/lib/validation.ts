import { z } from "zod";

function toNumeric(defaultVal: number) {
  return (val: unknown) => {
    if (val === "" || val === null || val === undefined) return defaultVal;
    const n = typeof val === "number" ? val : Number(String(val).replace(/,/g, "").trim());
    return Number.isFinite(n) ? n : defaultVal;
  };
}

const numZero = (max = 50000000) =>
  z.preprocess(toNumeric(0), z.number().min(0).max(max));

const numQty = z.preprocess((val) => {
  const n = toNumeric(1)(val);
  return n > 0 ? n : 1;
}, z.number().positive().max(10000));

const optionalEmail = z.preprocess((val) => {
  if (val === null || val === undefined) return "";
  const trimmed = String(val).trim();
  if (!trimmed || trimmed.toUpperCase() === "NIL" || trimmed.toUpperCase() === "N/A") {
    return "";
  }
  return trimmed;
}, z.string().email("Please enter a valid email address").max(150).or(z.literal("")));

const optionalUrl = z.preprocess((val) => {
  if (val === null || val === undefined) return undefined;
  const trimmed = String(val).trim();
  if (!trimmed || trimmed.toUpperCase() === "NIL") return undefined;
  return trimmed;
}, z.string().url().max(300).optional());

export const clientPlanSchema = z.object({
  plan_name: z.string().trim().min(1, "Plan name is required").max(160),
  description: z.string().max(400).optional().default(""),
  qty: numQty.default(1),
  unit_price: numZero(10000000).default(0),
});

export const loginSchema = z.object({
  email: z.string().email().max(254),
  mode: z.enum(["passcode", "otp_request", "otp_verify"]),
  credential: z.string().max(128).optional(),
  challengeToken: z.string().max(1024).optional(),
  website_hp: z.string().max(100).optional(),
});

export const createPropertySchema = z.object({
  name: z.string().min(2).max(120),
  city: z.string().min(2).max(80).default("Bharatpur"),
  commission_rate: z.coerce.number().min(0).max(50).default(3),
  status: z.enum(["active", "suspended", "trial"]).default("active"),
  upi_id: z.string().max(120).optional().nullable(),
  contact_phone: z.string().max(40).optional().nullable(),
  contact_email: optionalEmail.optional().nullable(),
  base_url: optionalUrl,
  room_range: z.string().max(80).optional(),
  table_range: z.string().max(80).optional(),
  plans: z.array(clientPlanSchema).optional(),
});

export const updatePropertySchema = z.object({
  id: z.string().min(1),
  commission_rate: numZero(50).optional(),
  status: z.enum(["active", "suspended", "trial"]).optional(),
  suspension_reason: z.string().max(300).optional().nullable(),
  upi_id: z.string().max(120).optional().nullable(),
  contact_phone: z.string().max(40).optional().nullable(),
  contact_email: optionalEmail.optional().nullable(),
  base_url: optionalUrl,
  room_range: z.string().max(80).optional(),
  table_range: z.string().max(80).optional(),
  plans: z.array(clientPlanSchema).optional(),
});

export const globalCommissionSchema = z.object({
  global_commission_rate: z.coerce.number().min(0).max(50),
  apply_to_existing: z.boolean().default(false),
});

export const ledgerActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create_order"),
    property_id: z.string().min(1),
    order_ref: z.string().min(2).max(80),
    base_total: z.coerce.number().positive().max(10000000),
    display_mrp_total: numZero(10000000).optional(),
    discount_given: numZero(10000000).optional(),
    guest_phone: z.string().max(30).optional().nullable(),
    loyalty_point_awarded: z.coerce.number().int().min(0).max(10).optional(),
    payment_mode: z.enum(["upi", "cash"]),
  }),
  z.object({
    action: z.literal("settle"),
    ledger_id: z.string().min(1),
  }),
  z.object({
    action: z.literal("settle_property"),
    property_id: z.string().min(1),
  }),
  z.object({
    action: z.literal("claim_loyalty"),
    property_id: z.string().min(1),
    guest_phone: z.string().trim().min(6, "Valid guest phone is required").max(30),
  }),
]);

export const publicTapServeOrderSchema = z
  .object({
    propertyId: z.string().min(2).max(60),
    syncCode: z.string().min(4).max(60),
    order_ref: z.string().trim().min(2, "Order reference is required").max(80),
    display_mrp_total: numZero(10000000).optional(),
    discount_given: numZero(10000000).optional(),
    base_price_total: numZero(10000000).optional(),
    base_total: numZero(10000000).optional(),
    payment_mode: z.enum(["upi", "cash"]).default("upi"),
    guest_phone: z.string().max(30).optional().nullable(),
    loyalty_point_awarded: z.coerce.number().int().min(0).max(5).optional(),
    reward_claimed: z.boolean().default(false),
  })
  .refine(
    (data) => (data.base_price_total ?? data.base_total ?? 0) > 0,
    { message: "base_price_total must be greater than 0", path: ["base_price_total"] }
  );

export const publicQrScanSchema = z.object({
  propertyId: z.string().min(2).max(60),
  syncCode: z.string().min(4).max(60),
  source_type: z.enum(["room", "table"]),
  source_code: z.string().min(1).max(32),
  device_type: z.enum(["mobile", "tablet", "desktop"]).optional(),
});

export const adminTestQrScanSchema = z.object({
  property_id: z.string().min(1),
  source_type: z.enum(["room", "table"]).default("room"),
  source_code: z.string().min(1).max(32).default("101"),
  device_type: z.enum(["mobile", "tablet", "desktop"]).default("mobile"),
});

export const reportExportAuditSchema = z.object({
  vertical: z.string().min(2).max(60),
  format: z.enum(["xlsx", "pdf", "png", "csv"]),
  scope: z.string().min(2).max(160),
  row_count: z.coerce.number().int().min(0).max(100000).default(0),
});

export const paymentTransactionSchema = z.object({
  date: z.string().max(40).optional().default(""),
  method: z.string().min(2).max(120).default("UPI (PhonePe / GPay / Paytm)"),
  utr_ref: z.string().max(120).optional().default(""),
  amount: z.preprocess(toNumeric(0), z.number().positive("Payment amount must be greater than 0").max(10000000)),
  status: z.enum(["SUCCESS", "PENDING"]).default("SUCCESS"),
});

export const createWebCraftSchema = z.object({
  client_name: z.string().trim().min(2, "Client name must be at least 2 characters").max(120),
  business_name: z.string().max(160).optional().default(""),
  phone: z.string().max(40).optional().nullable(),
  email: optionalEmail.optional().nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  domain: z.string().max(160).optional().default(""),
  tech_stack: z.string().max(160).optional().default("Next.js + Tailwind + Supabase"),
  plans: z.array(clientPlanSchema).optional(),
  project_value: numZero(10000000).default(0),
  paid_amount: numZero(10000000).default(0),
  renewal_date: z.string().max(40).optional().default(""),
  hosting_status: z.enum(["healthy", "expiring_soon", "overdue", "suspended"]).default("healthy"),
  status: z.enum(["active", "maintenance", "completed", "paused"]).default("active"),
});

export const updateWebCraftSchema = z.object({
  id: z.string().min(1),
  client_name: z.string().trim().min(2).max(120).optional(),
  business_name: z.string().max(160).optional(),
  phone: z.string().max(40).optional().nullable(),
  email: optionalEmail.optional().nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  domain: z.string().max(160).optional(),
  tech_stack: z.string().max(160).optional(),
  plans: z.array(clientPlanSchema).optional(),
  project_value: numZero(10000000).optional(),
  paid_amount: numZero(10000000).optional(),
  hosting_status: z.enum(["healthy", "expiring_soon", "overdue", "suspended"]).optional(),
  status: z.enum(["active", "maintenance", "completed", "paused"]).optional(),
  renewal_date: z.string().max(40).optional(),
  add_payment: paymentTransactionSchema.optional(),
});

export const createBrandBoostSchema = z.object({
  client_name: z.string().trim().min(2, "Client name must be at least 2 characters").max(120),
  business_name: z.string().max(160).optional().default(""),
  phone: z.string().max(40).optional().nullable(),
  email: optionalEmail.optional().nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  plans: z.array(clientPlanSchema).optional(),
  monthly_retainer: numZero(5000000).default(0),
  meta_ad_spend: numZero(10000000).default(0),
  google_ad_spend: numZero(10000000).default(0),
  reels_committed: z.preprocess(toNumeric(10), z.number().int().min(0).max(500)).default(10),
  reels_delivered: z.preprocess(toNumeric(0), z.number().int().min(0).max(500)).default(0),
  roas: numZero(100).default(0),
  status: z.enum(["active", "onboarding", "paused"]).default("active"),
  campaign_notes: z.string().max(1500).optional().default(""),
});

export const updateBrandBoostSchema = z.object({
  id: z.string().min(1),
  client_name: z.string().trim().min(2).max(120).optional(),
  business_name: z.string().max(160).optional(),
  phone: z.string().max(40).optional().nullable(),
  email: optionalEmail.optional().nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  plans: z.array(clientPlanSchema).optional(),
  monthly_retainer: numZero(5000000).optional(),
  meta_ad_spend: numZero(10000000).optional(),
  google_ad_spend: numZero(10000000).optional(),
  reels_committed: z.preprocess(toNumeric(10), z.number().int().min(0).max(500)).optional(),
  reels_delivered: z.preprocess(toNumeric(0), z.number().int().min(0).max(500)).optional(),
  roas: numZero(100).optional(),
  status: z.enum(["active", "onboarding", "paused"]).optional(),
  campaign_notes: z.string().max(1500).optional(),
  add_payment: paymentTransactionSchema.optional(),
});

export const createInvoiceSchema = z.object({
  vertical: z.enum(["tapserve", "webcraft", "brandboost"]),
  client_name: z.string().trim().min(2, "Client name is required").max(120),
  business_name: z.string().max(160).optional().default(""),
  client_email: optionalEmail.optional().nullable(),
  client_phone: z.string().max(40).optional().nullable(),
  client_address: z.string().max(300).optional().nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  invoice_date: z.string().max(40).optional(),
  items: z
    .array(
      z.object({
        service: z.string().max(160).optional(),
        description: z.string().trim().min(1, "Item description is required").max(300),
        qty: numQty.default(1),
        rate: numZero(10000000).default(0),
      })
    )
    .min(1),
  payments: z.array(paymentTransactionSchema).optional(),
  discount_amount: numZero(10000000).default(0),
  gst_rate: numZero(28).default(0),
  payment_status: z.enum(["unpaid", "partial", "paid", "overdue"]).default("unpaid"),
  due_date: z.string().max(40).optional().default(""),
  notes: z.string().max(1000).optional().default(""),
});

export const updateInvoiceSchema = z.object({
  id: z.string().min(1),
  payment_status: z.enum(["unpaid", "partial", "paid", "overdue"]).optional(),
  notes: z.string().max(1000).optional(),
  add_payment: paymentTransactionSchema.optional(),
});

export const sendInvoiceEmailSchema = z.object({
  invoice_id: z.string().max(120).optional(),
  to_email: z.string().email().max(150),
  invoice_number: z.string().min(2).max(80),
  invoice_date: z.string().min(4).max(30),
  due_date: z.string().min(4).max(30),
  client_name: z.string().min(1).max(120),
  business_name: z.string().min(1).max(160),
  client_phone: z.string().max(30).optional().nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  items: z
    .array(
      z.object({
        service: z.string().optional(),
        description: z.string(),
        qty: z.coerce.number(),
        rate: z.coerce.number(),
        amount: z.coerce.number(),
      })
    )
    .min(1),
  payments: z
    .array(
      z.object({
        id: z.string().optional(),
        date: z.string(),
        method: z.string(),
        utr_ref: z.string(),
        amount: z.coerce.number(),
        status: z.enum(["SUCCESS", "PENDING"]),
      })
    )
    .default([]),
  subtotal: z.coerce.number(),
  gst_rate: z.coerce.number().default(0),
  gst_amount: z.coerce.number().default(0),
  total_amount: z.coerce.number(),
  reminder_only: z.boolean().default(false),
  advance_request: z.boolean().default(false),
  advance_amount: numZero(50000000).optional(),
  greeting: z.string().max(400).optional(),
  custom_subject: z.string().max(220).optional(),
  custom_body: z.string().max(4000).optional(),
});

export const createTeamAgreementSchema = z.object({
  member_id: z.string().trim().min(2).max(80),
  member_name: z.enum(["Tarun Singh", "Krishna Lodhi", "Dinesh Suman", "Anirudh Singh", "Prince"]),
  member_email: z.string().email().max(150),
  member_role_label: z.string().trim().min(2).max(160),
  title: z.string().trim().min(3, "Agreement title is required").max(200),
  effective_date: z.string().max(40).optional().default(""),
  payout_notes: z.string().max(1000).optional().default(""),
  clauses: z.array(z.string().min(1).max(600)).default([]),
  terms: z.string().trim().min(10, "Agreement terms are required").max(8000),
});

export const updateTeamAgreementSchema = z.object({
  id: z.string().min(1),
  action: z.enum(["update_draft", "dispatch", "acknowledge"]).default("update_draft"),
  title: z.string().trim().min(3).max(200).optional(),
  effective_date: z.string().max(40).optional(),
  payout_notes: z.string().max(1000).optional(),
  clauses: z.array(z.string().min(1).max(600)).optional(),
  terms: z.string().trim().min(10).max(8000).optional(),
});

export const sendDocumentPdfEmailSchema = z.object({
  doc_type: z.enum(["invoice", "client_agreement", "team_agreement"]),
  doc_id: z.string().min(1).max(120),
  to_email: z.string().email("Valid recipient email is required").max(150),
  greeting: z.string().trim().min(1, "Greeting is required").max(400),
  subject: z.string().trim().min(2, "Subject is required").max(220),
  message_body: z.string().trim().min(2, "Message body is required").max(4000),
});

export const createAgreementSchema = z.object({
  vertical: z.enum(["tapserve", "webcraft", "brandboost"]),
  client_name: z.string().trim().min(2, "Client name is required").max(120),
  business_name: z.string().max(160).optional().default(""),
  client_email: optionalEmail.optional().nullable(),
  client_phone: z.string().max(40).optional().nullable(),
  client_address: z.string().max(300).optional().nullable(),
  title: z.string().trim().min(3, "Agreement title is required").max(200),
  scope_items: z.array(z.string().min(1).max(300)).min(1),
  contract_value: numZero(50000000).default(0),
  gst_applicable: z.boolean().default(false),
  discount_amount: numZero(10000000).default(0),
  effective_date: z.string().max(40).optional().default(""),
  end_date: z.string().max(40).optional().nullable(),
  status: z.enum(["draft", "sent", "signed", "active", "expired"]).default("draft"),
  terms: z.string().max(3000).optional().default(""),
});

export const updateAgreementSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["draft", "sent", "signed", "active", "expired"]).optional(),
  terms: z.string().max(3000).optional(),
});

export const inboxWebhookSchema = z.object({
  channel: z.enum(["gmail", "whatsapp", "instagram", "website_lead"]),
  sender_name: z.string().min(1).max(120),
  sender_handle: z.string().min(1).max(160),
  subject: z.string().min(1).max(200),
  body: z.string().min(1).max(4000),
  priority: z.enum(["urgent", "high", "normal", "low"]).default("normal"),
  recipient_mailbox: z.string().email().max(254).optional().nullable(),
  website_hp: z.string().max(100).optional(),
});

export const updateInboxSchema = z.object({
  id: z.string().min(1),
  is_read: z.boolean().optional(),
  reply_notes: z.string().max(2000).optional(),
  status: z.enum(["open", "replied", "archived"]).optional(),
  priority: z.enum(["urgent", "high", "normal", "low"]).optional(),
});

export const createTaskSchema = z.object({
  title: z.string().min(2).max(180),
  description: z.string().max(1000).default(""),
  assignee: z.enum(["Tarun Singh", "Krishna Lodhi", "Dinesh Suman", "Anirudh Singh", "Prince"]),
  vertical: z.enum(["tapserve", "webcraft", "brandboost", "internal"]).default("brandboost"),
  priority: z.enum(["urgent", "high", "normal", "low"]).default("normal"),
  status: z
    .enum(["new", "shoot", "editing", "review", "delivered", "paid", "todo", "in_progress", "done"])
    .default("new"),
  needs_approval: z.boolean().default(false),
  due_date: z.string().max(40).optional().default(""),
});

export const updateTaskSchema = z.object({
  id: z.string().min(1).optional(),
  assignee: z
    .enum(["Tarun Singh", "Krishna Lodhi", "Dinesh Suman", "Anirudh Singh", "Prince"])
    .optional(),
  priority: z.enum(["urgent", "high", "normal", "low"]).optional(),
  status: z
    .enum(["new", "shoot", "editing", "review", "delivered", "paid", "todo", "in_progress", "done"])
    .optional(),
  workflow_action: z.enum(["accept", "complete"]).optional(),
  needs_approval: z.boolean().optional(),
  approve: z.boolean().optional(),
});

export const createPetrolLogSchema = z.object({
  date: z.string().max(40).optional().default(""),
  rider: z.enum(["Tarun Singh", "Krishna Lodhi", "Dinesh Suman", "Anirudh Singh", "Prince"]),
  start_km: numZero(1000000),
  end_km: numZero(1000000),
  petrol_inr: numZero(100000),
  purpose: z.string().trim().min(2, "Purpose or linked shoot/errand is required").max(240),
  sync_cashbook: z.boolean().default(true),
});

export const createPayoutSchema = z.object({
  member_name: z.enum(["Tarun Singh", "Krishna Lodhi", "Dinesh Suman", "Anirudh Singh", "Prince"]),
  payout_type: z.enum(["commission", "salary", "reimbursement", "bonus"]).default("commission"),
  vertical: z.enum(["tapserve", "webcraft", "brandboost", "general"]).default("brandboost"),
  gross_reference_amount: numZero(100000000).default(0),
  agency_fund_cut: numZero(100000000).default(0),
  amount: z.preprocess(toNumeric(0), z.number().positive("Payout amount must be > ₹0").max(100000000)),
  utr_ref: z.string().max(120).optional().nullable(),
  notes: z.string().max(500).optional().default(""),
});

export const updatePayoutSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["pending", "approved", "paid"]),
  utr_ref: z.string().max(120).optional().nullable(),
  sync_cashbook: z.boolean().default(true),
});

export const createUpiLinkSchema = z.object({
  client_name: z.string().trim().min(2).max(140),
  client_phone: z.string().max(40).optional().nullable(),
  client_email: optionalEmail.optional().nullable(),
  service_label: z.string().trim().min(2).max(180),
  vertical: z.enum(["tapserve", "webcraft", "brandboost"]).default("webcraft"),
  amount: z.preprocess(toNumeric(0), z.number().positive("Amount must be >= ₹1").max(10000000)),
});

export const updateUpiLinkSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["pending", "verified", "settled"]),
  utr_ref: z.string().max(120).optional().nullable(),
  sync_cashbook: z.boolean().default(true),
});

export const quickLinkActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    label: z.string().min(2).max(120),
    slug: z.string().min(2).max(60).regex(/^[a-z0-9-]+$/),
    target_url: z.string().url().max(500),
    vertical: z.enum(["tapserve", "webcraft", "brandboost", "internal"]).default("internal"),
  }),
  z.object({
    action: z.literal("track_click"),
    id: z.string().min(1),
  }),
  z.object({
    action: z.literal("delete"),
    id: z.string().min(1),
  }),
]);

export const updateSettingsSchema = z.object({
  global_commission_rate: z.coerce.number().min(0).max(50).optional(),
  default_suspension_message: z.string().min(5).max(400).optional(),
  default_upi_vpa: z.string().min(3).max(120).optional(),
  invoice_prefix: z.string().min(2).max(40).optional(),
  agreement_prefix: z.string().min(2).max(40).optional(),
  default_gst_rate: z.coerce.number().min(0).max(28).optional(),
  founder_name: z.string().min(2).max(120).optional(),
  company_name: z.string().min(2).max(160).optional(),
  company_address: z.string().min(5).max(240).optional(),
  company_phone: z.string().min(6).max(30).optional(),
  company_email: z.string().email().max(150).optional(),
  company_website: z.string().min(3).max(160).optional(),
  gst_udyam_note: z.string().max(240).optional(),
  document_footer_text: z.string().max(240).optional(),
  alert_chime_enabled: z.boolean().optional(),
  alert_tone: z.enum(["soft-chime", "crisp-bell", "alert-ping"]).optional(),
  push_notifications_enabled: z.boolean().optional(),
  platform_fee_rate: numZero(50).optional(),
  min_order_bill_for_fee: numZero(100000).optional(),
  default_markup_pct: numZero(100).optional(),
  loyalty_target_points: z.preprocess(
    (val) => (val === undefined || val === "" ? undefined : toNumeric(5)(val)),
    z.number().int().min(1).max(100).optional()
  ),
  loyalty_reward_offer: z.string().min(2).max(160).optional(),
});

export const pushSubscribeSchema = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({
    p256dh: z.string().min(10).max(500),
    auth: z.string().min(10).max(500),
  }),
});

export const pushSendSchema = z.object({
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(300),
  url: z.string().max(300).default("/"),
  tag: z.string().max(80).default("tk-vault-alert"),
});

export const aiAskSchema = z.object({
  question: z.string().min(2).max(800),
});

export const createCashbookSchema = z.object({
  entry_type: z.enum(["income", "expense"]),
  amount: z.preprocess(
    toNumeric(0),
    z.number().positive("Amount must be greater than ₹0").max(100000000)
  ),
  party_name: z.string().trim().min(1, "Party / Person name is required").max(160),
  category: z
    .enum([
      "Client Payment",
      "Hosting/Domain",
      "Ads",
      "Software/API",
      "Equipment",
      "Travel",
      "Bike Petrol",
      "Salary/Team",
      "Agency Fund",
      "Misc",
    ])
    .default("Misc"),
  vertical: z.enum(["webcraft", "brandboost", "tapserve", "general"]).default("general"),
  payment_mode: z.enum(["upi", "cash", "bank"]).default("upi"),
  entry_date: z.string().max(40).optional().default(""),
  notes: z.string().max(1000).optional().default(""),
});

export const updateCashbookSchema = z.object({
  id: z.string().min(1, "Entry ID is required"),
  entry_type: z.enum(["income", "expense"]).optional(),
  amount: z.preprocess(
    (val) => (val === undefined ? undefined : toNumeric(0)(val)),
    z.number().positive("Amount must be greater than ₹0").max(100000000).optional()
  ),
  party_name: z.string().trim().min(1).max(160).optional(),
  category: z
    .enum([
      "Client Payment",
      "Hosting/Domain",
      "Ads",
      "Software/API",
      "Equipment",
      "Travel",
      "Bike Petrol",
      "Salary/Team",
      "Agency Fund",
      "Misc",
    ])
    .optional(),
  vertical: z.enum(["webcraft", "brandboost", "tapserve", "general"]).optional(),
  payment_mode: z.enum(["upi", "cash", "bank"]).optional(),
  entry_date: z.string().max(40).optional(),
  notes: z.string().max(1000).optional(),
});

// Re-export unused optionalUrl reference cleanly if needed later
export { optionalUrl };

export const broadcastRecipientSchema = z.object({
  name: z.string().trim().min(1).max(120),
  role: z.string().max(80).optional(),
  email: optionalEmail.optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
});

export const createBroadcastSchema = z.object({
  category: z.enum(["timetable", "announcement", "offer", "news", "update"]),
  priority: z.enum(["urgent", "high", "normal", "low"]).default("normal"),
  audience: z.enum(["internal_team", "client_shareable"]).default("internal_team"),
  subject: z.string().trim().min(2, "Subject / headline is required").max(220),
  full_message: z.string().trim().min(3, "Message body is required").max(6000),
  valid_until: z.string().max(40).optional().nullable(),
  founder_seal: z.boolean().default(true),
  attach_pdf: z.boolean().default(false),
  channels: z.array(z.enum(["email", "push", "whatsapp"])).min(1),
  recipients: z.array(broadcastRecipientSchema).min(1),
});

export const logExternalOutboxSchema = z.object({
  channel: z.enum(["whatsapp", "email"]).default("whatsapp"),
  category: z.enum(["task", "announcement", "timetable", "offer", "news", "update"]).default("update"),
  priority: z.enum(["urgent", "high", "normal", "low"]).default("normal"),
  audience: z.enum(["internal_team", "client_shareable"]).default("client_shareable"),
  subject: z.string().trim().min(2).max(220),
  full_message: z.string().trim().min(2).max(6000),
  recipient_name: z.string().trim().min(1).max(120),
  recipient_phone: z.string().max(40).optional().nullable(),
  recipient_email: optionalEmail.optional().nullable(),
  attachment_filename: z.string().max(160).optional().nullable(),
  founder_seal: z.boolean().default(false),
  valid_until: z.string().max(40).optional().nullable(),
  source_type: z.string().max(60).optional().nullable(),
  source_id: z.string().max(120).optional().nullable(),
  deep_link: z.string().max(300).optional().nullable(),
});

export const retryOutboxSchema = z.object({
  id: z.string().min(1, "Outbox log ID is required"),
});

export const createLeaveRequestSchema = z.object({
  leave_type: z.enum(["casual", "sick", "emergency", "half_day"]).default("casual"),
  start_date: z.string().trim().min(8, "Start date is required").max(30),
  end_date: z.string().trim().min(8, "End date is required").max(30),
  reason: z
    .string()
    .trim()
    .min(5, "Please explain the clear reason for leave (min 5 characters)")
    .max(1500),
  handover_to: z.string().max(120).optional().nullable(),
  handover_notes: z.string().max(1000).optional().nullable(),
});

export const updateLeaveDecisionSchema = z
  .object({
    action: z.enum(["approve", "reject", "cancel"]),
    approver_note: z.string().max(800).optional().nullable(),
  })
  .superRefine((val, ctx) => {
    if (val.action === "reject" && (!val.approver_note || val.approver_note.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Rejection reason / approver note is required (min 3 characters).",
        path: ["approver_note"],
      });
    }
  });
