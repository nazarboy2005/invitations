-- Completion delivery is an account notification, not a browsing-time payment scan.
ALTER TABLE users ADD COLUMN unseen_completion_count integer NOT NULL DEFAULT 0
  CHECK (unseen_completion_count >= 0);
ALTER TABLE invitation_completion_notices
  ADD COLUMN withdrawn_at timestamptz,
  ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
DROP INDEX invitation_completion_notices_unseen;
CREATE INDEX invitation_completion_notices_unseen
  ON invitation_completion_notices(owner_id,created_at,id)
  WHERE shown_at IS NULL AND withdrawn_at IS NULL;

-- Atomic deltas avoid losing a concurrent new notice when another is acknowledged.
CREATE FUNCTION maintain_invitation_completion_count() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE delta integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    delta := (NEW.shown_at IS NULL AND NEW.withdrawn_at IS NULL)::int;
  ELSIF TG_OP = 'DELETE' THEN
    delta := -(OLD.shown_at IS NULL AND OLD.withdrawn_at IS NULL)::int;
  ELSE
    IF NEW.owner_id IS DISTINCT FROM OLD.owner_id THEN
      RAISE EXCEPTION 'Completion owner is immutable';
    END IF;
    delta := (NEW.shown_at IS NULL AND NEW.withdrawn_at IS NULL)::int
      - (OLD.shown_at IS NULL AND OLD.withdrawn_at IS NULL)::int;
  END IF;
  IF delta <> 0 THEN
    UPDATE users SET unseen_completion_count=unseen_completion_count+delta
      WHERE id=CASE WHEN TG_OP='DELETE' THEN OLD.owner_id ELSE NEW.owner_id END;
  END IF;
  RETURN NULL;
END $$;

-- Retain acknowledgement history, but never announce refunded/deleted purchases.
UPDATE invitation_completion_notices n SET withdrawn_at=now()
WHERE EXISTS(SELECT 1 FROM invitations i WHERE i.id=n.invitation_id AND i.status='deleted')
  OR (n.payment_order_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM payment_orders p WHERE p.id=n.payment_order_id
      AND p.status='SUCCEEDED' AND p.verified_at IS NOT NULL));
UPDATE users u SET unseen_completion_count=(SELECT count(*)
  FROM invitation_completion_notices n WHERE n.owner_id=u.id
    AND n.shown_at IS NULL AND n.withdrawn_at IS NULL);
CREATE TRIGGER invitation_completion_count
  AFTER INSERT OR UPDATE OR DELETE ON invitation_completion_notices
  FOR EACH ROW EXECUTE FUNCTION maintain_invitation_completion_count();

CREATE FUNCTION record_payment_completion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='SUCCEEDED' AND NEW.verified_at IS NOT NULL THEN
    INSERT INTO invitation_completion_notices(id,owner_id,invitation_id,payment_order_id,created_at)
      SELECT NEW.id,NEW.owner_id,NEW.invitation_id,NEW.id,NEW.verified_at
      FROM invitations i WHERE i.id=NEW.invitation_id AND i.owner_id=NEW.owner_id AND i.status<>'deleted'
      ON CONFLICT(id) DO NOTHING;
  ELSE
    UPDATE invitation_completion_notices SET withdrawn_at=COALESCE(withdrawn_at,now())
      WHERE payment_order_id=NEW.id AND withdrawn_at IS NULL;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER payment_completion_recorded
  AFTER INSERT OR UPDATE OF status,verified_at ON payment_orders
  FOR EACH ROW EXECUTE FUNCTION record_payment_completion();

CREATE FUNCTION record_admin_invitation_completion(invitation uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO invitation_completion_notices(id,owner_id,invitation_id,admin_grant_id)
    SELECT g.id,g.owner_id,g.invitation_id,g.id FROM admin_invitation_grants g
    JOIN invitations i ON i.id=g.invitation_id AND i.owner_id=g.owner_id
    WHERE i.id=invitation AND i.status<>'deleted' AND g.template_id=i.template_id
      AND (i.status='published' OR i.data->>'imageExportedAt' IS NOT NULL)
    ON CONFLICT(id) DO NOTHING;
$$;
CREATE FUNCTION record_invitation_completion_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='deleted' THEN
    UPDATE invitation_completion_notices SET withdrawn_at=now()
      WHERE invitation_id=NEW.id AND withdrawn_at IS NULL;
  ELSIF NEW.status IS DISTINCT FROM OLD.status
    OR NEW.data->>'imageExportedAt' IS DISTINCT FROM OLD.data->>'imageExportedAt' THEN
    PERFORM record_admin_invitation_completion(NEW.id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER invitation_completion_recorded AFTER UPDATE OF status,data ON invitations
  FOR EACH ROW EXECUTE FUNCTION record_invitation_completion_transition();
CREATE FUNCTION record_existing_admin_completion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM record_admin_invitation_completion(NEW.invitation_id);
  RETURN NULL;
END $$;
CREATE TRIGGER admin_completion_recorded AFTER INSERT ON admin_invitation_grants
  FOR EACH ROW EXECUTE FUNCTION record_existing_admin_completion();

-- One-time backfill; ordinary requests never reconstruct historical notices.
INSERT INTO invitation_completion_notices(id,owner_id,invitation_id,payment_order_id,created_at)
  SELECT p.id,p.owner_id,p.invitation_id,p.id,p.verified_at FROM payment_orders p
  JOIN invitations i ON i.id=p.invitation_id AND i.owner_id=p.owner_id
  WHERE p.status='SUCCEEDED' AND p.verified_at IS NOT NULL AND i.status<>'deleted'
  ON CONFLICT(id) DO NOTHING;
INSERT INTO invitation_completion_notices(id,owner_id,invitation_id,admin_grant_id)
  SELECT g.id,g.owner_id,g.invitation_id,g.id FROM admin_invitation_grants g
  JOIN invitations i ON i.id=g.invitation_id AND i.owner_id=g.owner_id
  WHERE i.status<>'deleted' AND g.template_id=i.template_id
    AND (i.status='published' OR i.data->>'imageExportedAt' IS NOT NULL)
  ON CONFLICT(id) DO NOTHING;

ALTER TABLE payment_orders ADD COLUMN reconciliation_attempts integer NOT NULL DEFAULT 0
  CHECK (reconciliation_attempts >= 0);
CREATE TABLE payment_worker_state (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  lease_token uuid,
  lease_until timestamptz,
  last_started_at timestamptz,
  last_finished_at timestamptz,
  checked integer NOT NULL DEFAULT 0,
  failed integer NOT NULL DEFAULT 0
);
INSERT INTO payment_worker_state(id) VALUES(true);
