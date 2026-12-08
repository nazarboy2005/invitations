import type { Invitation } from "./index";
import { templateCapabilities } from "./capabilities";
import { resolveTemplateId } from "./template-identity";

// Content may be corrected while checkout is pending; its purchased event may not change.
export function paymentIdentity(invitation: Invitation): string {
  return JSON.stringify({
    templateId: invitation.templateId,
    eventType: invitation.eventType,
    startsAt: invitation.startsAt,
    timezone: invitation.timezone,
    people: [...invitation.enabledLocales].sort().map((locale) => ({
      locale,
      people: invitation.content[locale]?.people,
      hosts: invitation.content[locale]?.hosts,
    })),
  });
}

/** Old checkouts can contain extra names the source never displayed. Removing
 * those unsupported slots must not invalidate a purchase for the same event.
 * Every displayed name, host, locale, date and design still has to match.
 * Only finalized image downloads may ignore the start time: their server-side
 * edit policy already restricts practical date/time changes for the paid event.
 */
export function paymentIdentityMatches(
  invitation: Invitation,
  snapshot: string,
  options: { allowStartTimeChange?: boolean } = {},
): boolean {
  try {
    type Identity = {
      templateId: string; eventType: string; startsAt: string; timezone: string;
      people: Array<{ locale: string; people: string[]; hosts: string }>;
    };
    const canonical = (value: Identity) => {
      const limit = templateCapabilities(value.templateId).people;
      return JSON.stringify({
        templateId: resolveTemplateId(value.templateId), eventType: value.eventType,
        startsAt: options.allowStartTimeChange ? undefined : value.startsAt, timezone: value.timezone,
        people: value.people.map((item) => ({
          locale: item.locale, people: item.people.slice(0, limit), hosts: item.hosts,
        })).sort((a, b) => a.locale.localeCompare(b.locale)),
      });
    };
    return canonical(JSON.parse(paymentIdentity(invitation))) === canonical(JSON.parse(snapshot));
  } catch {
    return false;
  }
}

export const PAYMENT_STATES = [
  "CREATED",
  "PENDING",
  "PROCESSING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "EXPIRED",
  "REJECTED",
  "REFUND_PENDING",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];
export function nextPaymentState(
  current: PaymentState,
  incoming: PaymentState,
): PaymentState {
  if (
    [
      "SUCCEEDED",
      "FAILED",
      "CANCELLED",
      "EXPIRED",
      "REFUND_PENDING",
      "PARTIALLY_REFUNDED",
      "REFUNDED",
    ].includes(current)
  )
    return current;
  const progress: Partial<Record<PaymentState, number>> = {
    CREATED: 0,
    PENDING: 1,
    PROCESSING: 2,
    REJECTED: 3,
  };
  if ((progress[incoming] ?? Infinity) < (progress[current] ?? 0))
    return current;
  return incoming;
}
export const paymentStateLabels: Record<PaymentState, string> = {
  CREATED: "Tayyorlanmoqda",
  PENDING: "To‘lov kutilmoqda",
  PROCESSING: "Tasdiq kutilmoqda",
  SUCCEEDED: "To‘lov tasdiqlandi",
  FAILED: "To‘lov amalga oshmadi",
  CANCELLED: "Bekor qilingan",
  EXPIRED: "Muddati tugagan",
  REJECTED: "Tekshiruv talab etiladi",
  REFUND_PENDING: "Qaytarish tekshirilmoqda",
  PARTIALLY_REFUNDED: "Qisman qaytarilgan",
  REFUNDED: "Qaytarilgan",
};
export type PaymentOrderView = {
  id: string;
  invitationId: string;
  templateName: string;
  amountMinor: number;
  status: PaymentState;
  checkoutUrl: string | null;
  url: string | null;
  publicationError: string | null;
};

export type InvitationPaymentSummary = Pick<
  PaymentOrderView,
  "id" | "status" | "amountMinor"
>;

export type InvitationPaymentContext = {
  invitation: Invitation;
  order: PaymentOrderView | null;
  template: { name: string; priceMinor: number } | null;
};

export type PaymentCompletion = InvitationPaymentContext & {
  order: PaymentOrderView;
  claimToken: string;
};
export type PaymentRecoveryRequest =
  | { action: "check" }
  | { action: "recover" }
  | { action: "claim"; id?: string }
  | { action: "shown"; id: string; token: string };
export type PaymentRecoveryStatus = {
  accountId: string;
  completionId: string | null;
};
export type PaymentCompletionClaim = {
  accountId: string;
  completion: PaymentCompletion | null;
};
