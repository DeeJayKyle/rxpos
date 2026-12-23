-- RxPOS, 23 Dec 2026: the AI's shared medicine cache and each pharmacy's daily fair use (worker/gemini.ts), shift cash-ups
-- for the owner's evening summary (worker/cashups.ts), plan renewals (worker/billing.ts) and started trials
-- (worker/trial.ts). New tables only: no existing table or record changes. Works on D1 and on Turso (libSQL).
-- (worker/index.ts ensureSchema also creates them at runtime; this file documents them for `wrangler d1 migrations`.)
CREATE TABLE IF NOT EXISTS ai_drug_cache (k TEXT PRIMARY KEY, v TEXT NOT NULL, model TEXT, at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS ai_usage_daily (tenant TEXT NOT NULL, day TEXT NOT NULL, vision INTEGER NOT NULL DEFAULT 0, texts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (tenant, day));
CREATE TABLE IF NOT EXISTS shift_cashups (tenant TEXT NOT NULL, shift_id TEXT NOT NULL, branch_id TEXT, cashier TEXT, opened_at TEXT, closed_at TEXT NOT NULL, blind INTEGER NOT NULL DEFAULT 0,
    expected_cash INTEGER, counted_cash INTEGER, expected_mtn INTEGER, counted_mtn INTEGER, expected_airtel INTEGER, counted_airtel INTEGER, variance INTEGER, PRIMARY KEY (tenant, shift_id));
CREATE INDEX IF NOT EXISTS shift_cashups_day ON shift_cashups(tenant, closed_at);
CREATE TABLE IF NOT EXISTS subscription_invoices (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, provider TEXT NOT NULL, ref TEXT NOT NULL, phone TEXT, amount INTEGER NOT NULL, currency TEXT, plan_name TEXT, period TEXT,
    status TEXT NOT NULL, reason TEXT, txid TEXT, by_name TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, checked_at INTEGER NOT NULL DEFAULT 0,
    paid_from TEXT, paid_until TEXT, paid_at INTEGER, applied_at INTEGER);
CREATE INDEX IF NOT EXISTS subscription_invoices_tenant ON subscription_invoices(tenant, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_invoices_ref ON subscription_invoices(provider, ref);
CREATE TABLE IF NOT EXISTS trials (email_hash TEXT PRIMARY KEY, phone_hash TEXT NOT NULL UNIQUE, tenant TEXT NOT NULL, at INTEGER NOT NULL);
