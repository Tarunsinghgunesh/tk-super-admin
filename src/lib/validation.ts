import { z } from "zod";

export const loginSchema = z.object({
  email: z.string().email().max(254),
  mode: z.enum(["passcode", "otp_request", "otp_verify"]),
  credential: z.string().max(128).optional(),
  website_hp: z.string().max(100).optional(),
});

export const createPropertySchema = z.object({
  name: z.string().min(2).max(120),
  city: z.string().min(2).max(80).default("Bharatpur"),
  commission_rate: z.coerce.number().min(0).max(50).default(3),
  status: z.enum(["active", "suspended", "trial"]).default("active"),
  upi_id: z.string().max(120).optional().nullable(),
  contact_phone: z.string().max(30).optional().nullable(),
  contact_email: z.string().email().max(150).optional().or(z.literal("")).nullable(),
  base_url: z.string().url().max(300).optional(),
  room_range: z.string().max(80).optional(),
  table_range: z.string().max(80).optional(),
  plans: z
    .array(
      z.object({
        plan_name: z.string().min(1).max(160),
        description: z.string().max(400).default(""),
        qty: z.coerce.number().positive().max(10000).default(1),
        unit_price: z.coerce.number().min(0).max(10000000),
      })
    )
    .optional(),
});

export const updatePropertySchema = z.object({
  id: z.string().min(1),
  commission_rate: z.coerce.number().min(0).max(50).optional(),
  status: z.enum(["active", "suspended", "trial"]).optional(),
  suspension_reason: z.string().max(300).optional().nullable(),
  upi_id: z.string().max(120).optional().nullable(),
  contact_phone: z.string().max(30).optional().nullable(),
  contact_email: z.string().email().max(150).optional().or(z.literal("")).nullable(),
  base_url: z.string().url().max(300).optional(),
  room_range: z.string().max(80).optional(),
  table_range: z.string().max(80).optional(),
  plans: z
    .array(
      z.object({
        plan_name: z.string().min(1).max(160),
        description: z.string().max(400).default(""),
        qty: z.coerce.number().positive().max(10000).default(1),
        unit_price: z.coerce.number().min(0).max(10000000),
      })
    )
    .optional(),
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
]);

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
  format: z.enum(["xlsx", "pdf", "png"]),
  scope: z.string().min(2).max(160),
  row_count: z.coerce.number().int().min(0).max(100000).default(0),
});

export const clientPlanSchema = z.object({
  plan_name: z.string().min(1).max(160),
  description: z.string().max(400).default(""),
  qty: z.coerce.number().positive().max(10000).default(1),
  unit_price: z.coerce.number().min(0).max(10000000),
});

export const paymentTransactionSchema = z.object({
  date: z.string().min(8).max(30),
  method: z.string().min(2).max(120),
  utr_ref: z.string().max(120).default(""),
  amount: z.coerce.number().positive().max(10000000),
  status: z.enum(["SUCCESS", "PENDING"]).default("SUCCESS"),
});

export const createWebCraftSchema = z.object({
  client_name: z.string().min(2).max(120),
  business_name: z.string().min(2).max(160),
  phone: z.string().max(30).optional().nullable(),
  email: z.string().email().max(150).optional().or(z.literal("")).nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  domain: z.string().min(3).max(160),
  tech_stack: z.string().min(2).max(160).default("Next.js + Tailwind + Supabase"),
  plans: z.array(clientPlanSchema).optional(),
  project_value: z.coerce.number().min(0).max(10000000),
  paid_amount: z.coerce.number().min(0).max(10000000).default(0),
  renewal_date: z.string().min(8).max(30),
  hosting_status: z.enum(["healthy", "expiring_soon", "overdue", "suspended"]).default("healthy"),
  status: z.enum(["active", "maintenance", "completed", "paused"]).default("active"),
});

export const updateWebCraftSchema = z.object({
  id: z.string().min(1),
  client_name: z.string().min(2).max(120).optional(),
  business_name: z.string().min(2).max(160).optional(),
  phone: z.string().max(30).optional().nullable(),
  email: z.string().email().max(150).optional().or(z.literal("")).nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  domain: z.string().min(3).max(160).optional(),
  tech_stack: z.string().min(2).max(160).optional(),
  plans: z.array(clientPlanSchema).optional(),
  project_value: z.coerce.number().min(0).max(10000000).optional(),
  paid_amount: z.coerce.number().min(0).max(10000000).optional(),
  hosting_status: z.enum(["healthy", "expiring_soon", "overdue", "suspended"]).optional(),
  status: z.enum(["active", "maintenance", "completed", "paused"]).optional(),
  renewal_date: z.string().min(8).max(30).optional(),
  add_payment: paymentTransactionSchema.optional(),
});

export const createBrandBoostSchema = z.object({
  client_name: z.string().min(2).max(120),
  business_name: z.string().min(2).max(160),
  phone: z.string().max(30).optional().nullable(),
  email: z.string().email().max(150).optional().or(z.literal("")).nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  plans: z.array(clientPlanSchema).optional(),
  monthly_retainer: z.coerce.number().min(0).max(5000000),
  meta_ad_spend: z.coerce.number().min(0).max(10000000).default(0),
  google_ad_spend: z.coerce.number().min(0).max(10000000).default(0),
  reels_committed: z.coerce.number().int().min(0).max(500).default(10),
  reels_delivered: z.coerce.number().int().min(0).max(500).default(0),
  roas: z.coerce.number().min(0).max(100).default(0),
  status: z.enum(["active", "onboarding", "paused"]).default("active"),
  campaign_notes: z.string().max(1500).default(""),
});

export const updateBrandBoostSchema = z.object({
  id: z.string().min(1),
  client_name: z.string().min(2).max(120).optional(),
  business_name: z.string().min(2).max(160).optional(),
  phone: z.string().max(30).optional().nullable(),
  email: z.string().email().max(150).optional().or(z.literal("")).nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  plans: z.array(clientPlanSchema).optional(),
  monthly_retainer: z.coerce.number().min(0).max(5000000).optional(),
  meta_ad_spend: z.coerce.number().min(0).max(10000000).optional(),
  google_ad_spend: z.coerce.number().min(0).max(10000000).optional(),
  reels_committed: z.coerce.number().int().min(0).max(500).optional(),
  reels_delivered: z.coerce.number().int().min(0).max(500).optional(),
  roas: z.coerce.number().min(0).max(100).optional(),
  status: z.enum(["active", "onboarding", "paused"]).optional(),
  campaign_notes: z.string().max(1500).optional(),
  add_payment: paymentTransactionSchema.optional(),
});

export const createInvoiceSchema = z.object({
  vertical: z.enum(["tapserve", "webcraft", "brandboost"]),
  client_name: z.string().min(2).max(120),
  business_name: z.string().min(2).max(160),
  client_email: z.string().email().max(150).optional().or(z.literal("")).nullable(),
  client_phone: z.string().max(30).optional().nullable(),
  client_address: z.string().max(300).optional().nullable(),
  lead_id: z.string().max(60).optional().nullable(),
  invoice_date: z.string().min(8).max(30).optional(),
  items: z
    .array(
      z.object({
        service: z.string().max(160).optional(),
        description: z.string().min(1).max(300),
        qty: z.coerce.number().positive().max(10000),
        rate: z.coerce.number().min(0).max(10000000),
      })
    )
    .min(1),
  payments: z.array(paymentTransactionSchema).optional(),
  discount_amount: z.coerce.number().min(0).max(10000000).default(0),
  gst_rate: z.coerce.number().min(0).max(28).default(0),
  payment_status: z.enum(["unpaid", "partial", "paid", "overdue"]).default("unpaid"),
  due_date: z.string().min(8).max(30),
  notes: z.string().max(1000).default(""),
});

export const updateInvoiceSchema = z.object({
  id: z.string().min(1),
  payment_status: z.enum(["unpaid", "partial", "paid", "overdue"]).optional(),
  notes: z.string().max(1000).optional(),
  add_payment: paymentTransactionSchema.optional(),
});

export const sendInvoiceEmailSchema = z.object({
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
});

export const createAgreementSchema = z.object({
  vertical: z.enum(["tapserve", "webcraft", "brandboost"]),
  client_name: z.string().min(2).max(120),
  business_name: z.string().min(2).max(160),
  client_email: z.string().email().max(150).optional().or(z.literal("")).nullable(),
  client_phone: z.string().max(30).optional().nullable(),
  client_address: z.string().max(300).optional().nullable(),
  title: z.string().min(3).max(200),
  scope_items: z.array(z.string().min(2).max(300)).min(1),
  contract_value: z.coerce.number().min(0).max(50000000),
  gst_applicable: z.boolean().default(false),
  discount_amount: z.coerce.number().min(0).max(10000000).default(0),
  effective_date: z.string().min(8).max(30),
  end_date: z.string().max(30).optional().nullable(),
  status: z.enum(["draft", "sent", "signed", "active", "expired"]).default("draft"),
  terms: z.string().max(3000).default(""),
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
  assignee: z.enum(["Tarun Singh", "Anirudh Singh", "Krishna Lodhi"]),
  vertical: z.enum(["tapserve", "webcraft", "brandboost", "internal"]).default("webcraft"),
  status: z.enum(["todo", "in_progress", "review", "done"]).default("todo"),
  needs_approval: z.boolean().default(false),
  due_date: z.string().min(8).max(30),
});

export const updateTaskSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["todo", "in_progress", "review", "done"]).optional(),
  needs_approval: z.boolean().optional(),
  approve: z.boolean().optional(),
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
