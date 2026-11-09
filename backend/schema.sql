PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS landlords (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  phone TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id), expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS properties (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  name TEXT NOT NULL, address TEXT NOT NULL, district TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'Residential', archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS units (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  property_id TEXT NOT NULL REFERENCES properties(id), number TEXT NOT NULL COLLATE NOCASE,
  rent INTEGER NOT NULL CHECK(rent > 0), unavailable INTEGER NOT NULL DEFAULT 0,
  UNIQUE(property_id, number)
);
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  name TEXT NOT NULL, phone TEXT NOT NULL, emergency_name TEXT NOT NULL DEFAULT '',
  emergency_phone TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS tenancies (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  tenant_id TEXT NOT NULL REFERENCES tenants(id), unit_id TEXT NOT NULL REFERENCES units(id),
  start_date TEXT NOT NULL, end_date TEXT, billing_start TEXT NOT NULL,
  rent INTEGER NOT NULL CHECK(rent > 0), frequency INTEGER NOT NULL CHECK(frequency IN (1,3,6,12)),
  CHECK(end_date IS NULL OR end_date > start_date), CHECK(billing_start >= start_date)
);
CREATE TRIGGER IF NOT EXISTS tenancy_conflict BEFORE INSERT ON tenancies BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM tenancies t WHERE t.unit_id = NEW.unit_id
    AND t.start_date < COALESCE(NEW.end_date,'9999-12-31')
    AND NEW.start_date < COALESCE(t.end_date,'9999-12-31')
  ) THEN RAISE(ABORT,'This unit already has an overlapping tenancy') END;
END;
CREATE TABLE IF NOT EXISTS charges (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  tenancy_id TEXT NOT NULL REFERENCES tenancies(id), period_start TEXT NOT NULL,
  period_end TEXT NOT NULL, due_date TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0),
  UNIQUE(tenancy_id, period_start)
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  tenancy_id TEXT NOT NULL REFERENCES tenancies(id), amount INTEGER NOT NULL CHECK(amount > 0),
  payment_date TEXT NOT NULL, notes TEXT NOT NULL, request_key TEXT NOT NULL,
  request_hash TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(owner_id, request_key)
);
CREATE TABLE IF NOT EXISTS allocations (
  id TEXT PRIMARY KEY, payment_id TEXT NOT NULL REFERENCES payments(id),
  charge_id TEXT NOT NULL REFERENCES charges(id), amount INTEGER NOT NULL CHECK(amount > 0),
  UNIQUE(payment_id,charge_id)
);
CREATE TABLE IF NOT EXISTS reversals (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id), reason TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id), number TEXT NOT NULL UNIQUE,
  snapshot TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  action TEXT NOT NULL, entity_id TEXT NOT NULL, details TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS charge_owner ON charges(owner_id, due_date);
CREATE INDEX IF NOT EXISTS payment_owner ON payments(owner_id, payment_date);
CREATE INDEX IF NOT EXISTS tenancy_owner ON tenancies(owner_id);
CREATE TABLE IF NOT EXISTS rent_rates (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  tenancy_id TEXT NOT NULL REFERENCES tenancies(id), effective_date TEXT NOT NULL,
  rent INTEGER NOT NULL CHECK(rent > 0), UNIQUE(tenancy_id,effective_date)
);
CREATE TABLE IF NOT EXISTS charge_voids (
  charge_id TEXT PRIMARY KEY REFERENCES charges(id), owner_id TEXT NOT NULL REFERENCES landlords(id),
  reason TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS billing_state (
  owner_id TEXT PRIMARY KEY REFERENCES landlords(id), through_date TEXT NOT NULL, refreshed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id), charge_id TEXT NOT NULL REFERENCES charges(id),
  kind TEXT NOT NULL, scheduled_date TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(owner_id,charge_id,kind)
);
CREATE TABLE IF NOT EXISTS record_notes (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  payment_id TEXT NOT NULL REFERENCES payments(id), note TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payment_corrections (
  id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id),
  original_payment_id TEXT NOT NULL UNIQUE REFERENCES payments(id),
  replacement_payment_id TEXT UNIQUE REFERENCES payments(id),
  reason TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS financial_reconciliations (
  owner_id TEXT PRIMARY KEY REFERENCES landlords(id), completed_at TEXT NOT NULL, details TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reconciliation_issues (
  payment_id TEXT PRIMARY KEY REFERENCES payments(id), owner_id TEXT NOT NULL REFERENCES landlords(id),
  issue TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL
);
INSERT OR IGNORE INTO schema_migrations VALUES (1,datetime('now'));
INSERT OR IGNORE INTO schema_migrations VALUES (2,datetime('now'));
CREATE INDEX IF NOT EXISTS rates_tenancy ON rent_rates(tenancy_id,effective_date);
CREATE INDEX IF NOT EXISTS units_owner_property ON units(owner_id,property_id);
CREATE INDEX IF NOT EXISTS tenants_owner_name ON tenants(owner_id,name);
CREATE INDEX IF NOT EXISTS allocations_charge ON allocations(charge_id);
CREATE INDEX IF NOT EXISTS payments_tenancy ON payments(owner_id,tenancy_id);
CREATE TRIGGER IF NOT EXISTS tenancy_update_conflict BEFORE UPDATE ON tenancies BEGIN
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM tenancies t WHERE t.id<>NEW.id AND t.unit_id=NEW.unit_id
    AND t.start_date < COALESCE(NEW.end_date,'9999-12-31')
    AND NEW.start_date < COALESCE(t.end_date,'9999-12-31')
  ) THEN RAISE(ABORT,'This unit already has an overlapping tenancy') END;
END;
CREATE TRIGGER IF NOT EXISTS immutable_payment_update BEFORE UPDATE ON payments BEGIN SELECT RAISE(ABORT,'Payments are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_payment_delete BEFORE DELETE ON payments BEGIN SELECT RAISE(ABORT,'Payments are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_receipt_update BEFORE UPDATE ON receipts BEGIN SELECT RAISE(ABORT,'Receipts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_receipt_delete BEFORE DELETE ON receipts BEGIN SELECT RAISE(ABORT,'Receipts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_charge_update BEFORE UPDATE ON charges BEGIN SELECT RAISE(ABORT,'Charges are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_charge_delete BEFORE DELETE ON charges BEGIN SELECT RAISE(ABORT,'Charges are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_allocation_update BEFORE UPDATE ON allocations BEGIN SELECT RAISE(ABORT,'Allocations are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_allocation_delete BEFORE DELETE ON allocations BEGIN SELECT RAISE(ABORT,'Allocations are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_reversal_update BEFORE UPDATE ON reversals BEGIN SELECT RAISE(ABORT,'Reversals are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_reversal_delete BEFORE DELETE ON reversals BEGIN SELECT RAISE(ABORT,'Reversals are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_audit_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT,'Audit is immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_audit_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT,'Audit is immutable'); END;

CREATE TABLE IF NOT EXISTS estate_profiles (owner_id TEXT PRIMARY KEY REFERENCES landlords(id), estate_name TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS deposit_events(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES landlords(id),tenancy_id TEXT NOT NULL REFERENCES tenancies(id),kind TEXT NOT NULL CHECK(kind IN ('received','opening','deduction','refund')),amount INTEGER NOT NULL CHECK(amount>0),event_date TEXT NOT NULL,notes TEXT NOT NULL,request_key TEXT NOT NULL,payload_hash TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(owner_id,request_key));
CREATE TRIGGER IF NOT EXISTS immutable_deposit_update BEFORE UPDATE ON deposit_events BEGIN SELECT RAISE(ABORT,'Deposit entries are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_deposit_delete BEFORE DELETE ON deposit_events BEGIN SELECT RAISE(ABORT,'Deposit entries are immutable'); END;
CREATE TABLE IF NOT EXISTS opening_balances(tenancy_id TEXT PRIMARY KEY REFERENCES tenancies(id),owner_id TEXT NOT NULL REFERENCES landlords(id),track_from TEXT NOT NULL,arrears INTEGER NOT NULL CHECK(arrears>=0),charge_id TEXT REFERENCES charges(id),created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tenant_imports(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES landlords(id),payload TEXT NOT NULL,payload_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,result TEXT);
CREATE TABLE IF NOT EXISTS landlord_subscriptions(owner_id TEXT PRIMARY KEY REFERENCES landlords(id),plan TEXT NOT NULL,unit_limit INTEGER NOT NULL,start_date TEXT NOT NULL,end_date TEXT NOT NULL,grace_days INTEGER NOT NULL,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS subscription_events(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES landlords(id),actor_id TEXT NOT NULL REFERENCES landlords(id),amount INTEGER NOT NULL CHECK(amount>=0),paid_on TEXT,details TEXT NOT NULL,request_key TEXT NOT NULL,payload_hash TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(owner_id,request_key));
CREATE TRIGGER IF NOT EXISTS immutable_subscription_event_update BEFORE UPDATE ON subscription_events BEGIN SELECT RAISE(ABORT,'Subscription history is immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_subscription_event_delete BEFORE DELETE ON subscription_events BEGIN SELECT RAISE(ABORT,'Subscription history is immutable'); END;

CREATE TABLE IF NOT EXISTS tenant_accounts(tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),owner_id TEXT NOT NULL REFERENCES landlords(id),account_ref TEXT NOT NULL UNIQUE,password_hash TEXT,activated_at TEXT,first_receipt_id TEXT NOT NULL REFERENCES receipts(id));
CREATE TABLE IF NOT EXISTS tenant_invitations(tenant_id TEXT PRIMARY KEY REFERENCES tenant_accounts(tenant_id),code_hash TEXT NOT NULL UNIQUE,encrypted_code BLOB NOT NULL,expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tenant_sessions(token_hash TEXT PRIMARY KEY,tenant_id TEXT NOT NULL REFERENCES tenant_accounts(tenant_id),expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tenant_session_policy(version INTEGER PRIMARY KEY);

CREATE TABLE IF NOT EXISTS deposit_deletions(event_id TEXT PRIMARY KEY REFERENCES deposit_events(id),owner_id TEXT NOT NULL REFERENCES landlords(id),reason TEXT NOT NULL,deleted_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS import_deletions(import_id TEXT PRIMARY KEY REFERENCES tenant_imports(id),owner_id TEXT NOT NULL REFERENCES landlords(id),reason TEXT NOT NULL,deleted_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS offline_operations(owner_id TEXT NOT NULL REFERENCES landlords(id),command_id TEXT NOT NULL,payload_hash TEXT NOT NULL,result TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(owner_id,command_id));

-- Billing migration 3: software purchases are separate from tenant cash receipts.
CREATE TABLE IF NOT EXISTS billing_config(id INTEGER PRIMARY KEY CHECK(id=1),settings TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS billing_checkouts(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES landlords(id),mode TEXT NOT NULL CHECK(mode IN ('live','test')),kind TEXT NOT NULL,package TEXT NOT NULL,cycle TEXT,amount INTEGER NOT NULL CHECK(amount>0),currency TEXT NOT NULL CHECK(currency='UGX'),status TEXT NOT NULL,founding INTEGER NOT NULL DEFAULT 0,expires_at INTEGER NOT NULL,provider TEXT NOT NULL,provider_reference TEXT,request_key TEXT NOT NULL,payload_hash TEXT NOT NULL,terms_version TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(owner_id,request_key));
CREATE INDEX IF NOT EXISTS checkout_allocation ON billing_checkouts(mode,founding,status,expires_at);
CREATE TABLE IF NOT EXISTS billing_payment_events(provider TEXT NOT NULL,event_id TEXT NOT NULL,transaction_id TEXT NOT NULL,checkout_id TEXT NOT NULL REFERENCES billing_checkouts(id),status TEXT NOT NULL,payload_hash TEXT NOT NULL,created_at TEXT NOT NULL,PRIMARY KEY(provider,event_id));
CREATE TABLE IF NOT EXISTS billing_transactions(id TEXT PRIMARY KEY,checkout_id TEXT NOT NULL UNIQUE REFERENCES billing_checkouts(id),owner_id TEXT NOT NULL REFERENCES landlords(id),mode TEXT NOT NULL,provider TEXT NOT NULL,transaction_id TEXT NOT NULL,status TEXT NOT NULL,amount INTEGER NOT NULL,currency TEXT NOT NULL,package TEXT NOT NULL,period_start TEXT,period_end TEXT,created_at TEXT NOT NULL,UNIQUE(mode,provider,transaction_id));
CREATE TABLE IF NOT EXISTS lifetime_licenses(owner_id TEXT NOT NULL REFERENCES landlords(id),mode TEXT NOT NULL CHECK(mode IN ('live','test')),checkout_id TEXT NOT NULL UNIQUE REFERENCES billing_checkouts(id),status TEXT NOT NULL,founding INTEGER NOT NULL,purchased_at TEXT NOT NULL,PRIMARY KEY(owner_id,mode));
CREATE TABLE IF NOT EXISTS billing_receipts(id TEXT PRIMARY KEY,transaction_id TEXT NOT NULL UNIQUE REFERENCES billing_transactions(id),owner_id TEXT NOT NULL REFERENCES landlords(id),snapshot TEXT NOT NULL,created_at TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS immutable_billing_receipt_update BEFORE UPDATE ON billing_receipts BEGIN SELECT RAISE(ABORT,'Purchase receipts are immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_billing_receipt_delete BEFORE DELETE ON billing_receipts BEGIN SELECT RAISE(ABORT,'Purchase receipts are immutable'); END;
CREATE TABLE IF NOT EXISTS sms_credits(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES landlords(id),mode TEXT NOT NULL,transaction_id TEXT NOT NULL UNIQUE REFERENCES billing_transactions(id),credits INTEGER NOT NULL CHECK(credits>0),created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sms_usage(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES landlords(id),request_key TEXT NOT NULL,payload_hash TEXT NOT NULL,cycle TEXT NOT NULL,included INTEGER NOT NULL CHECK(included IN (0,1)),purchased INTEGER NOT NULL CHECK(purchased IN (0,1)),recipient TEXT NOT NULL,body TEXT NOT NULL,status TEXT NOT NULL,provider_id TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(owner_id,request_key),CHECK(included+purchased=1));
CREATE INDEX IF NOT EXISTS sms_owner_cycle ON sms_usage(owner_id,cycle,status);
CREATE TABLE IF NOT EXISTS sms_segments(usage_id TEXT PRIMARY KEY REFERENCES sms_usage(id),included INTEGER NOT NULL CHECK(included>=0),purchased INTEGER NOT NULL CHECK(purchased>=0),CHECK(included+purchased>0));
CREATE TABLE IF NOT EXISTS sms_allowances(owner_id TEXT NOT NULL REFERENCES landlords(id),cycle TEXT NOT NULL,ends_on TEXT NOT NULL,credits INTEGER NOT NULL CHECK(credits>=0),created_at TEXT NOT NULL,PRIMARY KEY(owner_id,cycle));
CREATE TABLE IF NOT EXISTS billing_terms_acceptances(checkout_id TEXT PRIMARY KEY REFERENCES billing_checkouts(id),owner_id TEXT NOT NULL REFERENCES landlords(id),version TEXT NOT NULL,accepted_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sms_settings(owner_id TEXT PRIMARY KEY REFERENCES landlords(id),automatic INTEGER NOT NULL DEFAULT 0,consent INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sms_optouts(owner_id TEXT NOT NULL REFERENCES landlords(id),tenant_id TEXT NOT NULL REFERENCES tenants(id),PRIMARY KEY(owner_id,tenant_id));
CREATE TABLE IF NOT EXISTS sms_batches(id TEXT PRIMARY KEY,owner_id TEXT NOT NULL REFERENCES landlords(id),request_key TEXT NOT NULL,payload_hash TEXT NOT NULL,body TEXT NOT NULL,created_at TEXT NOT NULL,consent_at TEXT NOT NULL,UNIQUE(owner_id,request_key));
CREATE TABLE IF NOT EXISTS sms_batch_items(batch_id TEXT NOT NULL REFERENCES sms_batches(id),usage_id TEXT NOT NULL UNIQUE REFERENCES sms_usage(id),tenant_id TEXT NOT NULL REFERENCES tenants(id),PRIMARY KEY(batch_id,usage_id));
CREATE TABLE IF NOT EXISTS sms_delivery(usage_id TEXT PRIMARY KEY REFERENCES sms_usage(id),status TEXT NOT NULL,reported_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sms_provider_costs(usage_id TEXT PRIMARY KEY REFERENCES sms_usage(id),amount REAL NOT NULL CHECK(amount>=0),created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS storage_samples(day TEXT PRIMARY KEY,bytes INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sms_auto_days(owner_id TEXT NOT NULL,day TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(owner_id,day));
CREATE TABLE IF NOT EXISTS sms_auto_attempts(owner_id TEXT NOT NULL,tenant_id TEXT NOT NULL,day TEXT NOT NULL,status TEXT NOT NULL,PRIMARY KEY(owner_id,tenant_id,day));
CREATE INDEX IF NOT EXISTS billing_owner_history ON billing_transactions(owner_id,mode,status,period_start,period_end);
CREATE INDEX IF NOT EXISTS billing_checkout_owner ON billing_checkouts(owner_id,created_at);
CREATE TRIGGER IF NOT EXISTS immutable_sms_credit_update BEFORE UPDATE ON sms_credits BEGIN SELECT RAISE(ABORT,'SMS credit history is immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_sms_credit_delete BEFORE DELETE ON sms_credits BEGIN SELECT RAISE(ABORT,'SMS credit history is immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_billing_event_update BEFORE UPDATE ON billing_payment_events BEGIN SELECT RAISE(ABORT,'Payment verification history is immutable'); END;
CREATE TRIGGER IF NOT EXISTS immutable_billing_event_delete BEFORE DELETE ON billing_payment_events BEGIN SELECT RAISE(ABORT,'Payment verification history is immutable'); END;
INSERT OR IGNORE INTO schema_migrations VALUES (3,datetime('now'));
