import { getDb } from "@taklifnoma/database";

/** Small indexed account hint; no provider call and no payment details exposed. */
export async function hasDuePaymentRecovery(ownerId: string) {
  const [row] = await getDb()`SELECT EXISTS(
    SELECT 1 FROM payment_orders p JOIN invitations i ON i.id=p.invitation_id AND i.owner_id=p.owner_id
    WHERE p.owner_id=${ownerId} AND p.sync_after<=now() AND p.fulfilled_at IS NULL
      AND p.status IN ('CREATED','PENDING','PROCESSING','REJECTED','SUCCEEDED')
      AND i.status<>'deleted'
  ) AS pending`;
  return row?.pending === true;
}
