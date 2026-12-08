-- Account-wide acknowledgement, independent of a particular browser or callback.
CREATE TABLE invitation_completion_notices (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id),
  invitation_id uuid NOT NULL,
  payment_order_id uuid UNIQUE REFERENCES payment_orders(id) ON DELETE CASCADE,
  admin_grant_id uuid UNIQUE REFERENCES admin_invitation_grants(id) ON DELETE CASCADE,
  shown_at timestamptz,
  claim_token uuid,
  claim_until timestamptz,
  FOREIGN KEY(invitation_id,owner_id) REFERENCES invitations(id,owner_id) ON DELETE CASCADE,
  CHECK ((payment_order_id IS NOT NULL)::int + (admin_grant_id IS NOT NULL)::int = 1),
  CHECK (id = COALESCE(payment_order_id,admin_grant_id))
);
CREATE INDEX invitation_completion_notices_unseen ON invitation_completion_notices(owner_id)
  WHERE shown_at IS NULL;

-- Do not replay old completed purchases on rollout. Pending payments are not
-- acknowledged here, so a later verified success is still discovered normally.
INSERT INTO invitation_completion_notices(id,owner_id,invitation_id,payment_order_id,shown_at)
SELECT p.id,p.owner_id,p.invitation_id,p.id,now() FROM payment_orders p
WHERE p.status='SUCCEEDED' AND p.verified_at IS NOT NULL AND p.fulfilled_at IS NOT NULL;
INSERT INTO invitation_completion_notices(id,owner_id,invitation_id,admin_grant_id,shown_at)
SELECT g.id,g.owner_id,g.invitation_id,g.id,now() FROM admin_invitation_grants g
JOIN invitations i ON i.id=g.invitation_id AND i.owner_id=g.owner_id
WHERE i.status='published' OR i.data->>'imageExportedAt' IS NOT NULL;
