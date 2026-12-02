import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type postgres from "postgres";
import {
  purgeInvitation,
  purgeInvitationSchema,
} from "../apps/web/src/server/purge-invitation";

test("permanent deletion removes dependencies, preserves another customer, rolls back and prevents resurrection", async () => {
  const db = new PGlite();
  try {
    for (const name of [
      "0001_foundation.sql",
      "0009_catalog_music.sql",
      "0051_manual_gift_receipts.sql",
      "0061_invitation_view_counts.sql",
      "0151_admin_audit_log.sql",
      "0152_admin_management.sql",
      "0155_pulau_gift_intentions.sql",
      "0160_nodze_payments.sql",
      "0239_admin_invitation_grants.sql",
      "0241_invitation_brand_clicks.sql",
      "0245_permanent_invitation_deletion.sql",
    ]) {
      await db.exec(
        await readFile(
          new URL("../packages/database/migrations/" + name, import.meta.url),
          "utf8",
        ),
      );
    }
    const owner = crypto.randomUUID(),
      target = crypto.randomUUID(),
      keep = crypto.randomUUID();
    await db.query(
      "INSERT INTO users(id,telegram_user_id,display_name) VALUES($1,123,'Test')",
      [owner],
    );
    for (const id of [target, keep]) {
      await db.query(
        "INSERT INTO invitations(id,owner_id,template_id,data) VALUES($1,$2,'suzani','{}')",
        [id, owner],
      );
      await db.query(
        "INSERT INTO platform_payments(invitation_id,owner_id,template_id,template_name,amount_minor,note,idempotency_key,created_by,updated_by) VALUES($1,$2,'suzani','Suzani',100,'Test payment',gen_random_uuid(),$2,$2)",
        [id, owner],
      );
      await db.query(
        "INSERT INTO jobs(type,payload) VALUES('guest-notification',jsonb_build_object('invitationId',$1::text))",
        [id],
      );
    }
    const order = crypto.randomUUID();
    await db.query(
      "INSERT INTO payment_orders(id,invitation_id,owner_id,template_id,template_name,identity_snapshot,amount_minor,currency,request_body,idempotency_key) VALUES($1::uuid,$2,$3,'suzani','Suzani','{}',100,'UZS','{}',$1::text)",
      [order, target, owner],
    );
    await db.query(
      "INSERT INTO payment_webhook_events(event_id,order_id,body_hash) VALUES(gen_random_uuid(),$1,'test')",
      [order],
    );
    await db.query(
      "INSERT INTO jobs(type,payload) VALUES('payment-confirmation',jsonb_build_object('orderId',$1::text))",
      [order],
    );
    await db.query(
      "INSERT INTO wishes(invitation_id,name,message) VALUES($1,'Guest','Test wish')",
      [target],
    );
    const shared = crypto.randomUUID(),
      unused = crypto.randomUUID();
    for (const asset of [shared, unused])
      await db.query(
        "INSERT INTO media_assets(id,owner_id,draft_id,object_key,filename,mime_type,size_bytes,status) VALUES($1::uuid,$2,$3,$1::text,'test.png','image/png',10,'ready')",
        [asset, owner, target],
      );
    await db.query(
      "UPDATE invitations SET data=jsonb_build_object('asset',$1::text) WHERE id=$2",
      [shared, keep],
    );
    const receiptAsset = crypto.randomUUID();
    await db.query(
      "INSERT INTO media_assets(id,owner_id,object_key,filename,mime_type,size_bytes,status) VALUES($1::uuid,$2,$1::text,'receipt.png','image/png',10,'ready')",
      [receiptAsset, owner],
    );
    await db.query(
      "INSERT INTO gift_receipts(invitation_id,asset_id,giver_names,file_hash,destination) VALUES($1,$2,'Guest','test','{}')",
      [target, receiptAsset],
    );
    const query = async (sql: string, params: unknown[]) =>
      (await db.query(sql, params)).rows;
    const tag = Object.assign(
      (parts: TemplateStringsArray, ...values: unknown[]) =>
        query(
          parts.reduce((s, p, i) => s + (i ? "$" + i : "") + p, ""),
          values,
        ),
      {
        unsafe: query,
        array: (v: unknown[]) => v,
        json: (v: unknown) => JSON.stringify(v),
      },
    );
    const tx = tag as unknown as postgres.TransactionSql;
    await db.exec("BEGIN");
    await purgeInvitation(tx, target);
    await db.exec("ROLLBACK");
    assert.equal(
      (await db.query("SELECT id FROM invitations WHERE id=$1", [target])).rows
        .length,
      1,
    );
    assert.equal(
      (await db.query("SELECT id FROM deleted_invitation_ids")).rows.length,
      0,
    );
    await db.exec("BEGIN");
    const result = await purgeInvitation(tx, target);
    await db.exec("COMMIT");
    assert.equal(result.onlineOrders, 1);
    assert.equal(result.manualPayments, 1);
    assert.equal((await db.query("SELECT id FROM invitations")).rows.length, 1);
    assert.equal(
      (await db.query("SELECT id FROM invitations WHERE id=$1", [keep])).rows
        .length,
      1,
    );
    assert.equal(
      (await db.query("SELECT id FROM platform_payments")).rows.length,
      1,
    );
    assert.equal((await db.query("SELECT id FROM jobs")).rows.length, 3);
    assert.equal(result.mediaFiles, 2);
    assert.deepEqual((await db.query("SELECT id FROM media_assets")).rows, [
      { id: shared },
    ]);
    assert.equal(
      (await db.query("SELECT event_id FROM payment_webhook_events")).rows
        .length,
      0,
    );
    assert.equal((await db.query("SELECT id FROM wishes")).rows.length, 0);
    await assert.rejects(
      db.query("INSERT INTO invitations(id,owner_id,data) VALUES($1,$2,'{}')", [
        target,
        owner,
      ]),
      /permanently deleted/,
    );
    await assert.rejects(purgeInvitation(tx, target), /topilmadi/);
  } finally {
    await db.close();
  }
});

test("purge input requires an explicit ID and reason and rejects authority fields", () => {
  const valid = {
    action: "purge",
    reason: "Removing my test",
    confirmationId: crypto.randomUUID(),
  };
  assert.ok(purgeInvitationSchema.safeParse(valid).success);
  for (const input of [
    { ...valid, confirmationId: "" },
    { ...valid, reason: "x" },
    { ...valid, ownerId: crypto.randomUUID() },
    { ...valid, isAdmin: true },
  ])
    assert.equal(purgeInvitationSchema.safeParse(input).success, false);
});
