-- Existing purchases may have completed without a browser return. An historical
-- payment is not proof that its owner saw the popup. Remove only rollout markers;
-- actual display acknowledgements always have their server-issued claim token.
DELETE FROM invitation_completion_notices WHERE shown_at IS NOT NULL AND claim_token IS NULL;
ALTER TABLE invitation_completion_notices ADD CONSTRAINT completion_notice_shown_claim
  CHECK (shown_at IS NULL OR claim_token IS NOT NULL);
