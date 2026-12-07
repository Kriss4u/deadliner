-- Goals, votes and the reputation ledger.
--
-- Goal lifecycle:
--   active  -> (deadline passes, submitted)     -> voting
--   active  -> (deadline passes, not submitted) -> failed
--   voting  -> (voting ends, enough votes)      -> done | failed
--   voting  -> (voting ends, too few votes)     -> extended once, then unverified

CREATE TABLE goals (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id             bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title               text        NOT NULL CHECK (char_length(title) BETWEEN 5 AND 120),
  description         text        NOT NULL CHECK (char_length(description) BETWEEN 20 AND 5000),
  repo_owner          text        NOT NULL,
  repo_name           text        NOT NULL,
  demo_url            text,
  deadline_at         timestamptz NOT NULL,
  status              text        NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'voting', 'done', 'failed', 'unverified')),

  -- Submission (only before the deadline)
  submitted_at        timestamptz,
  submission_note     text CHECK (char_length(submission_note) <= 2000),
  submission_url      text,
  pinned_commit_sha   text,
  commits_during_goal integer,

  -- Voting and result
  voting_ends_at      timestamptz,
  voting_extended     boolean     NOT NULL DEFAULT false,
  votes_done          integer,
  votes_not_done      integer,
  resolved_at         timestamptz,

  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX goals_user_idx ON goals (user_id, created_at DESC);
CREATE INDEX goals_active_deadline_idx ON goals (deadline_at) WHERE status = 'active';
CREATE INDEX goals_voting_ends_idx ON goals (voting_ends_at) WHERE status = 'voting';
CREATE INDEX goals_resolved_idx ON goals (resolved_at DESC) WHERE resolved_at IS NOT NULL;

CREATE TABLE votes (
  goal_id    bigint      NOT NULL REFERENCES goals (id) ON DELETE CASCADE,
  user_id    bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  done       boolean     NOT NULL,
  -- A "not done" vote must explain why.
  reason     text CHECK (done OR char_length(reason) BETWEEN 10 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (goal_id, user_id)
);

CREATE INDEX votes_user_idx ON votes (user_id);

-- Every reputation change is recorded, so totals can be explained and recalculated.
CREATE TABLE reputation_events (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint      NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  goal_id    bigint      REFERENCES goals (id) ON DELETE SET NULL,
  delta      integer     NOT NULL,
  reason     text        NOT NULL CHECK (reason IN ('goal_done', 'goal_failed', 'goal_unverified', 'vote_agreed')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX reputation_events_user_idx ON reputation_events (user_id, created_at DESC);
