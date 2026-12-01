CREATE TABLE catalog_music_overrides (
  track_id text PRIMARY KEY,
  active boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
