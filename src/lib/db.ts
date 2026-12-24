import fs from "fs";
import path from "path";
import crypto from "crypto";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { createInitialSeed } from "./seed";
import {
  Agreement,
  AppSettings,
  AuditLog,
  BikePetrolLog,
  BrandBoostClient,
  CashbookEntry,
  CommunicationLog,
  CustomUpiPaymentLink,
  InboxMessage,
  Invoice,
  LeaveRequest,
  Property,
  PushSubscriptionRecord,
  QrScanEvent,
  QuickLink,
  ReviewRequestRecord,
  TapServeLedgerEntry,
  TeamAgreement,
  TeamPayoutRecord,
  TeamTask,
  VaultDatabase,
  WebCraftClient,
} from "@/types/vault";

const LOCAL_DB_DIR = path.join(process.cwd(), ".data");
const LOCAL_DB_PATH = path.join(LOCAL_DB_DIR, "tk-vault-db.json");

const globalVaultMemory = globalThis as unknown as {
  __tkMemoryVaultDb?: VaultDatabase;
};

function isReadOnlyRuntime(): boolean {
  return Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
}

let supabaseAdminClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return Boolean(url && key && url.startsWith("https://"));
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!supabaseAdminClient) {
    supabaseAdminClient = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      { auth: { persistSession: false, autoRefreshToken: false } }
    );
  }
  return supabaseAdminClient;
}

function normalizeVaultDatabase(rawDb: Partial<VaultDatabase>): VaultDatabase {
  const seed = createInitialSeed();
  const mergedSettings: AppSettings = {
    ...seed.settings,
    ...(rawDb.settings || {}),
    platform_fee_rate: Number(
      rawDb.settings?.platform_fee_rate ?? seed.settings.platform_fee_rate ?? 3.0
    ),
    min_order_bill_for_fee: Number(
      rawDb.settings?.min_order_bill_for_fee ?? seed.settings.min_order_bill_for_fee ?? 500
    ),
    default_markup_pct: Number(
      rawDb.settings?.default_markup_pct ?? seed.settings.default_markup_pct ?? 10.0
    ),
    loyalty_target_points: Number(
      rawDb.settings?.loyalty_target_points ?? seed.settings.loyalty_target_points ?? 5
    ),
    loyalty_reward_offer:
      rawDb.settings?.loyalty_reward_offer ||
      seed.settings.loyalty_reward_offer ||
      "10% OFF next bill",
  };
  const normalizedProperties: Property[] = (rawDb.properties ?? seed.properties).map((p) => ({
    ...p,
    base_url: p.base_url || "https://tapserve.tkwebsolutions.in",
    room_range: p.room_range || "101-110",
    table_range: p.table_range || "T01-T06",
    plans: Array.isArray(p.plans) ? p.plans : [],
  }));

  const normalizedWebcraft: WebCraftClient[] = (
    rawDb.webcraft_clients ?? seed.webcraft_clients
  ).map((w) => ({
    ...w,
    phone: w.phone ?? null,
    email: w.email ?? null,
    lead_id: w.lead_id ?? null,
    plans: Array.isArray(w.plans) ? w.plans : [],
    payments: Array.isArray(w.payments) ? w.payments : [],
  }));

  const normalizedBrandboost: BrandBoostClient[] = (
    rawDb.brandboost_clients ?? seed.brandboost_clients
  ).map((b) => ({
    ...b,
    phone: b.phone ?? null,
    email: b.email ?? null,
    lead_id: b.lead_id ?? null,
    plans: Array.isArray(b.plans) ? b.plans : [],
    payments: Array.isArray(b.payments) ? b.payments : [],
  }));

  const normalizedInvoices: Invoice[] = (rawDb.invoices ?? seed.invoices).map((inv) => ({
    ...inv,
    lead_id: inv.lead_id ?? null,
    invoice_date: inv.invoice_date || inv.created_at?.slice(0, 10) || new Date().toISOString().slice(0, 10),
    items: Array.isArray(inv.items) ? inv.items : [],
    payments: Array.isArray(inv.payments) ? inv.payments : [],
  }));

  const normalizedLedger: TapServeLedgerEntry[] = (
    rawDb.tapserve_ledger ?? seed.tapserve_ledger
  ).map((l) => {
    const basePrice = Number(l.base_price_total ?? l.base_total ?? 0);
    const feeApplied = Number(l.platform_fee_applied ?? l.commission_amount ?? 0);
    return {
      ...l,
      base_total: Number(l.base_total ?? basePrice),
      base_price_total: basePrice,
      display_mrp_total: Number(l.display_mrp_total ?? basePrice),
      discount_given: Number(l.discount_given ?? 0),
      platform_fee_applied: feeApplied,
      commission_amount: Number(l.commission_amount ?? feeApplied),
      guest_phone: l.guest_phone ?? null,
      loyalty_point_awarded: Number(l.loyalty_point_awarded ?? 0),
      loyalty_reward_claimed: Boolean(l.loyalty_reward_claimed),
    };
  });

  return {
    settings: mergedSettings,
    properties: normalizedProperties,
    tapserve_ledger: normalizedLedger,
    qr_scans: rawDb.qr_scans ?? seed.qr_scans,
    webcraft_clients: normalizedWebcraft,
    brandboost_clients: normalizedBrandboost,
    invoices: normalizedInvoices,
    agreements: rawDb.agreements ?? seed.agreements,
    team_agreements: Array.isArray(rawDb.team_agreements)
      ? rawDb.team_agreements
      : [],
    inbox_messages: rawDb.inbox_messages ?? seed.inbox_messages,
    team_tasks: rawDb.team_tasks ?? seed.team_tasks,
    bike_petrol_logs: Array.isArray(rawDb.bike_petrol_logs)
      ? rawDb.bike_petrol_logs
      : [],
    payout_records: Array.isArray(rawDb.payout_records)
      ? rawDb.payout_records
      : [],
    custom_upi_links: Array.isArray(rawDb.custom_upi_links)
      ? rawDb.custom_upi_links
      : [],
    review_requests: Array.isArray(rawDb.review_requests)
      ? rawDb.review_requests
      : [],
    communication_logs: Array.isArray(rawDb.communication_logs)
      ? rawDb.communication_logs
      : [],
    leave_requests: Array.isArray(rawDb.leave_requests)
      ? rawDb.leave_requests
      : [],
    quick_links: rawDb.quick_links ?? seed.quick_links,
    push_subscriptions: rawDb.push_subscriptions ?? seed.push_subscriptions,
    cashbook_entries: Array.isArray(rawDb.cashbook_entries)
      ? rawDb.cashbook_entries
      : [],
    audit_logs: rawDb.audit_logs ?? seed.audit_logs,
    counters: {
      ...seed.counters,
      ...(rawDb.counters || {}),
    },
  };
}

function readLocalDb(): VaultDatabase {
  if (isReadOnlyRuntime()) {
    if (!globalVaultMemory.__tkMemoryVaultDb) {
      globalVaultMemory.__tkMemoryVaultDb = createInitialSeed();
    }
    return globalVaultMemory.__tkMemoryVaultDb;
  }

  try {
    fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
    if (!fs.existsSync(LOCAL_DB_PATH)) {
      const seed = createInitialSeed();
      fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(seed, null, 2), "utf8");
      return seed;
    }
    const raw = fs.readFileSync(LOCAL_DB_PATH, "utf8");
    return normalizeVaultDatabase(JSON.parse(raw) as Partial<VaultDatabase>);
  } catch {
    if (!globalVaultMemory.__tkMemoryVaultDb) {
      globalVaultMemory.__tkMemoryVaultDb = createInitialSeed();
    }
    return globalVaultMemory.__tkMemoryVaultDb;
  }
}

function writeLocalDb(db: VaultDatabase): void {
  globalVaultMemory.__tkMemoryVaultDb = db;
  if (isReadOnlyRuntime()) {
    return;
  }
  try {
    fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
    const tempPath = `${LOCAL_DB_PATH}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), "utf8");
    fs.renameSync(tempPath, LOCAL_DB_PATH);
  } catch (err) {
    console.error("[LOCAL_DB_WRITE_SKIPPED]", err);
  }
}

export async function loadVaultSnapshot(): Promise<VaultDatabase> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return readLocalDb();
  }

  const [
    settingsRes,
    propsRes,
    ledgerRes,
    scansRes,
    webRes,
    brandRes,
    invRes,
    agrRes,
    teamAgrRes,
    inboxRes,
    tasksRes,
    petrolRes,
    payoutsRes,
    upiLinksRes,
    reviewsRes,
    commsRes,
    leavesRes,
    linksRes,
    pushRes,
    cashbookRes,
    auditRes,
  ] = await Promise.all([
    sb.from("app_settings").select("*").eq("id", "default").maybeSingle(),
    sb.from("properties").select("*").order("created_at", { ascending: false }),
    sb.from("tapserve_ledger").select("*").order("created_at", { ascending: false }),
    sb.from("qr_scans").select("*").order("scanned_at", { ascending: false }).limit(1000),
    sb.from("webcraft_clients").select("*").order("created_at", { ascending: false }),
    sb.from("brandboost_clients").select("*").order("created_at", { ascending: false }),
    sb.from("invoices").select("*").order("created_at", { ascending: false }),
    sb.from("agreements").select("*").order("created_at", { ascending: false }),
    sb.from("team_agreements").select("*").order("created_at", { ascending: false }),
    sb.from("inbox_messages").select("*").order("created_at", { ascending: false }),
    sb.from("team_tasks").select("*").order("created_at", { ascending: false }),
    sb.from("bike_petrol_logs").select("*").order("date", { ascending: false }),
    sb.from("payout_records").select("*").order("created_at", { ascending: false }),
    sb.from("custom_upi_links").select("*").order("created_at", { ascending: false }),
    sb.from("review_requests").select("*").order("sent_at", { ascending: false }).limit(200),
    sb.from("communication_logs").select("*").order("created_at", { ascending: false }).limit(400),
    sb.from("leave_requests").select("*").order("created_at", { ascending: false }).limit(300),
    sb.from("quick_links").select("*").order("created_at", { ascending: false }),
    sb.from("push_subscriptions").select("*").order("created_at", { ascending: false }),
    sb.from("cashbook_entries").select("*").order("entry_date", { ascending: false }).order("created_at", { ascending: false }),
    sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(250),
  ]);

  const fallback = createInitialSeed();
  return normalizeVaultDatabase({
    settings: (settingsRes.data as AppSettings) || fallback.settings,
    properties: (propsRes.data as Property[]) || [],
    tapserve_ledger: (ledgerRes.data as TapServeLedgerEntry[]) || [],
    qr_scans: (scansRes.data as QrScanEvent[]) || [],
    webcraft_clients: (webRes.data as WebCraftClient[]) || [],
    brandboost_clients: (brandRes.data as BrandBoostClient[]) || [],
    invoices: (invRes.data as Invoice[]) || [],
    agreements: (agrRes.data as Agreement[]) || [],
    team_agreements: teamAgrRes.error ? [] : ((teamAgrRes.data as TeamAgreement[]) || []),
    inbox_messages: (inboxRes.data as InboxMessage[]) || [],
    team_tasks: (tasksRes.data as TeamTask[]) || [],
    bike_petrol_logs: petrolRes.error ? [] : ((petrolRes.data as BikePetrolLog[]) || []),
    payout_records: payoutsRes.error ? [] : ((payoutsRes.data as TeamPayoutRecord[]) || []),
    custom_upi_links: upiLinksRes.error ? [] : ((upiLinksRes.data as CustomUpiPaymentLink[]) || []),
    review_requests: reviewsRes.error ? [] : ((reviewsRes.data as ReviewRequestRecord[]) || []),
    communication_logs: commsRes.error ? [] : ((commsRes.data as CommunicationLog[]) || []),
    leave_requests: leavesRes.error ? [] : ((leavesRes.data as LeaveRequest[]) || []),
    quick_links: (linksRes.data as QuickLink[]) || [],
    push_subscriptions: (pushRes.data as PushSubscriptionRecord[]) || [],
    cashbook_entries: cashbookRes.error ? [] : ((cashbookRes.data as CashbookEntry[]) || []),
    audit_logs: (auditRes.data as AuditLog[]) || [],
    counters: {
      invoice_seq: (invRes.data?.length || 0) + 100,
      agreement_seq: (agrRes.data?.length || 0) + 100,
      team_agreement_seq: (teamAgrRes.data?.length || 0) + 100,
      property_seq: (propsRes.data?.length || 0) + 100,
    },
  });
}

export async function recordAuditLog(entry: {
  actor: string;
  action: string;
  target: string;
  old_value?: string | null;
  new_value?: string | null;
  ip_address?: string | null;
}): Promise<AuditLog> {
  const log: AuditLog = {
    id: crypto.randomUUID(),
    actor: entry.actor,
    action: entry.action,
    target: entry.target,
    old_value: entry.old_value ?? null,
    new_value: entry.new_value ?? null,
    ip_address: entry.ip_address ?? null,
    created_at: new Date().toISOString(),
  };

  const sb = getSupabaseAdmin();
  if (sb) {
    try {
      const { data, error } = await sb.from("audit_logs").insert(log).select().single();
      if (!error && data) return data as AuditLog;
      if (error) {
        console.error("[AUDIT_LOG_SUPABASE_ERROR]", error.message);
      }
    } catch (err) {
      console.error("[AUDIT_LOG_SUPABASE_EXCEPTION]", err);
    }
  }

  try {
    const db = readLocalDb();
    db.audit_logs.unshift(log);
    if (db.audit_logs.length > 500) {
      db.audit_logs = db.audit_logs.slice(0, 500);
    }
    writeLocalDb(db);
  } catch (err) {
    console.error("[AUDIT_LOG_FALLBACK_ERROR]", err);
  }
  return log;
}

export async function mutateLocalOrSupabase<T>(
  supabaseHandler: (sb: SupabaseClient) => Promise<T>,
  localHandler: (db: VaultDatabase) => T
): Promise<T> {
  const sb = getSupabaseAdmin();
  if (sb) {
    return supabaseHandler(sb);
  }
  const db = readLocalDb();
  const result = localHandler(db);
  writeLocalDb(db);
  return result;
}
