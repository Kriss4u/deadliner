-- Users sign in with GitHub. Profile data is copied from GitHub at sign-in,
-- the rest (email, 2FA, reputation) belongs to Deadliner.

CREATE EXTENSION IF NOT EXISTS citext;

CREATE TABLE users (
  id                      bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,

  -- GitHub identity
  github_id               bigint      NOT NULL UNIQUE,
  github_login            citext      NOT NULL UNIQUE,
  display_name            text,
  avatar_url              text,
  github_created_at       timestamptz NOT NULL,
  github_public_repos     integer     NOT NULL DEFAULT 0 CHECK (github_public_repos >= 0),

  -- Account security
  email                   citext UNIQUE,
  email_verified_at       timestamptz,
  totp_secret_enc         text,
  totp_enabled_at         timestamptz,
  totp_last_used_step     bigint,

  -- Progress
  reputation              integer     NOT NULL DEFAULT 0,
  current_streak          integer     NOT NULL DEFAULT 0 CHECK (current_streak >= 0),
  best_streak             integer     NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
  onboarding_completed_at timestamptz,

  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX users_reputation_idx ON users (reputation DESC);
