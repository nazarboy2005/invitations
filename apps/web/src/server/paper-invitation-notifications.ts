import type postgres from "postgres";
import sharp from "sharp";
import { getDb } from "@taklifnoma/database";
import {
  invitationSchema,
  templateById,
  type SessionUser,
} from "@taklifnoma/contracts";
import { paymentIdentityMatches } from "@taklifnoma/contracts/payment";
import { paperInvitationMessage } from "./paper-invitation-message";
import {
  sendTelegramRequest,
  type TelegramDelivery,
} from "./telegram-delivery";
import type { downloadStaticImage } from "./static-images";

/** Enqueue with verified payment or event-bound admin access; no network calls. */
export async function enqueuePaperInvitation(
  tx: postgres.TransactionSql,
  invitationId: string,
) {
  const [row] = await tx`SELECT data FROM invitations WHERE id=${invitationId}`;
  const parsed = invitationSchema.safeParse(row?.data);
  if (
    !parsed.success ||
    templateById(parsed.data.templateId)?.format !== "image"
  )
    return;
  await tx`INSERT INTO jobs(type,payload,idempotency_key)
    SELECT 'paper-invitation',jsonb_build_object('orderId',p.id,'invitationId',i.id),'paper-invitation:'||i.id
    FROM invitations i
    JOIN payment_orders p ON p.invitation_id=i.id AND p.owner_id=i.owner_id
    WHERE i.id=${invitationId} AND i.status='draft' AND p.status='SUCCEEDED'
      AND p.verified_at IS NOT NULL AND p.fulfilled_at IS NOT NULL
    ORDER BY p.created_at LIMIT 1
    ON CONFLICT(idempotency_key) DO NOTHING`;
  // Admin access is not a payment and must never fabricate a payment receipt.
  // Prefer a real purchase above if one exists; both sources share one photo key.
  await tx`INSERT INTO jobs(type,payload,idempotency_key)
    SELECT 'paper-invitation',jsonb_build_object('adminGrantId',g.id,'invitationId',i.id),'paper-invitation:'||i.id
    FROM invitations i JOIN admin_invitation_grants g ON g.invitation_id=i.id AND g.owner_id=i.owner_id
    WHERE i.id=${invitationId} AND i.status='draft' AND g.template_id=i.template_id
    ON CONFLICT(idempotency_key) DO NOTHING`;
  // A corrected card can recover an exhausted export, but never a rejected or
  // ambiguous Telegram send. Downloads still cannot duplicate a sent message.
  await tx`UPDATE jobs SET status='queued',attempts=0,available_at=now(),last_error=NULL
    WHERE idempotency_key=${"paper-invitation:" + invitationId} AND status='failed'
      AND last_error='Paper export could not be prepared'`;
}

export async function preparePaperInvitation(
  image: Awaited<ReturnType<typeof downloadStaticImage>>,
) {
  // Telegram displays this as a forwardable photo with its caption. Keep the
  // original PNG export intact for printing/downloading.
  const photo = await sharp(image.bytes)
    .flatten({ background: "#fff" })
    .jpeg({ quality: 95 })
    .toBuffer();
  return { photo, ...paperInvitationMessage(image.invitation) };
}

export async function sendPaperInvitation(
  chatId: string,
  message: Awaited<ReturnType<typeof preparePaperInvitation>>,
): Promise<TelegramDelivery> {
  const form = new FormData();
  form.set("chat_id", chatId);
  form.set(
    "photo",
    new Blob([new Uint8Array(message.photo)], { type: "image/jpeg" }),
    "taklifnoma.jpg",
  );
  form.set("caption", message.caption);
  form.set("parse_mode", message.parse_mode);
  return sendTelegramRequest("sendPhoto", form);
}

export type PaperNotificationOptions = {
  invitationId?: string;
  orderId?: string;
  limit?: number;
  exportImage?: typeof downloadStaticImage;
  send?: typeof sendPaperInvitation;
};

/** The same payment runner and recovery cron handle paper delivery. */
export async function processPaperInvitationNotifications(
  options: PaperNotificationOptions = {},
) {
  if (!options.send && !process.env.TELEGRAM_BOT_TOKEN) return 0;
  const sql = getDb();
  const send = options.send ?? sendPaperInvitation;
  const limit = Math.max(1, Math.min(5, options.limit ?? 2));
  let processed = 0;
  for (let n = 0; n < limit; n++) {
    const job = await sql.begin(async (tx) => {
      const [row] =
        await tx`SELECT j.id,j.payload,j.status,j.attempts FROM jobs j
        WHERE j.type='paper-invitation'
          AND (${options.invitationId ?? null}::uuid IS NULL OR j.payload->>'invitationId'=${options.invitationId ?? null})
          AND (${options.orderId ?? null}::uuid IS NULL OR j.payload->>'orderId'=${options.orderId ?? null}
            OR j.payload->>'adminGrantId'=${options.orderId ?? null})
          AND ((j.status='queued' AND j.available_at<=now())
            OR (j.status IN ('preparing','processing') AND j.locked_at<now()-interval '2 minutes'))
          AND ((j.payload->>'orderId' IS NULL AND j.payload->>'adminGrantId' IS NOT NULL)
            OR EXISTS(SELECT 1 FROM jobs receipt
              WHERE receipt.idempotency_key='payment-confirmation:'||(j.payload->>'orderId') AND receipt.status='completed'))
        ORDER BY j.created_at FOR UPDATE OF j SKIP LOCKED LIMIT 1`;
      if (!row) return null;
      if (row.status === "processing") {
        await tx`UPDATE jobs SET status='uncertain',locked_at=NULL,last_error='Paper delivery interrupted; acceptance unknown' WHERE id=${row.id}`;
        return { skip: true };
      }
      const [target] =
        await tx`SELECT i.data,COALESCE(p.identity_snapshot,g.identity_snapshot) AS identity_snapshot,u.id AS owner_id,u.telegram_user_id,u.display_name,
        tc.telegram_chat_id AS chat_id FROM invitations i
        LEFT JOIN payment_orders p ON p.invitation_id=i.id AND p.owner_id=i.owner_id AND p.id=${row.payload.orderId ?? null}
        LEFT JOIN admin_invitation_grants g ON g.invitation_id=i.id AND g.owner_id=i.owner_id AND g.id=${row.payload.adminGrantId ?? null}
        JOIN users u ON u.id=i.owner_id AND u.disabled_at IS NULL
        JOIN telegram_connections tc ON tc.user_id=u.id AND tc.status='active' AND tc.telegram_chat_id=u.telegram_user_id
        WHERE i.id=${row.payload.invitationId} AND i.status='draft'
          AND ((p.status='SUCCEEDED' AND p.verified_at IS NOT NULL AND p.fulfilled_at IS NOT NULL)
            OR (p.id IS NULL AND g.id IS NOT NULL AND g.template_id=i.template_id))`;
      const parsed = invitationSchema.safeParse(target?.data);
      if (
        !target ||
        !parsed.success ||
        templateById(parsed.data.templateId)?.format !== "image" ||
        !paymentIdentityMatches(parsed.data, target.identity_snapshot, {
          allowStartTimeChange: !!parsed.data.imageExportedAt,
        })
      ) {
        await tx`UPDATE jobs SET status='skipped',completed_at=now(),locked_at=NULL WHERE id=${row.id}`;
        return { skip: true };
      }
      await tx`UPDATE jobs SET status='preparing',locked_at=now(),attempts=attempts+1 WHERE id=${row.id}`;
      const owner: SessionUser = {
        id: String(target.owner_id),
        telegramUserId: String(target.telegram_user_id),
        displayName: String(target.display_name),
        isAdmin: false,
      };
      return {
        id: String(row.id),
        orderId: row.payload.orderId ? String(row.payload.orderId) : null,
        adminGrantId: row.payload.adminGrantId
          ? String(row.payload.adminGrantId)
          : null,
        attempts: Number(row.attempts) + 1,
        invitation: parsed.data,
        chatId: String(target.chat_id),
        owner,
      };
    });
    if (!job) break;
    processed++;
    if ("skip" in job) continue;
    let result: TelegramDelivery;
    try {
      const exportImage =
        options.exportImage ??
        (await import("./static-images")).downloadStaticImage;
      const image = await exportImage(
        job.invitation.id,
        job.invitation.revision,
        job.invitation.defaultLocale,
        job.owner,
      );
      const message = await preparePaperInvitation(image);
      // Rendering/finalization may race an edit, account suspension or refund.
      // Recheck before the network boundary and distinguish safe render retries
      // from a crashed/ambiguous send. Only this claim may change preparing.
      const claimed =
        await sql`UPDATE jobs j SET status='processing',locked_at=now()
        WHERE j.id=${job.id} AND j.status='preparing' AND j.attempts=${job.attempts}
          AND EXISTS(SELECT 1 FROM invitations i JOIN users u ON u.id=i.owner_id
            LEFT JOIN payment_orders p ON p.invitation_id=i.id AND p.owner_id=u.id AND p.id=${job.orderId}
            LEFT JOIN admin_invitation_grants g ON g.invitation_id=i.id AND g.owner_id=u.id AND g.id=${job.adminGrantId}
            JOIN telegram_connections tc ON tc.user_id=u.id AND tc.status='active' AND tc.telegram_chat_id=${job.chatId} AND tc.telegram_chat_id=u.telegram_user_id
            WHERE i.id=${job.invitation.id} AND i.owner_id=${job.owner.id} AND i.status='draft'
              AND u.disabled_at IS NULL
              AND ((p.status='SUCCEEDED' AND p.verified_at IS NOT NULL AND p.fulfilled_at IS NOT NULL)
                OR (p.id IS NULL AND g.id IS NOT NULL AND g.template_id=i.template_id))
              AND (i.data->>'revision')::int=${image.invitation.revision}) RETURNING j.id`;
      if (!claimed.length) {
        await sql`UPDATE jobs SET status='queued',locked_at=NULL,available_at=now()+interval '60 seconds'
          WHERE id=${job.id} AND status='preparing' AND attempts=${job.attempts}`;
        continue;
      }
      try {
        result = await send(job.chatId, message);
      } catch {
        result = { state: "uncertain" };
      }
    } catch {
      // No send was attempted; retry rendering/storage/transient revision errors.
      await sql`UPDATE jobs SET status=${job.attempts < 8 ? "queued" : "failed"},locked_at=NULL,
        available_at=now()+interval '60 seconds',last_error='Paper export could not be prepared'
        WHERE id=${job.id} AND status='preparing' AND attempts=${job.attempts}`;
      continue;
    }
    const status =
      result.state === "sent"
        ? "completed"
        : result.state === "retry" && job.attempts < 8
          ? "queued"
          : result.state === "uncertain"
            ? "uncertain"
            : "failed";
    await sql`UPDATE jobs SET status=${status},locked_at=NULL,
      completed_at=CASE WHEN ${status}='completed' THEN now() ELSE NULL END,
      available_at=now()+${result.state === "retry" ? result.after : 0}*interval '1 second',
      last_error=${result.state === "sent" ? null : `Paper Telegram delivery ${result.state}`}
      WHERE id=${job.id} AND status='processing' AND attempts=${job.attempts}`;
  }
  return processed;
}
