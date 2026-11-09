CREATE TABLE IF NOT EXISTS whatsapp_outbox (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id), receipt_id TEXT NOT NULL,
 request_key TEXT NOT NULL, payload_hash TEXT NOT NULL, recipient TEXT NOT NULL,
 status TEXT NOT NULL, provider_id TEXT, error_code TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
 updated_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE(owner_id,request_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS whatsapp_provider_id ON whatsapp_outbox(provider_id) WHERE provider_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS whatsapp_events (id TEXT PRIMARY KEY, received_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS tenant_documents (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES landlords(id), tenant_id TEXT NOT NULL REFERENCES tenants(id),
 name TEXT NOT NULL, content_type TEXT NOT NULL, size INTEGER NOT NULL, object_key TEXT NOT NULL UNIQUE,
 kind TEXT NOT NULL, status TEXT NOT NULL, consent_notice TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS tenant_document_quota ON tenant_documents(owner_id,status);
