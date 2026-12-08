import type { Metadata } from "next";
import { redirect } from "next/navigation";
export const metadata: Metadata = {
  title: "Taklifnomani nashr qilish",
  robots: { index: false, follow: false },
};
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  // All callback/bot/manual return links share account-owned recovery. Neither
  // provider query parameters nor an order hint constitute payment confirmation.
  const orderId =
    typeof query.order === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      query.order,
    )
      ? query.order
      : "";
  redirect(
    `/dashboard?payment_return=1${orderId ? `&order=${encodeURIComponent(orderId)}` : ""}`,
  );
}
