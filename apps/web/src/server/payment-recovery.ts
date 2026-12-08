import { randomUUID } from "node:crypto";
import { getDb } from "@taklifnoma/database";
import { ApiError } from "./api";
import {
  getInvitationPayment,
  getPaymentOrder,
  refreshPayment,
} from "./payments";

async function activeOwner(ownerId: string) {
  const [owner] =
    await getDb()`SELECT id FROM users WHERE id=${ownerId} AND disabled_at IS NULL`;
  if (!owner)
    throw new ApiError(
      403,
      "ACCOUNT_UNAVAILABLE",
      "Hisobga kirish cheklangan.",
    );
}

/** Prefer the recent checkout on entry; the daily worker also covers older attempts. */
export async function recoverOwnerPayment(ownerId: string) {
  await activeOwner(ownerId);
  const [order] = await getDb()`SELECT p.id FROM payment_orders p
    JOIN invitations i ON i.id=p.invitation_id AND i.owner_id=p.owner_id
    WHERE p.owner_id=${ownerId} AND p.sync_after<=now() AND p.fulfilled_at IS NULL
      AND p.status IN ('CREATED','PENDING','PROCESSING','REJECTED','SUCCEEDED')
      AND i.status<>'deleted'
    ORDER BY p.created_at DESC,p.id DESC LIMIT 1`;
  if (order) {
    try {
      await refreshPayment(String(order.id), ownerId);
    } catch (error) {
      // A recorded completion can still be delivered during a provider outage.
      // refreshPayment retains the original order and its durable cooldown.
      if (!(error instanceof ApiError)) throw error;
    }
  }
  const [owner] =
    await getDb()`SELECT unseen_completion_count FROM users WHERE id=${ownerId}`;
  return {
    hasUnseenCompletion: Number(owner?.unseen_completion_count) > 0,
    orderId: order ? String(order.id) : null,
  };
}

/** Read recorded notices only; this action never verifies provider payments. */
export async function checkPaymentRecovery(ownerId: string) {
  await activeOwner(ownerId);
  const sql = getDb();
  const [notice] = await sql`SELECT n.id FROM invitation_completion_notices n
    JOIN invitations i ON i.id=n.invitation_id AND i.owner_id=n.owner_id
    LEFT JOIN payment_orders p ON p.id=n.payment_order_id
    WHERE n.owner_id=${ownerId} AND n.shown_at IS NULL AND n.withdrawn_at IS NULL AND i.status<>'deleted'
      AND (n.claim_until IS NULL OR n.claim_until<=now())
      AND ((n.admin_grant_id IS NOT NULL AND (i.status='published' OR i.data->>'imageExportedAt' IS NOT NULL))
        OR (p.status='SUCCEEDED' AND p.verified_at IS NOT NULL))
    ORDER BY n.created_at,n.id LIMIT 1`;
  return { completionId: notice ? String(notice.id) : null };
}

/** A short claim prevents simultaneous popups in different tabs/devices. */
export async function claimPaymentCompletion(ownerId: string, id?: string) {
  await activeOwner(ownerId);
  const sql = getDb();
  const [notice] = await sql`SELECT n.* FROM invitation_completion_notices n
    JOIN invitations i ON i.id=n.invitation_id AND i.owner_id=n.owner_id
    WHERE (${id ?? null}::uuid IS NULL OR n.id=${id ?? null}) AND n.owner_id=${ownerId}
      AND i.status<>'deleted' AND n.shown_at IS NULL AND n.withdrawn_at IS NULL
      AND (n.claim_until IS NULL OR n.claim_until<=now())
      AND (n.admin_grant_id IS NULL OR i.status='published' OR i.data->>'imageExportedAt' IS NOT NULL)
    ORDER BY n.created_at,n.id LIMIT 1`;
  if (!notice) return null;
  const noticeId = String(notice.id);
  const order = await getPaymentOrder(noticeId, ownerId);
  if (order.status !== "SUCCEEDED") return null;
  const context = await getInvitationPayment(
    order.invitationId,
    ownerId,
    order,
  );
  const token = randomUUID();
  const [claimed] =
    await sql`UPDATE invitation_completion_notices SET claim_token=${token},claim_until=now()+interval '2 minutes'
    WHERE id=${noticeId} AND owner_id=${ownerId} AND shown_at IS NULL AND withdrawn_at IS NULL
      AND (claim_until IS NULL OR claim_until<=now()) RETURNING id`;
  return claimed ? { ...context, order, claimToken: token } : null;
}

/** Idempotent acknowledgement only after the actual dialog has been displayed. */
export async function acknowledgePaymentCompletion(
  ownerId: string,
  id: string,
  token: string,
) {
  await activeOwner(ownerId);
  const [row] =
    await getDb()`UPDATE invitation_completion_notices SET shown_at=COALESCE(shown_at,now())
    WHERE id=${id} AND owner_id=${ownerId} AND claim_token=${token} AND withdrawn_at IS NULL RETURNING id`;
  if (!row)
    throw new ApiError(
      409,
      "COMPLETION_CLAIM_EXPIRED",
      "Tasdiq oynasi boshqa sahifada ochilgan.",
    );
  const [owner] =
    await getDb()`SELECT unseen_completion_count FROM users WHERE id=${ownerId}`;
  return Number(owner?.unseen_completion_count) > 0;
}
