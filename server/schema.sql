CREATE TABLE IF NOT EXISTS users (
  id          text PRIMARY KEY,
  username    text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  seen_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS connected_accounts (
  user_id                 text NOT NULL,
  provider                text NOT NULL CHECK (provider IN ('spotify', 'apple', 'youtube')),
  display_name            text,
  access_token_encrypted  text NOT NULL,
  refresh_token_encrypted text NOT NULL,
  expires_at              timestamptz NOT NULL,
  PRIMARY KEY (user_id, provider)
);

-- Artistes aimés ou écartés, et scènes choisies. Lié à la session, supprimable par le joueur.
CREATE TABLE IF NOT EXISTS taste_profiles (
  user_id     text PRIMARY KEY,
  data        jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tracks (
  id               text PRIMARY KEY,
  isrc             text,
  title            text NOT NULL,
  artists          text[] NOT NULL,
  album            text,
  year             int,
  popularity_score int,
  deezer_id        text,
  youtube_video_id text,
  cover_url        text
);
CREATE INDEX IF NOT EXISTS tracks_isrc_idx ON tracks (isrc);

CREATE TABLE IF NOT EXISTS games (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code   text NOT NULL,
  settings    jsonb NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS game_players (
  game_id  uuid NOT NULL REFERENCES games (id) ON DELETE CASCADE,
  user_id  text NOT NULL REFERENCES users (id),
  score    int NOT NULL,
  rank     int NOT NULL,
  PRIMARY KEY (game_id, user_id)
);

CREATE TABLE IF NOT EXISTS round_results (
  game_id         uuid NOT NULL REFERENCES games (id) ON DELETE CASCADE,
  round_number    int NOT NULL,
  track_id        text NOT NULL REFERENCES tracks (id),
  source_user_ids text[] NOT NULL,
  answers         jsonb NOT NULL,
  PRIMARY KEY (game_id, round_number)
);
