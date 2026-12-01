import { requireAdminPage } from "@/server/admin-page";
import { getCatalog } from "@/server/catalog";
import { getAdminAudit } from "@/server/admin";
import { AdminTemplates } from "@/modules/admin/admin-templates";
import { AdminMusicLibrary } from "@/modules/admin/admin-music-library";
import { AdminShell } from "@/modules/admin/admin-shell";
import { AdminAudit } from "@/modules/admin/admin-audit";
import {
  AdminUsers,
  AdminInvitations,
  AdminPayments,
  AdminBroadcasts,
} from "@/modules/admin/admin-management";
import {
  listAdminUsers,
  listAdminInvitations,
  listAdminPayments,
} from "@/server/admin-management";
import { listAdminBroadcasts } from "@/server/admin-broadcasts";
import { z } from "zod";
import { AdminChangeRequests } from "@/modules/admin/admin-change-requests";
import { listInvitationChanges } from "@/server/invitation-changes";
import {
  getPaymentAnalytics,
  paymentAnalyticsPeriods,
  type PaymentAnalyticsPeriod,
} from "@/server/payment-analytics";
import { AdminPaymentAnalytics } from "@/modules/admin/admin-analytics-payments";
import { AdminServices } from "@/modules/admin/admin-services";
import { AdminBrandClicks } from "@/modules/admin/admin-brand-clicks";
import { getBrandClickAnalytics } from "@/server/brand-click-analytics";
import { listAdminServices } from "@/server/admin-services";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Boshqaruv",
  robots: { index: false, follow: false, noarchive: true },
};
export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    q?: string;
    page?: string;
    status?: string;
    format?: "web" | "image" | "";
    userId?: string;
    invitationId?: string;
    period?: string;
    from?: string;
    to?: string;
  }>;
}) {
  const user = await requireAdminPage();
  const query = await searchParams;
  const { view: requestedView } = query;
  const filters = {
    q: query.q,
    page: query.page,
    status: query.status,
    userId: query.userId,
    format: query.format,
  };
  const view = [
    "users",
    "invitations",
    "requests",
    "payments",
    "analytics",
    "brand-clicks",
    "broadcasts",
    "templates",
    "services",
    "categories",
    "music",
    "activity",
  ].includes(requestedView ?? "")
    ? requestedView!
    : "users";
  const catalog =
    view === "templates" || view === "categories"
      ? await getCatalog(true)
      : null;
  if (catalog && !catalog.configured)
    throw new Error("Admin catalog unavailable");
  return (
    <AdminShell user={user} view={view}>
      {view === "requests" && (
        <AdminChangeRequests items={await listInvitationChanges()} />
      )}
      {view === "users" && (
        <AdminUsers data={await listAdminUsers(filters)} filters={filters} />
      )}
      {view === "invitations" && (
        <AdminInvitations
          data={await listAdminInvitations(filters)}
          filters={filters}
        />
      )}
      {view === "payments" && (
        <AdminPayments
          data={await listAdminPayments(filters)}
          filters={filters}
          initialInvitationId={
            z.uuid().safeParse(query.invitationId).success
              ? query.invitationId
              : undefined
          }
        />
      )}
      {view === "analytics" && (
        <AdminPaymentAnalytics
          data={await getPaymentAnalytics(
            paymentAnalyticsPeriods.includes(
              query.period as PaymentAnalyticsPeriod,
            )
              ? (query.period as PaymentAnalyticsPeriod)
              : "month",
            query.from,
            query.to,
          )}
        />
      )}
      {view === "brand-clicks" && (
        <AdminBrandClicks
          data={await getBrandClickAnalytics(
            paymentAnalyticsPeriods.includes(query.period as PaymentAnalyticsPeriod)
              ? (query.period as PaymentAnalyticsPeriod)
              : "30days",
            query.from,
            query.to,
          )}
        />
      )}
      {view === "broadcasts" && (
        <AdminBroadcasts
          initialItems={await listAdminBroadcasts()}
          selectedUserId={
            z.uuid().safeParse(query.userId).success ? query.userId : undefined
          }
        />
      )}
      {catalog && (
        <AdminTemplates
          initialCatalog={catalog}
          view={view as "templates" | "categories"}
        />
      )}
      {view === "music" && <AdminMusicLibrary />}
      {view === "services" && (
        <AdminServices initialItems={await listAdminServices()} />
      )}
      {view === "activity" && <AdminAudit entries={await getAdminAudit()} />}
    </AdminShell>
  );
}
