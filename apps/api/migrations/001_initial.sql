-- SPEC §7 and §11. Provider content is limited to place IDs. Labels are the
-- user's own words. Origins, coordinates and position history are not stored.

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO wayfinder_app;

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- SHA-256 of the cookie, so a leaked table can't be used to sign in.
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL,
  last_used_at timestamptz NOT NULL
);
CREATE INDEX sessions_last_used_at ON sessions (last_used_at);

CREATE TABLE trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'completed')),
  destination_place_id text NOT NULL,
  destination_label text NOT NULL CHECK (char_length(destination_label) <= 200),
  time_zone text NOT NULL,
  arrive_by timestamptz,
  created_at timestamptz NOT NULL,
  -- Lets child rows prove they belong to the same session as their trip.
  UNIQUE (id, session_id)
);
CREATE INDEX trips_session_id ON trips (session_id);

CREATE TABLE trip_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id uuid NOT NULL,
  session_id uuid NOT NULL,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 5),
  place_id text NOT NULL,
  label text NOT NULL CHECK (char_length(label) <= 200),
  category text NOT NULL
    CHECK (category IN ('fuel', 'ev_charging', 'coffee', 'pharmacy', 'grocery', 'other')),
  dwell_minutes integer NOT NULL CHECK (dwell_minutes BETWEEN 1 AND 240),
  FOREIGN KEY (trip_id, session_id) REFERENCES trips (id, session_id) ON DELETE CASCADE,
  -- Deferrable so stops can be reordered in one transaction.
  UNIQUE (trip_id, position) DEFERRABLE INITIALLY IMMEDIATE
);

CREATE TABLE preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  key text NOT NULL CHECK (key IN ('accessible_parking', 'open_on_arrival', 'quiet', 'other')),
  label text NOT NULL CHECK (char_length(label) <= 200),
  strength text NOT NULL CHECK (strength IN ('must', 'prefer')),
  created_at timestamptz NOT NULL
);
CREATE INDEX preferences_session_id ON preferences (session_id);

CREATE TABLE pending_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  -- null when the action would create the trip.
  trip_id uuid,
  kind text NOT NULL CHECK (kind IN ('save_trip', 'change_stops')),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  FOREIGN KEY (trip_id, session_id) REFERENCES trips (id, session_id) ON DELETE CASCADE
);
CREATE INDEX pending_actions_session_id ON pending_actions (session_id);
CREATE INDEX pending_actions_expires_at ON pending_actions (expires_at);

CREATE TABLE idempotency_keys (
  session_id uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  key text NOT NULL CHECK (char_length(key) <= 200),
  request_hash text NOT NULL,
  response_status integer NOT NULL,
  response_body jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (session_id, key)
);
CREATE INDEX idempotency_keys_expires_at ON idempotency_keys (expires_at);

-- Kept longer than sessions, so it holds nothing that identifies one.
CREATE TABLE evaluation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL,
  prompt_version text NOT NULL,
  outcome text NOT NULL,
  latency_ms integer NOT NULL CHECK (latency_ms >= 0),
  cost_usd numeric(10, 6)
);
CREATE INDEX evaluation_events_created_at ON evaluation_events (created_at);

GRANT SELECT, INSERT, UPDATE, DELETE
  ON sessions, trips, trip_stops, preferences, pending_actions, idempotency_keys, evaluation_events
  TO wayfinder_app;
