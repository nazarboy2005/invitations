// One-time authorized cleanup. Preview freezes the IDs; --apply never expands the set.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { getDb, closeDb } from "../packages/database/src/index";
import { purgeInvitation } from "../apps/web/src/server/purge-invitation";
import { recordAdminChange } from "../apps/web/src/server/admin";
import { hasAdminRole } from "../apps/web/src/server/auth/admin-role";
const keep = [
  "c0eae96a-f91e-4faa-9f25-9e02f95af726",
  "bd92ed35-4ded-4a34-b4bb-d193a02f22ef",
];
const directory = new URL(
  "../.data/invitation-cleanup-2026-12/",
  import.meta.url,
);
const manifestUrl = new URL("manifest.json", directory),
  db = getDb();
const tables = [
  "invitations",
  "payment_orders",
  "payment_webhook_events",
  "platform_payments",
  "gift_receipts",
  "rsvp_responses",
  "wishes",
  "pulau_gift_intentions",
  "invitation_guests",
  "invitation_change_requests",
  "invitation_audit_log",
  "admin_invitation_grants",
  "invitation_viewers",
  "invitation_brand_clicks",
  "media_assets",
  "jobs",
  "admin_audit_log",
];
try {
  if (!process.argv.includes("--apply")) {
    const targets =
      await db`SELECT id,owner_id,created_at FROM invitations WHERE created_at<'2026-11-25' ORDER BY id`;
    assert.equal(targets.length, 39);
    assert.ok(targets.every((row) => !keep.includes(row.id)));
    await mkdir(directory, { recursive: true });
    await writeFile(manifestUrl, JSON.stringify({ keep, targets }, null, 2), {
      flag: "wx",
      mode: 0o600,
    });
    console.log(
      JSON.stringify({
        protected: keep,
        targets: targets.length,
        manifest: manifestUrl.pathname,
      }),
    );
  } else {
    const manifest = JSON.parse(await readFile(manifestUrl, "utf8"));
    assert.deepEqual(manifest.keep, keep);
    assert.equal(manifest.targets.length, 39);
    const ids = manifest.targets.map((r: { id: string }) => r.id);
    assert.equal(new Set(ids).size, 39);
    assert.ok(ids.every((id: string) => !keep.includes(id)));
    await db.begin(async (tx) => {
      await tx`SET LOCAL lock_timeout='10s'`;
      await tx`SET LOCAL statement_timeout='30s'`;
      await tx`LOCK TABLE invitations IN SHARE ROW EXCLUSIVE MODE`;
      const customers =
        await tx`SELECT i.id,i.owner_id,i.slug,i.status,t.format FROM invitations i JOIN templates t ON t.id=i.template_id WHERE i.id=ANY(${tx.array(keep)}::uuid[]) ORDER BY i.id`;
      assert.equal(customers.length, 2);
      assert.ok(
        customers.some(
          (r) =>
            r.id === keep[0] &&
            r.slug === "GQo39e" &&
            r.status === "published" &&
            r.format === "web",
        ),
      );
      assert.ok(
        customers.some(
          (r) =>
            r.id === keep[1] &&
            r.owner_id === "0658941a-7d69-45a4-8ea4-3f8928331a07" &&
            r.format === "image",
        ),
      );
      const current =
        await tx`SELECT id,owner_id,created_at FROM invitations WHERE id=ANY(${tx.array(ids)}::uuid[]) ORDER BY id FOR UPDATE`;
      assert.deepEqual(JSON.parse(JSON.stringify(current)), manifest.targets);
      const actor = (
        await tx`SELECT id,is_admin,telegram_user_id,disabled_at FROM users WHERE disabled_at IS NULL ORDER BY created_at`
      ).find(hasAdminRole);
      assert.ok(actor, "No active administrator");
      const backup: Record<string, unknown> = {};
      for (const table of tables)
        backup[table] = await tx.unsafe(`SELECT * FROM ${table}`);
      const protectedSnapshot = async () => {
        const snapshot: Record<string, unknown> = {};
        for (const table of tables.filter(
          (t) =>
            ![
              "media_assets",
              "jobs",
              "admin_audit_log",
              "payment_webhook_events",
            ].includes(t),
        ))
          snapshot[table] = await tx.unsafe(
            `SELECT to_jsonb(t) value FROM ${table} t WHERE ${table === "invitations" ? "id" : "invitation_id"}=ANY($1::uuid[]) ORDER BY to_jsonb(t)::text`,
            [keep],
          );
        snapshot.webhooks =
          await tx`SELECT to_jsonb(e) value FROM payment_webhook_events e JOIN payment_orders p ON p.id=e.order_id WHERE p.invitation_id=ANY(${tx.array(keep)}::uuid[]) ORDER BY e.event_id`;
        snapshot.users =
          await tx`SELECT to_jsonb(u) value FROM users u WHERE id IN (SELECT owner_id FROM invitations WHERE id=ANY(${tx.array(keep)}::uuid[])) ORDER BY u.id`;
        return JSON.stringify(snapshot);
      };
      const before = await protectedSnapshot();
      await writeFile(
        new URL("backup.json", directory),
        JSON.stringify(backup),
        { flag: "wx", mode: 0o600 },
      );
      for (const id of ids) {
        const removed = await purgeInvitation(tx, id);
        await recordAdminChange(tx, actor.id, "invitation.delete", id, null, {
          permanent: true,
          reason:
            "Owner-authorized removal of pre-launch test data; preserve both first customers",
          ...removed,
        });
      }
      assert.equal(
        await protectedSnapshot(),
        before,
        "Customer records changed: rolling back",
      );
      assert.equal(
        (
          await tx`SELECT id FROM invitations WHERE id=ANY(${tx.array(ids)}::uuid[])`
        ).length,
        0,
      );
      assert.equal(
        (
          await tx`SELECT id FROM deleted_invitation_ids WHERE id=ANY(${tx.array(ids)}::uuid[])`
        ).length,
        39,
      );
      const totals =
        await tx`SELECT count(*)::int count,sum(amount_minor)::text minor FROM payment_orders WHERE verified_at IS NOT NULL`;
      console.log(
        JSON.stringify({
          deleted: 39,
          protectedCustomersVerified: true,
          paymentTotals: totals,
        }),
      );
    });
    console.log("Cleanup committed.");
  }
} finally {
  await closeDb();
}
