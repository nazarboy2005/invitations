ALTER TABLE catalog_music_tracks
  ADD COLUMN deleted_at timestamptz;

ALTER TABLE catalog_music_overrides
  ADD COLUMN deleted_at timestamptz;

CREATE INDEX catalog_music_not_deleted_idx
  ON catalog_music_tracks(position, created_at)
  WHERE deleted_at IS NULL;
