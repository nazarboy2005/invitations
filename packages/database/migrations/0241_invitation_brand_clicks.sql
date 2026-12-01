CREATE TABLE invitation_brand_clicks (
  invitation_id uuid NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  click_date date NOT NULL,
  click_count bigint NOT NULL DEFAULT 0 CHECK (click_count >= 0),
  PRIMARY KEY (invitation_id, click_date)
);

CREATE INDEX invitation_brand_clicks_date_idx
  ON invitation_brand_clicks (click_date, invitation_id);
