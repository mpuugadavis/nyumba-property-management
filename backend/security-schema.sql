CREATE TABLE IF NOT EXISTS auth_limits (
  key_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK(attempts >= 0)
);
CREATE TABLE IF NOT EXISTS account_tokens (
  token_hash TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES landlords(id),
  purpose TEXT NOT NULL CHECK(purpose IN ('reset','verify')),
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS account_tokens_owner ON account_tokens(owner_id,purpose);
