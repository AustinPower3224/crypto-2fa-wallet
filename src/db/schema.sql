CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  created_at INTEGER NOT NULL
);

-- Security/2FA settings, kept separate from the main users table so it's
-- easier to lock down with stricter access controls / auditing.
CREATE TABLE IF NOT EXISTS user_security (
  user_id TEXT PRIMARY KEY REFERENCES users(id),
  totp_encrypted_secret TEXT,        -- NULL until the user enrolls TOTP
  phone_number TEXT,                 -- NULL unless SMS 2FA is enabled
  preferred_2fa_method TEXT NOT NULL DEFAULT 'totp' CHECK (preferred_2fa_method IN ('totp', 'sms')),
  totp_enrolled_at INTEGER
);

-- References to key material held in an external KMS/HSM. We NEVER store
-- private key bytes in this database.
CREATE TABLE IF NOT EXISTS wallet_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  chain TEXT NOT NULL,
  address TEXT NOT NULL,
  private_key_ref TEXT NOT NULL,     -- KMS key id / HSM slot / derivation path
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_wallet_keys_user ON wallet_keys(user_id);

-- Audit log: every attempt to move funds, successful or not, for later review.
CREATE TABLE IF NOT EXISTS transfer_audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  chain TEXT NOT NULL,
  pending_tx_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('INITIATED', 'CONFIRMED', 'INVALID_CODE', 'CANCELLED', 'EXPIRED', 'ERROR')),
  tx_hash TEXT,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_user ON transfer_audit_log(user_id);
