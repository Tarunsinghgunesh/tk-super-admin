import type { VaultRole } from "@/lib/rbac";

export type VerticalType = "tapserve" | "webcraft" | "brandboost";

export type PropertyStatus = "active" | "suspended" | "trial";
export type PaymentMode = "upi" | "cash";
export type LedgerStatus = "unpaid" | "settled";
export type AlertTone = "soft-chime" | "crisp-bell" | "alert-ping";
export type QrSourceType = "room" | "table";
export type DeviceType = "mobile" | "tablet" | "desktop";
export type CashbookEntryType = "income" | "expense";
export type CashbookCategory =
  | "Client Payment"
  | "Hosting/Domain"
  | "Ads"
  | "Software/API"
  | "Equipment"
  | "Travel"
  | "Bike Petrol"
  | "Salary/Team"
  | "Agency Fund"
  | "Misc";
export type CashbookPaymentMode = "upi" | "cash" | "bank";

export interface CashbookEntry {
  id: string;
  entry_type: CashbookEntryType;
  amount: number;
  party_name: string;
  category: CashbookCategory;
  vertical: VerticalType | "general";
  payment_mode: CashbookPaymentMode;
  entry_date: string;
  notes: string;
  created_at: string;
}

export interface ClientPlan {
  plan_name: string;
  description: string;
  qty: number;
  unit_price: number;
  amount: number;
}

export interface PaymentTransaction {
  id: string;
  date: string;
  method: string;
  utr_ref: string;
  amount: number;
  status: "SUCCESS" | "PENDING";
}

export interface TeamMemberAccessControl {
  enabled: boolean;
  otpLocked: boolean;
  lockedUntil: string | null;
  failedOtpCount: number;
  lastLockedIp?: string | null;
  updatedAt: string;
}

export interface AppSettings {
  id: string;
  global_commission_rate: number;
  default_suspension_message: string;
  default_upi_vpa: string;
  invoice_prefix: string;
  agreement_prefix: string;
  default_gst_rate: number;
  founder_name: string;
  company_name: string;
  company_address: string;
  company_phone: string;
  company_email: string;
  company_website: string;
  gst_udyam_note: string;
  document_footer_text: string;
  alert_chime_enabled: boolean;
  alert_tone: AlertTone;
  push_notifications_enabled: boolean;
  platform_fee_rate?: number;
  min_order_bill_for_fee?: number;
  default_markup_pct?: number;
  loyalty_target_points?: number;
  loyalty_reward_offer?: string;
  team_access_controls?: Record<string, TeamMemberAccessControl>;
  updated_at: string;
}

export interface Property {
  id: string;
  name: string;
  city: string;
  property_code: string;
  sync_code: string;
  commission_rate: number;
  status: PropertyStatus;
  suspension_reason: string | null;
  upi_id: string | null;
  contact_phone: string | null;
  contact_email: string | null;
  base_url: string;
  room_range: string;
  table_range: string;
  plans?: ClientPlan[];
  google_review_sent_at?: string | null;
  created_at: string;
}

export interface TapServeLedgerEntry {
  id: string;
  property_id: string;
  order_ref: string;
  base_total: number;
  display_mrp_total?: number;
  discount_given?: number;
  base_price_total?: number;
  platform_fee_applied?: number;
  guest_phone?: string | null;
  loyalty_point_awarded?: number;
  loyalty_reward_claimed?: boolean;
  commission_rate_applied: number;
  commission_amount: number;
  payment_mode: PaymentMode;
  status: LedgerStatus;
  created_at: string;
}

export interface QrScanEvent {
  id: string;
  property_id: string;
  source_type: QrSourceType;
  source_code: string;
  user_agent: string | null;
  device_type: DeviceType;
  scanned_at: string;
}

export interface WebCraftClient {
  id: string;
  client_name: string;
  business_name: string;
  phone: string | null;
  email: string | null;
  lead_id: string | null;
  domain: string;
  tech_stack: string;
  plans: ClientPlan[];
  payments: PaymentTransaction[];
  project_value: number;
  paid_amount: number;
  renewal_date: string;
  hosting_status: "healthy" | "expiring_soon" | "overdue" | "suspended";
  status: "active" | "maintenance" | "completed" | "paused";
  google_review_sent_at?: string | null;
  created_at: string;
}

export interface BrandBoostClient {
  id: string;
  client_name: string;
  business_name: string;
  phone: string | null;
  email: string | null;
  lead_id: string | null;
  plans: ClientPlan[];
  payments: PaymentTransaction[];
  monthly_retainer: number;
  meta_ad_spend: number;
  google_ad_spend: number;
  reels_committed: number;
  reels_delivered: number;
  roas: number;
  status: "active" | "onboarding" | "paused";
  campaign_notes: string;
  google_review_sent_at?: string | null;
  created_at: string;
}

export interface InvoiceLineItem {
  service?: string;
  description: string;
  qty: number;
  rate: number;
  amount: number;
}

export interface Invoice {
  id: string;
  invoice_number: string;
  vertical: VerticalType;
  client_name: string;
  business_name: string;
  client_email: string | null;
  client_phone: string | null;
  client_address: string | null;
  lead_id: string | null;
  invoice_date: string;
  prepared_by?: string;
  items: InvoiceLineItem[];
  payments: PaymentTransaction[];
  subtotal: number;
  discount_amount: number;
  gst_rate: number;
  gst_amount: number;
  total_amount: number;
  payment_status: "unpaid" | "partial" | "paid" | "overdue";
  due_date: string;
  notes: string;
  pdf_emailed_at?: string | null;
  google_review_sent_at?: string | null;
  review_service_tag?: string | null;
  review_channel?: "whatsapp" | "email" | null;
  recipient_mailbox?: string | null;
  created_at: string;
}

export interface Agreement {
  id: string;
  agreement_number: string;
  vertical: VerticalType;
  client_name: string;
  business_name: string;
  client_email: string | null;
  client_phone: string | null;
  client_address: string | null;
  prepared_by?: string;
  title: string;
  scope_items: string[];
  contract_value: number;
  gst_applicable: boolean;
  discount_amount: number;
  effective_date: string;
  end_date: string | null;
  status: "draft" | "sent" | "signed" | "active" | "expired";
  terms: string;
  pdf_emailed_at?: string | null;
  created_at: string;
}

export type TeamAgreementStatus = "draft" | "sent" | "acknowledged";

export interface TeamAgreement {
  id: string;
  agreement_number: string;
  member_id: string;
  member_name: TeamMember;
  member_email: string;
  member_role_label: string;
  title: string;
  effective_date: string;
  payout_notes: string;
  clauses: string[];
  terms: string;
  status: TeamAgreementStatus;
  sent_at?: string | null;
  sent_by?: string | null;
  acknowledged_at?: string | null;
  acknowledged_ip?: string | null;
  pdf_emailed_at?: string | null;
  prepared_by?: string;
  created_at: string;
  updated_at?: string;
}

export type InboxChannel = "gmail" | "whatsapp" | "instagram" | "website_lead";

export interface InboxMessage {
  id: string;
  channel: InboxChannel;
  sender_name: string;
  sender_handle: string;
  subject: string;
  preview: string;
  body: string;
  priority: "urgent" | "high" | "normal" | "low";
  is_read: boolean;
  reply_notes: string;
  status: "open" | "replied" | "archived";
  google_review_sent_at?: string | null;
  review_service_tag?: string | null;
  review_channel?: "whatsapp" | "email" | null;
  recipient_mailbox?: string | null;
  created_at: string;
}

export type TeamMember =
  | "Tarun Singh"
  | "Krishna Lodhi"
  | "Dinesh Suman"
  | "Anirudh Singh"
  | "Prince";

export type TaskWorkflowStatus =
  | "new"
  | "shoot"
  | "editing"
  | "review"
  | "delivered"
  | "paid"
  | "todo"
  | "in_progress"
  | "done";

export type TaskPriority = "urgent" | "high" | "normal" | "low";

export interface TeamTask {
  id: string;
  title: string;
  description: string;
  assignee: TeamMember;
  vertical: VerticalType | "internal";
  priority?: TaskPriority;
  status: TaskWorkflowStatus;
  needs_approval: boolean;
  approved_by: string | null;
  approved_at: string | null;
  accepted_at?: string | null;
  completed_at?: string | null;
  updated_at?: string | null;
  due_date: string;
  created_at: string;
}

export interface BikePetrolLog {
  id: string;
  date: string;
  rider: TeamMember;
  start_km: number;
  end_km: number;
  total_km: number;
  petrol_inr: number;
  purpose: string;
  recorded_by: string;
  created_at: string;
}

export interface TeamPayoutRecord {
  id: string;
  member_name: TeamMember;
  payout_type: "commission" | "salary" | "reimbursement" | "bonus";
  vertical: VerticalType | "general";
  gross_reference_amount: number;
  agency_fund_cut: number;
  amount: number;
  status: "pending" | "approved" | "paid";
  utr_ref: string | null;
  approved_by: string | null;
  paid_date: string | null;
  notes: string;
  created_at: string;
}

export interface CustomUpiPaymentLink {
  id: string;
  client_name: string;
  client_phone: string | null;
  client_email: string | null;
  service_label: string;
  vertical: VerticalType;
  amount: number;
  upi_uri: string;
  share_url: string;
  reference_no: string;
  status: "pending" | "verified" | "settled";
  utr_ref: string | null;
  created_by: string;
  created_by_role: VaultRole;
  created_at: string;
}

export interface QuickLink {
  id: string;
  label: string;
  slug: string;
  target_url: string;
  vertical: VerticalType | "internal";
  clicks: number;
  created_at: string;
}

export interface PushSubscriptionRecord {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  member_email?: string | null;
  member_name?: string | null;
  user_agent: string | null;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor: string;
  action: string;
  target: string;
  old_value: string | null;
  new_value: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface ReviewRequestRecord {
  id: string;
  client_name: string;
  contact_target: string;
  channel: "whatsapp" | "email";
  service_tag: string;
  review_url: string;
  source_type?: "inbox" | "invoice" | "client" | "manual" | null;
  source_id?: string | null;
  sent_by: string;
  sent_at: string;
}

export type CommsCategory =
  | "task"
  | "announcement"
  | "timetable"
  | "offer"
  | "news"
  | "update";

export type CommsPriority = "urgent" | "high" | "normal" | "low";
export type CommsChannel = "whatsapp" | "email" | "push" | "multi";
export type CommsDeliveryStatus = "queued" | "sent" | "opened_external" | "failed";
export type CommsAudience = "internal_team" | "client_shareable";

export interface CommunicationRecipient {
  name: string;
  role?: string;
  email?: string | null;
  phone?: string | null;
  status: CommsDeliveryStatus;
  detail?: string;
}

export interface FounderSealMeta {
  signed_by: string;
  designation: string;
  seal_id: string;
  valid_until?: string | null;
  signed_at: string;
}

export interface CommunicationLog {
  id: string;
  sender_name: string;
  sender_role: VaultRole;
  sender_email: string;
  sender_session_id: string;
  recipient_summary: string;
  recipients: CommunicationRecipient[];
  channel: CommsChannel;
  category: CommsCategory;
  priority: CommsPriority;
  audience: CommsAudience;
  subject: string;
  message_preview: string;
  full_message: string;
  attachment_filename: string | null;
  founder_seal: boolean;
  founder_seal_meta: FounderSealMeta | null;
  valid_until: string | null;
  delivery_status: CommsDeliveryStatus;
  provider_ref: string | null;
  deep_link: string | null;
  source_type: string | null;
  source_id: string | null;
  sent_at: string | null;
  created_at: string;
}

export type LeaveType = "casual" | "sick" | "emergency" | "half_day";
export type LeaveNoticeType = "advance" | "same_day_uninformed";
export type LeaveStatus = "pending" | "approved" | "rejected" | "cancelled";

export interface LeaveRequest {
  id: string;
  member_email: string;
  member_name: string;
  member_role: VaultRole;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  total_days: number;
  reason: string;
  handover_to: string | null;
  handover_notes: string | null;
  notice_type: LeaveNoticeType;
  status: LeaveStatus;
  approver_note: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface VaultDatabase {
  settings: AppSettings;
  properties: Property[];
  tapserve_ledger: TapServeLedgerEntry[];
  qr_scans: QrScanEvent[];
  webcraft_clients: WebCraftClient[];
  brandboost_clients: BrandBoostClient[];
  invoices: Invoice[];
  agreements: Agreement[];
  team_agreements?: TeamAgreement[];
  inbox_messages: InboxMessage[];
  team_tasks: TeamTask[];
  bike_petrol_logs: BikePetrolLog[];
  payout_records: TeamPayoutRecord[];
  custom_upi_links: CustomUpiPaymentLink[];
  review_requests: ReviewRequestRecord[];
  communication_logs?: CommunicationLog[];
  leave_requests?: LeaveRequest[];
  quick_links: QuickLink[];
  push_subscriptions: PushSubscriptionRecord[];
  audit_logs: AuditLog[];
  cashbook_entries: CashbookEntry[];
  counters: {
    invoice_seq: number;
    agreement_seq: number;
    team_agreement_seq?: number;
    property_seq: number;
  };
}
