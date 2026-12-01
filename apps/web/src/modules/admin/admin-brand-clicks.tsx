import { ArrowUpRight, CalendarDays, Heart, MousePointer2 } from "lucide-react";
import type { BrandClickAnalytics } from "@/server/brand-click-analytics";
import { AdminAnalyticsDateRange } from "./admin-analytics-date-range";
import styles from "./admin-brand-clicks.module.css";

const numberFormat = new Intl.NumberFormat("uz-UZ");
const dayFormat = new Intl.DateTimeFormat("uz-UZ", {
  timeZone: "Asia/Tashkent",
  day: "numeric",
  month: "short",
});

function shortDate(value: string) {
  return dayFormat.format(new Date(`${value}T12:00:00+05:00`));
}

export function AdminBrandClicks({ data }: { data: BrandClickAnalytics }) {
  const maxClicks = Math.max(1, ...data.daily.map((day) => day.clicks));

  return (
    <div className={styles.page}>
      <div className={styles.toolbar}>
        <div>
          <h2>Taklifnomadan o‘tishlar</h2>
          <p>Fotiha havolasiga bosilgan har bir marta hisoblanadi · Sana Toshkent vaqti bilan</p>
        </div>
        <AdminAnalyticsDateRange view="brand-clicks" period={data.period} from={data.from} to={data.to} />
      </div>

      <section className={styles.metrics} aria-label="Brend havolasi ko‘rsatkichlari">
        <article className={styles.metric}>
          <span className={styles.metricIcon}><MousePointer2 size={19} /></span>
          <span className={styles.metricLabel}>Tanlangan davrdagi bosishlar</span>
          <strong>{numberFormat.format(data.totalClicks)}</strong>
          <small>{data.from} – {data.to}</small>
        </article>
        <article className={styles.metric}>
          <span className={styles.metricIcon}><Heart size={19} /></span>
          <span className={styles.metricLabel}>Jami bosishlar</span>
          <strong>{numberFormat.format(data.lifetimeClicks)}</strong>
          <small>Taklifnomalar bo‘yicha barcha vaqt</small>
        </article>
        <article className={styles.metric}>
          <span className={styles.metricIcon}><CalendarDays size={19} /></span>
          <span className={styles.metricLabel}>Havolasi bosilgan taklifnomalar</span>
          <strong>{numberFormat.format(data.invitationsWithClicks)}</strong>
          <small>Tanlangan davrda</small>
        </article>
      </section>

      <section className={styles.panel} aria-labelledby="brand-clicks-chart-title">
        <div className={styles.panelHeading}>
          <div>
            <h3 id="brand-clicks-chart-title">Kunlik bosishlar</h3>
            <p>Takroriy bosishlar ham alohida hisoblanadi</p>
          </div>
          <span className={styles.dateBadge}><CalendarDays size={15} /> {data.from} – {data.to}</span>
        </div>
        <div className={styles.chart} role="img" aria-label={`${data.from} dan ${data.to} gacha kunlik bosishlar`}>
          {data.daily.map((day, index) => (
            <div className={styles.barColumn} key={day.day} title={`${day.day}: ${numberFormat.format(day.clicks)} ta`}>
              <span className={styles.barValue}>{day.clicks ? numberFormat.format(day.clicks) : ""}</span>
              <div className={styles.barTrack}>
                <span className={styles.bar} style={{ height: `${Math.max(day.clicks ? 5 : 0, day.clicks / maxClicks * 100)}%` }} />
              </div>
              {(index === 0 || index === data.daily.length - 1 || index % Math.ceil(data.daily.length / 7) === 0) && (
                <span className={styles.barDate}>{shortDate(day.day)}</span>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className={styles.panel} aria-labelledby="brand-clicks-table-title">
        <div className={styles.panelHeading}>
          <div>
            <h3 id="brand-clicks-table-title">Taklifnomalar bo‘yicha</h3>
            <p>Jami ko‘rsatkich va tanlangan davrdagi bosishlar</p>
          </div>
        </div>
        {data.invitations.length ? (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead><tr><th>Taklifnoma</th><th>Jami</th><th>Davrda</th><th /></tr></thead>
              <tbody>
                {data.invitations.map((item) => (
                  <tr key={item.slug}>
                    <td>
                      <strong>{item.names}</strong>
                      <span>{item.template}{!item.published ? " · nashrda emas" : ""}</span>
                    </td>
                    <td>{numberFormat.format(item.lifetimeClicks)}</td>
                    <td>{numberFormat.format(item.periodClicks)}</td>
                    <td>
                      {item.published && <a href={`/i/${encodeURIComponent(item.slug)}`} target="_blank" rel="noreferrer" aria-label="Taklifnomani ochish">
                        <ArrowUpRight size={16} />
                      </a>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className={styles.empty}>Bu davrda hali bosishlar qayd etilmagan.</p>
        )}
      </section>
    </div>
  );
}
