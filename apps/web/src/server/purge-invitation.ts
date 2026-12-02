import type postgres from "postgres";
import { z } from "zod";
import { ApiError } from "./api";

export const purgeInvitationSchema = z
  .object({
    action: z.literal("purge"),
    reason: z.string().trim().min(5).max(1000),
    confirmationId: z.uuid(),
  })
  .strict();

/** Internal primitive: caller must authorize admin access and own the transaction.
 * A failure at any step rolls back the entire deletion, including its marker.
 */
export async function purgeInvitation(tx: postgres.TransactionSql, id: string) {
  z.uuid().parse(id);
  const [row] =
    await tx`SELECT id,owner_id,status FROM invitations WHERE id=${id} FOR UPDATE`;
  if (!row) throw new ApiError(404, "NOT_FOUND", "Taklifnoma topilmadi.");
  await tx`INSERT INTO deleted_invitation_ids(id,owner_id) VALUES(${id},${row.owner_id})`;
  // Jobs have JSON references instead of foreign keys. Delete before their source rows.
  await tx`DELETE FROM jobs WHERE payload->>'invitationId'=${id}
    OR payload->>'orderId' IN (SELECT id::text FROM payment_orders WHERE invitation_id=${id})
    OR payload->>'wishId' IN (SELECT id::text FROM wishes WHERE invitation_id=${id})`;
  await tx`DELETE FROM payment_webhook_events WHERE order_id IN (SELECT id FROM payment_orders WHERE invitation_id=${id})`;
  const orders =
    await tx`DELETE FROM payment_orders WHERE invitation_id=${id} RETURNING id`;
  const manual =
    await tx`DELETE FROM platform_payments WHERE invitation_id=${id} RETURNING id`;
  const receiptAssets = (
    await tx`SELECT asset_id FROM gift_receipts WHERE invitation_id=${id}`
  ).map((row) => row.asset_id as string);
  // Children precede invitation_guests, which several of these tables reference.
  for (const table of [
    "gift_receipts",
    "rsvp_responses",
    "wishes",
    "pulau_gift_intentions",
    "invitation_guests",
    "invitation_change_requests",
    "invitation_audit_log",
    "admin_invitation_grants",
    "invitation_viewers",
    "invitation_brand_clicks",
  ]) {
    await tx.unsafe(`DELETE FROM ${table} WHERE invitation_id=$1`, [id]);
  }
  // Revoke unused uploads immediately; physical deletion uses the existing durable queue.
  // Keep assets referenced by another invitation, receipt, or the shared music library.
  const assets = await tx`DELETE FROM media_assets m WHERE (m.draft_id=${id}
    OR m.id::text IN (SELECT jsonb_array_elements_text(${tx.json(receiptAssets)}::jsonb)))
    AND NOT EXISTS (SELECT 1 FROM invitations i WHERE i.id<>${id} AND
      (position(m.id::text in i.data::text)>0 OR position(m.object_key in i.data::text)>0
       OR (m.url IS NOT NULL AND position(m.url in i.data::text)>0)))
    AND NOT EXISTS (SELECT 1 FROM gift_receipts r WHERE r.asset_id=m.id)
    AND NOT EXISTS (SELECT 1 FROM catalog_music_tracks c WHERE c.asset_id=m.id)
    RETURNING object_key,owner_id`;
  for (const asset of assets) {
    await tx`INSERT INTO jobs(type,payload) VALUES('media-cleanup',${tx.json({ key: asset.object_key, ownerId: asset.owner_id })})`;
  }
  await tx`DELETE FROM invitations WHERE id=${id}`;
  return {
    ownerId: row.owner_id as string,
    previousStatus: row.status as string,
    onlineOrders: orders.length,
    manualPayments: manual.length,
    mediaFiles: assets.length,
  };
}
