import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getDb, closeDb } from "../packages/database/src/index";
import { removeMedia } from "../apps/web/src/server/storage";
const db = getDb();
const dir = new URL("../.data/invitation-cleanup-2026-12/", import.meta.url);
try {
  const manifest = JSON.parse(
    await readFile(new URL("manifest.json", dir), "utf8"),
  );
  const backup = JSON.parse(
    await readFile(new URL("backup.json", dir), "utf8"),
  );
  const ids = manifest.targets.map((r: { id: string }) => r.id);
  assert.equal(
    (
      await db`SELECT id FROM invitations WHERE id::text IN (SELECT jsonb_array_elements_text(${db.json(ids)}::jsonb))`
    ).length,
    0,
  );
  assert.equal(
    (
      await db`SELECT id FROM payment_orders WHERE invitation_id::text IN (SELECT jsonb_array_elements_text(${db.json(ids)}::jsonb))`
    ).length,
    0,
  );
  assert.equal(
    (
      await db`SELECT id FROM deleted_invitation_ids WHERE id::text IN (SELECT jsonb_array_elements_text(${db.json(ids)}::jsonb))`
    ).length,
    39,
  );
  const remaining =
    await db`SELECT i.id,i.slug,i.status,t.format FROM invitations i LEFT JOIN templates t ON t.id=i.template_id ORDER BY i.id`;
  assert.deepEqual(
    remaining.map((r) => r.id).sort(),
    [...manifest.keep].sort(),
  );
  const payments =
    await db`SELECT invitation_id,status,amount_minor FROM payment_orders ORDER BY invitation_id`;
  assert.equal(payments.length, 2);
  assert.ok(payments.every((p) => p.status === "SUCCEEDED"));
  assert.equal(
    payments.reduce((n, p) => n + Number(p.amount_minor), 0),
    10400000,
  );
  let files = 0;
  for (const asset of backup.media_assets) {
    if (!ids.includes(asset.draft_id)) continue;
    if ((await db`SELECT id FROM media_assets WHERE id=${asset.id}`).length)
      continue;
    await removeMedia(asset.object_key);
    await db`UPDATE jobs SET status='completed',completed_at=now() WHERE type='media-cleanup' AND payload->>'key'=${asset.object_key} AND status='queued'`;
    files++;
  }
  const response = await fetch("https://fotiha.uz/i/GQo39e", {
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.ok(html.includes("Самандар") && html.includes("Мохидил"));
  console.log(
    JSON.stringify({
      remaining,
      paymentCount: payments.length,
      revenueUZS: 104000,
      deletedTestInvitations: 39,
      removedUploadedFiles: files,
      publicCustomerPage: response.status,
    }),
  );
} finally {
  await closeDb();
}
