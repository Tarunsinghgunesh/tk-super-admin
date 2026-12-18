import fs from "fs";
import path from "path";
import crypto from "crypto";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { createInitialSeed } from "./seed";
import {
  Agreement,
  AppSettings,
  AuditLog,
  BrandBoostClient,
  InboxMessage,
  Invoice,
  Property,
  PushSubscriptionRecord,
  QuickLink,
  TapServeLedgerEntry,
  TeamTask,
  VaultDatabase,
  WebCraftClient,
} from "@/types/vault";

const LOCAL_DB_DIR = path.join(process.cwd(), ".data");
const LOCAL_DB_PATH = path.join(LOCAL_DB_DIR, "tk-vault-db.json");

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

function readLocalDb(): VaultDatabase {
  fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  if (!fs.existsSync(LOCAL_DB_PATH)) {
    const seed = createInitialSeed();
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(seed, null, 2), "utf8");
    return seed;
  }
  try {
    const raw = fs.readFileSync(LOCAL_DB_PATH, "utf8");
    return JSON.parse(raw) as VaultDatabase;
  } catch {
    const seed = createInitialSeed();
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(seed, null, 2), "utf8");
    return seed;
  }
}

function writeLocalDb(db: VaultDatabase): void {
  fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  const tempPath = `${LOCAL_DB_PATH}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(tempPath, LOCAL_DB_PATH);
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
    webRes,
    brandRes,
    invRes,
    agrRes,
    inboxRes,
    tasksRes,
    linksRes,
    pushRes,
    auditRes,
  ] = await Promise.all([
    sb.from("app_settings").select("*").eq("id", "default").maybeSingle(),
    sb.from("properties").select("*").order("created_at", { ascending: false }),
    sb.from("tapserve_ledger").select("*").order("created_at", { ascending: false }),
    sb.from("webcraft_clients").select("*").order("created_at", { ascending: false }),
    sb.from("brandboost_clients").select("*").order("created_at", { ascending: false }),
    sb.from("invoices").select("*").order("created_at", { ascending: false }),
    sb.from("agreements").select("*").order("created_at", { ascending: false }),
    sb.from("inbox_messages").select("*").order("created_at", { ascending: false }),
    sb.from("team_tasks").select("*").order("created_at", { ascending: false }),
    sb.from("quick_links").select("*").order("created_at", { ascending: false }),
    sb.from("push_subscriptions").select("*").order("created_at", { ascending: false }),
    sb.from("audit_logs").select("*").order("created_at", { ascending: false }).limit(250),
  ]);

  const fallback = createInitialSeed();
  return {
    settings: (settingsRes.data as AppSettings) || fallback.settings,
    properties: (propsRes.data as Property[]) || [],
    tapserve_ledger: (ledgerRes.data as TapServeLedgerEntry[]) || [],
    webcraft_clients: (webRes.data as WebCraftClient[]) || [],
    brandboost_clients: (brandRes.data as BrandBoostClient[]) || [],
    invoices: (invRes.data as Invoice[]) || [],
    agreements: (agrRes.data as Agreement[]) || [],
    inbox_messages: (inboxRes.data as InboxMessage[]) || [],
    team_tasks: (tasksRes.data as TeamTask[]) || [],
    quick_links: (linksRes.data as QuickLink[]) || [],
    push_subscriptions: (pushRes.data as PushSubscriptionRecord[]) || [],
    audit_logs: (auditRes.data as AuditLog[]) || [],
    counters: {
      invoice_seq: (invRes.data?.length || 0) + 100,
      agreement_seq: (agrRes.data?.length || 0) + 100,
      property_seq: (propsRes.data?.length || 0) + 100,
    },
  };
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
    const { data, error } = await sb.from("audit_logs").insert(log).select().single();
    if (!error && data) return data as AuditLog;
  }

  const db = readLocalDb();
  db.audit_logs.unshift(log);
  if (db.audit_logs.length > 500) {
    db.audit_logs = db.audit_logs.slice(0, 500);
  }
  writeLocalDb(db);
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
