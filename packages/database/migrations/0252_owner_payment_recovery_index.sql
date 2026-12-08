-- Session bootstrap needs only one due order for this owner, never a global scan.
CREATE INDEX payment_orders_owner_recovery_due
  ON payment_orders(owner_id,sync_after,id)
  WHERE fulfilled_at IS NULL
    AND status IN ('CREATED','PENDING','PROCESSING','REJECTED','SUCCEEDED');
