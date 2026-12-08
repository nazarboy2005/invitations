import { z } from "zod";
import { after } from "next/server";
import { processPaymentNotifications } from "@/server/payment-notifications";
import { authenticatedUser } from "@/server/invitations";
import { verifySameOrigin } from "@/server/auth";
import { apiError, privateHeaders, readJson } from "@/server/api";
import {
  acknowledgePaymentCompletion,
  checkPaymentRecovery,
  claimPaymentCompletion,
  recoverOwnerPayment,
} from "@/server/payment-recovery";

export const runtime = "nodejs";
export const maxDuration = 60;
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("recover") }).strict(),
  z.object({ action: z.literal("check") }).strict(),
  z.object({ action: z.literal("claim"), id: z.uuid().optional() }).strict(),
  z
    .object({ action: z.literal("shown"), id: z.uuid(), token: z.uuid() })
    .strict(),
]);

export async function POST(request: Request) {
  try {
    verifySameOrigin(request);
    const user = await authenticatedUser();
    const body = input.parse(await readJson(request, 2048));
    if (body.action === "recover") {
      const { orderId, ...recovery } = await recoverOwnerPayment(user.id);
      // Scope background delivery to this exact owned order, never the global queue.
      if (orderId)
        after(async () => {
          await processPaymentNotifications({ orderId, limit: 1 });
        });
      return Response.json(
        { ...recovery, accountId: user.id },
        { headers: privateHeaders },
      );
    }
    if (body.action === "check") {
      const recovery = await checkPaymentRecovery(user.id);
      return Response.json(
        { ...recovery, accountId: user.id },
        { headers: privateHeaders },
      );
    }
    if (body.action === "claim")
      return Response.json(
        {
          completion: await claimPaymentCompletion(user.id, body.id),
          accountId: user.id,
        },
        { headers: privateHeaders },
      );
    const hasUnseenCompletion = await acknowledgePaymentCompletion(
      user.id,
      body.id,
      body.token,
    );
    return Response.json(
      { shown: true, hasUnseenCompletion },
      { headers: privateHeaders },
    );
  } catch (error) {
    return apiError(error);
  }
}
