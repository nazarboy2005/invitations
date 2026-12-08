import { randomUUID } from "node:crypto";
import { getDb } from "@taklifnoma/database";
import { reconcilePayments } from "./payments";
import { processPaymentNotifications } from "./payment-notifications";

/** Durable lease/heartbeat shared by cron and a supervised worker, never a browser. */
export async function runPaymentMaintenance() {
  const sql = getDb();
  const token = randomUUID();
  const [lease] = await sql`UPDATE payment_worker_state
    SET lease_token=${token},lease_until=now()+interval '5 minutes',last_started_at=now()
    WHERE id=true AND (lease_until IS NULL OR lease_until<=now()) RETURNING id`;
  if (!lease) return { busy: true, checked: 0, failed: 0 };
  let checked = 0;
  let failed = 0;
  try {
    const result = await reconcilePayments();
    checked = result.checked;
    failed = result.failed;
    const notifications = await processPaymentNotifications();
    return { busy: false, ...result, notifications };
  } catch (error) {
    failed++;
    throw error;
  } finally {
    await sql`UPDATE payment_worker_state SET lease_until=NULL,last_finished_at=now(),checked=${checked},failed=${failed}
      WHERE id=true AND lease_token=${token}`;
  }
}
