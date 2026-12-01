import { getDb } from "@taklifnoma/database";
import { getContent, invitationSchema, templateById } from "@taklifnoma/contracts";
import { requireAdmin } from "./admin";
import { paymentAnalyticsPeriods, type PaymentAnalyticsPeriod } from "./payment-analytics";

const timezone = "Asia/Tashkent";

function todayInTashkent() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day") };
}

function addDays(date: { year: number; month: number; day: number }, amount: number) {
  const value = new Date(Date.UTC(date.year, date.month - 1, date.day + amount));
  return { year: value.getUTCFullYear(), month: value.getUTCMonth() + 1, day: value.getUTCDate() };
}

function key(date: { year: number; month: number; day: number }) {
  return `${date.year}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

function parseDate(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? { year, month, day }
    : null;
}

function ordinal(date: { year: number; month: number; day: number }) {
  return Date.UTC(date.year, date.month - 1, date.day);
}

export async function getBrandClickAnalytics(
  period: PaymentAnalyticsPeriod,
  customFrom?: string,
  customTo?: string,
) {
  await requireAdmin();
  const today = todayInTashkent();
  let from = today;
  let to = today;
  const fromCustom = parseDate(customFrom);
  const toCustom = parseDate(customTo);

  if (period === "custom" && fromCustom && toCustom && ordinal(fromCustom) <= ordinal(toCustom) && ordinal(toCustom) <= ordinal(today) && ordinal(toCustom) - ordinal(fromCustom) <= 365 * 86_400_000) {
    from = fromCustom;
    to = toCustom;
  } else if (period === "yesterday") {
    from = to = addDays(today, -1);
  } else if (period === "week") {
    const weekday = new Date(ordinal(today)).getUTCDay();
    from = addDays(today, -((weekday + 6) % 7));
  } else if (period === "lastWeek") {
    const weekday = new Date(ordinal(today)).getUTCDay();
    to = addDays(today, -((weekday + 6) % 7) - 1);
    from = addDays(to, -6);
  } else if (period === "month") {
    from = { ...today, day: 1 };
  } else if (period === "lastMonth") {
    to = addDays({ ...today, day: 1 }, -1);
    from = { ...to, day: 1 };
  } else if (period === "7days") {
    from = addDays(today, -6);
  } else if (period === "90days") {
    from = addDays(today, -89);
  } else if (period === "30days" || period === "custom") {
    from = addDays(today, -29);
    period = "30days";
  }

  const fromKey = key(from);
  const toKey = key(to);
  const [summary] = await getDb()`
    SELECT
      COALESCE(sum(click_count),0)::text AS clicks,
      (SELECT count(DISTINCT invitation_id)::int FROM invitation_brand_clicks
        WHERE click_date BETWEEN ${fromKey}::date AND ${toKey}::date) AS invitations
    FROM invitation_brand_clicks
    WHERE click_date BETWEEN ${fromKey}::date AND ${toKey}::date
  `;
  const dailyRows = await getDb()`
    SELECT click_date::text AS day, sum(click_count)::text AS clicks
    FROM invitation_brand_clicks
    WHERE click_date BETWEEN ${fromKey}::date AND ${toKey}::date
    GROUP BY click_date ORDER BY click_date
  `;
  const invitationRows = await getDb()`
    SELECT i.slug, i.data, i.status,
      COALESCE(sum(c.click_count),0)::text AS lifetime_clicks,
      COALESCE(sum(c.click_count) FILTER (
        WHERE c.click_date BETWEEN ${fromKey}::date AND ${toKey}::date
      ),0)::text AS period_clicks
    FROM invitations i
    JOIN invitation_brand_clicks c ON c.invitation_id=i.id
    GROUP BY i.id
    ORDER BY sum(c.click_count) FILTER (
      WHERE c.click_date BETWEEN ${fromKey}::date AND ${toKey}::date
    ) DESC NULLS LAST, sum(c.click_count) DESC
    LIMIT 200
  `;
  const lifetimeRows = await getDb()`
    SELECT COALESCE(sum(click_count),0)::text AS clicks FROM invitation_brand_clicks
  `;

  const dayCount = Math.round((ordinal(to) - ordinal(from)) / 86_400_000) + 1;
  const dailyMap = new Map(dailyRows.map((row) => [String(row.day).slice(0, 10), Number(row.clicks)]));
  const daily = Array.from({ length: dayCount }, (_, index) => ({
    day: key(addDays(from, index)),
    clicks: dailyMap.get(key(addDays(from, index))) ?? 0,
  }));
  const invitations = invitationRows.map((row) => {
    const invitation = invitationSchema.parse(row.data);
    const names = getContent(invitation, "uz-Latn").people
      .map((person) => person.trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(" & ");
    return {
      slug: String(row.slug ?? ""),
      names: names || "Nomsiz taklifnoma",
      template: templateById(invitation.templateId)?.name ?? invitation.templateId,
      published: row.status === "published",
      lifetimeClicks: Number(row.lifetime_clicks),
      periodClicks: Number(row.period_clicks),
    };
  });

  return {
    period,
    from: fromKey,
    to: toKey,
    totalClicks: Number(summary.clicks),
    invitationsWithClicks: Number(summary.invitations),
    lifetimeClicks: Number(lifetimeRows[0]?.clicks ?? 0),
    daily,
    invitations,
  };
}

export { paymentAnalyticsPeriods };
export type BrandClickAnalytics = Awaited<ReturnType<typeof getBrandClickAnalytics>>;
