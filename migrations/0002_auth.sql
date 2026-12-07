-- Sessions, email verification and 2FA recovery codes.
-- Secrets (session tokens, email tokens, recovery codes) are stored only as SHA-256 hashes:
-- a leaked database does not let anyone sign in.

ALTER TABLE users
  ADD COLUMN signup_ip_hash bytea,
  ADD COLUMN rules_accepted_at timestamptz;

CREATE INDEX users_signup_ip_idx ON users (signup_ip_hash, created_at);

CREATE TABLE sessions (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  token_hash    bytea       NOT NULL UNIQUE,
  user_id       bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  -- 'mfa'  = GitHub sign-in done, waiting for the 2FA code
  -- 'full' = fully signed in
  stage         text        NOT NULL CHECK (stage IN ('mfa', 'full')),
  csrf_token    text        NOT NULL,
  mfa_attempts  integer     NOT NULL DEFAULT 0,
  user_agent    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL
);

CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE email_verifications (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  email       citext      NOT NULL,
  token_hash  bytea       NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);

CREATE INDEX email_verifications_user_idx ON email_verifications (user_id, created_at DESC);

CREATE TABLE recovery_codes (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  code_hash  bytea       NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);
