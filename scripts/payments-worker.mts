import { setTimeout } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { closeDb } from "../packages/database/src/index";
import { runPaymentMaintenance } from "../apps/web/src/server/payment-maintenance";

// Run under a process supervisor, or use --once from a trusted scheduler.
// Resolve renderer assets and local media exactly as the Next web process.
process.chdir(fileURLToPath(new URL("../apps/web/", import.meta.url)));
const once = process.argv.includes("--once");
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
process.once("SIGTERM", () => controller.abort());
try {
  do {
    try {
      const result = await runPaymentMaintenance();
      if (once || result.checked || result.failed)
        console.log(JSON.stringify({ worker: "payments", ...result }));
    } catch {
      console.error(
        "Payment maintenance failed. Check worker heartbeat and server configuration.",
      );
      if (once) process.exitCode = 1;
    }
    if (!once && !controller.signal.aborted)
      await setTimeout(60_000, undefined, { signal: controller.signal }).catch(
        () => {},
      );
  } while (!once && !controller.signal.aborted);
} finally {
  await closeDb();
}
