-- TK Super Admin OS (vault.tkwebsolutions.in)
-- Multi-vertical Supabase PostgreSQL Schema with Row Level Security (RLS)
-- Founder: Tarun Singh | TK Web Solutions | Bharatpur, Rajasthan

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Global Application Settings
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.app_settings (
  id TEXT PRIMARY KEY DEFAULT 'default',
  global_commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 3.00 CHECK (global_commission_rate >= 0 AND global_commission_rate <= 50),
  default_upi_vpa TEXT NOT NULL DEFAULT 'tkwebsolutions@upi',
  founder_name TEXT NOT NULL DEFAULT 'Tarun Singh',
  company_name TEXT NOT NULL DEFAULT 'TK Web Solutions',
  company_address TEXT NOT NULL DEFAULT 'Brij Nagar, Bharatpur, Rajasthan - 321001',
  company_phone TEXT NOT NULL DEFAULT '+91 9079368240',
  company_website TEXT NOT NULL DEFAULT 'tkwebsolutions.in',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 2. TapServe Properties (Hotels / Cafes / Restaurants)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT 'Bharatpur',
  property_code TEXT NOT NULL UNIQUE,
  sync_code TEXT NOT NULL UNIQUE,
  commission_rate NUMERIC(5, 2) NOT NULL DEFAULT 3.00 CHECK (commission_rate >= 0 AND commission_rate <= 50),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'trial')),
  suspension_reason TEXT,
  upi_id TEXT,
  contact_phone TEXT,
  contact_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_properties_code_sync ON public.properties (property_code, sync_code);
CREATE INDEX IF NOT EXISTS idx_properties_status ON public.properties (status);

-- ---------------------------------------------------------------------------
-- 3. TapServe Order & Commission Ledger
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.tapserve_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  order_ref TEXT NOT NULL,
  base_total NUMERIC(12, 2) NOT NULL CHECK (base_total >= 0),
  commission_rate_applied NUMERIC(5, 2) NOT NULL CHECK (commission_rate_applied >= 0),
  commission_amount NUMERIC(12, 2) NOT NULL CHECK (commission_amount >= 0),
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('upi', 'cash')),
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'settled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tapserve_ledger_property ON public.tapserve_ledger (property_id);
CREATE INDEX IF NOT EXISTS idx_tapserve_ledger_status ON public.tapserve_ledger (status);
CREATE INDEX IF NOT EXISTS idx_tapserve_ledger_created ON public.tapserve_ledger (created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. WebCraft Clients (Websites, Apps & Hosting)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.webcraft_clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name TEXT NOT NULL,
  business_name TEXT NOT NULL,
  domain TEXT NOT NULL,
  tech_stack TEXT NOT NULL DEFAULT 'Next.js + Tailwind + Supabase',
  project_value NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (project_value >= 0),
  paid_amount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  renewal_date DATE NOT NULL,
  hosting_status TEXT NOT NULL DEFAULT 'healthy' CHECK (hosting_status IN ('healthy', 'expiring_soon', 'overdue', 'suspended')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'maintenance', 'completed', 'paused')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_webcraft_renewal ON public.webcraft_clients (renewal_date);

-- ---------------------------------------------------------------------------
-- 5. BrandBoost Clients (Social Media & Performance Marketing)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.brandboost_clients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name TEXT NOT NULL,
  business_name TEXT NOT NULL,
  monthly_retainer NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (monthly_retainer >= 0),
  meta_ad_spend NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (meta_ad_spend >= 0),
  google_ad_spend NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (google_ad_spend >= 0),
  reels_committed INTEGER NOT NULL DEFAULT 0 CHECK (reels_committed >= 0),
  reels_delivered INTEGER NOT NULL DEFAULT 0 CHECK (reels_delivered >= 0),
  roas NUMERIC(6, 2) NOT NULL DEFAULT 0 CHECK (roas >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'onboarding', 'paused')),
  campaign_notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 6. Official Invoices & Agreements
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.invoice_seq START 101;
CREATE SEQUENCE IF NOT EXISTS public.agreement_seq START 101;

CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number TEXT NOT NULL UNIQUE DEFAULT ('TK-INV-2026-' || LPAD(nextval('public.invoice_seq')::TEXT, 3, '0')),
  vertical TEXT NOT NULL CHECK (vertical IN ('tapserve', 'webcraft', 'brandboost')),
  client_name TEXT NOT NULL,
  business_name TEXT NOT NULL,
  client_email TEXT,
  client_phone TEXT,
  client_address TEXT,
  items JSONB NOT NULL DEFAULT '[]'::JSONB,
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0,
  gst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'partial', 'paid', 'overdue')),
  due_date DATE NOT NULL,
  notes TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.agreements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agreement_number TEXT NOT NULL UNIQUE DEFAULT ('TK-AGR-2026-' || LPAD(nextval('public.agreement_seq')::TEXT, 3, '0')),
  vertical TEXT NOT NULL CHECK (vertical IN ('tapserve', 'webcraft', 'brandboost')),
  client_name TEXT NOT NULL,
  business_name TEXT NOT NULL,
  client_email TEXT,
  client_phone TEXT,
  client_address TEXT,
  title TEXT NOT NULL,
  scope_items JSONB NOT NULL DEFAULT '[]'::JSONB,
  contract_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gst_applicable BOOLEAN NOT NULL DEFAULT FALSE,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  effective_date DATE NOT NULL,
  end_date DATE,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'signed', 'active', 'expired')),
  terms TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 7. Unified Inbox Messages
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.inbox_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  channel TEXT NOT NULL CHECK (channel IN ('gmail', 'whatsapp', 'instagram', 'website_lead')),
  sender_name TEXT NOT NULL,
  sender_handle TEXT NOT NULL,
  subject TEXT NOT NULL,
  preview TEXT NOT NULL,
  body TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('urgent', 'high', 'normal', 'low')),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  reply_notes TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'replied', 'archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_inbox_channel ON public.inbox_messages (channel, is_read);

-- ---------------------------------------------------------------------------
-- 8. Team Tasks & Approvals
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.team_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  assignee TEXT NOT NULL CHECK (assignee IN ('Tarun Singh', 'Anirudh Singh', 'Krishna Lodhi')),
  vertical TEXT NOT NULL DEFAULT 'webcraft' CHECK (vertical IN ('tapserve', 'webcraft', 'brandboost', 'internal')),
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'review', 'done')),
  needs_approval BOOLEAN NOT NULL DEFAULT FALSE,
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  due_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 9. Tracked Quick Links
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quick_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  label TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  target_url TEXT NOT NULL,
  vertical TEXT NOT NULL DEFAULT 'internal' CHECK (vertical IN ('tapserve', 'webcraft', 'brandboost', 'internal')),
  clicks INTEGER NOT NULL DEFAULT 0 CHECK (clicks >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- 10. Push Notification Subscriptions & Immutable Audit Logs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  ip_address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

-- Prevent updates/deletes on immutable audit_logs
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is immutable and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- ---------------------------------------------------------------------------
-- 11. Row Level Security (RLS) — Zero-Trust Default Deny for anon/authenticated
-- Service role key (server-side API routes only) bypasses RLS after strict founder auth.
-- ---------------------------------------------------------------------------
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tapserve_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.webcraft_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brandboost_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.agreements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbox_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quick_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Explicitly revoke direct anonymous/public access
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- Seed default settings row
INSERT INTO public.app_settings (id, global_commission_rate, default_upi_vpa)
VALUES ('default', 3.00, 'tkwebsolutions@upi')
ON CONFLICT (id) DO NOTHING;
