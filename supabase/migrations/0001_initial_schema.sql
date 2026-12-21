-- ═══════════════════════════════════════════════════════════════════
-- Lumina · رُؤى — Initial Schema
-- Migration: 0001_initial_schema
-- ═══════════════════════════════════════════════════════════════════

-- ─── Extensions ────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─── Enums ─────────────────────────────────────────────────────────
CREATE TYPE room_status AS ENUM (
  'collecting', -- uploading phase
  'ready',      -- all locked, waiting for host to start
  'live',       -- contest running
  'paused',
  'finished',
  'cancelled'
);

CREATE TYPE member_role AS ENUM ('contestant', 'audience', 'host_only');
CREATE TYPE member_status AS ENUM ('invited', 'joined', 'removed', 'left');
CREATE TYPE round_phase AS ENUM ('countdown', 'voting', 'catch_up', 'tallying', 'results');

-- ─── profiles ──────────────────────────────────────────────────────
CREATE TABLE profiles (
  id            uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name  text NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 40),
  locale        text NOT NULL DEFAULT 'ar' CHECK (locale IN ('ar', 'en')),
  plan          text NOT NULL DEFAULT 'free',
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- ─── rooms ─────────────────────────────────────────────────────────
CREATE TABLE rooms (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  text NOT NULL UNIQUE,                        -- 6-char short code
  host_id               uuid NOT NULL REFERENCES profiles(id),
  title                 text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  status                room_status NOT NULL DEFAULT 'collecting',
  photos_per_member     int NOT NULL DEFAULT 5 CHECK (photos_per_member BETWEEN 3 AND 10),
  seconds_per_photo     int NOT NULL DEFAULT 30 CHECK (seconds_per_photo BETWEEN 10 AND 120),
  max_audience          int NOT NULL DEFAULT 3 CHECK (max_audience BETWEEN 0 AND 3),
  limits                jsonb NOT NULL DEFAULT '{}',               -- snapshot of plan limits at creation
  retention_until       timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);

-- ─── room_members ──────────────────────────────────────────────────
CREATE TABLE room_members (
  room_id    uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role       member_role NOT NULL DEFAULT 'contestant',
  status     member_status NOT NULL DEFAULT 'invited',
  locked     boolean NOT NULL DEFAULT false,  -- has locked their photos
  out_round  int,                             -- round they were eliminated (null = still in)
  joined_at  timestamptz,
  PRIMARY KEY (room_id, user_id)
);

-- ─── invites ───────────────────────────────────────────────────────
CREATE TABLE invites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id     uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,  -- sha256 of the actual token
  role        member_role NOT NULL DEFAULT 'contestant',
  expires_at  timestamptz NOT NULL DEFAULT (now() + INTERVAL '7 days'),
  max_uses    int,                   -- null = unlimited
  use_count   int NOT NULL DEFAULT 0,
  created_by  uuid NOT NULL REFERENCES profiles(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ─── photos ────────────────────────────────────────────────────────
-- Intentionally NO owner_id here — stored separately for anonymity
CREATE TABLE photos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id       uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  storage_path  text NOT NULL,   -- e.g. rooms/{roomId}/{photoUUID}.webp
  width         int,
  height        int,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ─── photo_owners ──────────────────────────────────────────────────
-- Separated to enforce read-time anonymity via RLS
CREATE TABLE photo_owners (
  photo_id   uuid PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
  owner_id   uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ─── rounds ────────────────────────────────────────────────────────
CREATE TABLE rounds (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id           uuid NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  number            int NOT NULL,
  phase             round_phase NOT NULL DEFAULT 'countdown',
  contestants_in    int NOT NULL,   -- how many competed
  qualifiers_out    int NOT NULL,   -- how many advance
  started_at        timestamptz,
  finished_at       timestamptz,
  UNIQUE (room_id, number)
);

-- ─── round_items ───────────────────────────────────────────────────
-- Server-generated random order for each round
CREATE TABLE round_items (
  round_id  uuid NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  photo_id  uuid NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  position  int NOT NULL,
  PRIMARY KEY (round_id, photo_id),
  UNIQUE (round_id, position)
);

-- ─── room_state ────────────────────────────────────────────────────
-- One row per room; this is the Realtime subscription target
CREATE TABLE room_state (
  room_id     uuid PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,
  phase       round_phase,
  round_no    int NOT NULL DEFAULT 0,
  item_pos    int NOT NULL DEFAULT 0,
  deadline_at timestamptz,
  paused      boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- ─── votes ─────────────────────────────────────────────────────────
CREATE TABLE votes (
  round_id  uuid NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  photo_id  uuid NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  voter_id  uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  score     int NOT NULL CHECK (score BETWEEN 1 AND 10),
  cast_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (round_id, photo_id, voter_id)
);

-- ─── round_results (snapshot after each round) ─────────────────────
CREATE TABLE round_results (
  round_id      uuid NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  contestant_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  rank          int NOT NULL,
  round_average numeric(5,3) NOT NULL,
  qualifies     boolean NOT NULL,
  PRIMARY KEY (round_id, contestant_id)
);

-- ─── photo_results (snapshot after each round) ─────────────────────
CREATE TABLE photo_results (
  round_id    uuid NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
  photo_id    uuid NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  average     numeric(5,3) NOT NULL,
  vote_count  int NOT NULL,
  PRIMARY KEY (round_id, photo_id)
);

-- ─── audit_log ─────────────────────────────────────────────────────
CREATE TABLE audit_log (
  id         bigserial PRIMARY KEY,
  room_id    uuid REFERENCES rooms(id) ON DELETE SET NULL,
  actor_id   uuid REFERENCES profiles(id) ON DELETE SET NULL,
  action     text NOT NULL,
  payload    jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ─── Indexes ───────────────────────────────────────────────────────
CREATE INDEX ON votes (round_id, photo_id);
CREATE INDEX ON round_items (round_id, position);
CREATE INDEX ON room_members (room_id, status);
CREATE INDEX ON photos (room_id);
CREATE INDEX ON audit_log (room_id, created_at DESC);

-- ─── Audit: no owner vote for their own photo ──────────────────────
-- This view MUST always return 0 rows — test it regularly
-- security_invoker = on: API users get RLS applied (no owner-rights bypass).
-- Run the audit from the SQL Editor (postgres role) to see the real result.
CREATE VIEW audit_self_votes WITH (security_invoker = on) AS
  SELECT v.*
  FROM votes v
  JOIN photo_owners po ON po.photo_id = v.photo_id
  WHERE v.voter_id = po.owner_id;

COMMENT ON VIEW audit_self_votes IS
  'Security audit: should ALWAYS return 0 rows. Any row is a critical bug.';
