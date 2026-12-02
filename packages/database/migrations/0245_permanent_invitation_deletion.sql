-- Minimal markers prevent browser recovery or late writes from reviving purged IDs.
CREATE TABLE deleted_invitation_ids (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id),
  deleted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deleted_invitation_ids_owner ON deleted_invitation_ids(owner_id);
CREATE FUNCTION reject_purged_invitation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM deleted_invitation_ids WHERE id=NEW.id) THEN
    RAISE EXCEPTION 'Invitation permanently deleted' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invitations_reject_purged BEFORE INSERT OR UPDATE ON invitations
  FOR EACH ROW EXECUTE FUNCTION reject_purged_invitation();
