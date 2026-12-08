import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { completeInvitation } from "./fixtures/publication";
import type { SessionUser } from "../packages/contracts/src/index";
import type { NodzePayment } from "../apps/web/src/server/nodze";
import {
  createCheckout,
  applyPayment,
  reconcilePayments,
  refreshPayment,
} from "../apps/web/src/server/payments";
import { runPaymentMaintenance } from "../apps/web/src/server/payment-maintenance";
import { publishInvitationInTransaction } from "../apps/web/src/server/publication";
import {
  checkPaymentRecovery,
  claimPaymentCompletion,
  acknowledgePaymentCompletion,
  recoverOwnerPayment,
} from "../apps/web/src/server/payment-recovery";

import { hasDuePaymentRecovery } from "../apps/web/src/server/payment-recovery-hint";

test("payment maintenance schedule remains Vercel Hobby-compatible", async () => {
  const config = JSON.parse(await readFile(new URL("../apps/web/vercel.json", import.meta.url), "utf8"));
  const cron = config.crons.find((entry: { path: string }) => entry.path === "/api/internal/payments");
  assert.ok(cron);
  assert.match(cron.schedule, /^([0-5]?\d) ([01]?\d|2[0-3]) \* \* \*$/, "Hobby requires a single daily minute/hour, without wildcards in either field");
});

// Production SQL and payment fulfillment in an isolated PostgreSQL engine.
function tag(client: any): any {
  let savepoint = 0;
  const sql = async (parts: TemplateStringsArray, ...values: unknown[]) =>
    (
      await client.query(
        parts
          .map((part, i) => part + (i < values.length ? `$${i + 1}` : ""))
          .join(""),
        values,
      )
    ).rows;
  sql.json = JSON.stringify;
  sql.begin = (fn: any) => client.transaction((tx: any) => fn(tag(tx)));
  sql.savepoint = async (fn: any) => {
    const name = `recovery_${++savepoint}`;
    await client.query(`SAVEPOINT ${name}`);
    try {
      const result = await fn(sql);
      await client.query(`RELEASE SAVEPOINT ${name}`);
      return result;
    } catch (error) {
      await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
      await client.query(`RELEASE SAVEPOINT ${name}`);
      throw error;
    }
  };
  return sql;
}

test("account recovery verifies payments and acknowledges each completion once", async (t) => {
  const db = new PGlite();
  const globals = globalThis as any;
  const previousDb = globals.fotihaDatabase;
  const previousFetch = globalThis.fetch;
  const keys = [
    "DATABASE_URL",
    "APP_URL",
    "NODZE_API_BASE_URL",
    "NODZE_API_KEY",
    "NODZE_WEBHOOK_SECRET",
    "PLATFORM_ADMIN_TELEGRAM_IDS",
  ];
  const env = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const sql = tag(db);
  globals.fotihaDatabase = sql;
  Object.assign(process.env, {
    DATABASE_URL: "postgres://isolated-recovery-test",
    APP_URL: "https://invitations.example",
    NODZE_API_BASE_URL: "https://payments.nodze.org/api/v1",
    NODZE_API_KEY: "mock-recovery-project-key",
    NODZE_WEBHOOK_SECRET: "mock-recovery-webhook-secret",
    PLATFORM_ADMIN_TELEGRAM_IDS: "",
  });
  const remote = new Map<string, NodzePayment>();
  let providerCalls = 0;
  let unavailable = false;
  globalThis.fetch = async (input, init) => {
    providerCalls++;
    assert.ok(
      String(input).startsWith("https://payments.nodze.org/api/v1/payments"),
    );
    assert.equal(
      new Headers(init?.headers).get("authorization"),
      "Bearer mock-recovery-project-key",
    );
    if (unavailable) throw new Error("Mock provider offline");
    if (init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      const payment: NodzePayment = {
        id: randomUUID(),
        orderId: body.orderId,
        amount: "49000.00",
        currency: "UZS",
        provider: "click",
        status: "PENDING",
        checkoutUrl: "https://my.click.uz/mock-recovery",
      };
      remote.set(payment.id, payment);
      return Response.json(payment);
    }
    const payment = remote.get(String(input).split("/").at(-1)!);
    assert.ok(payment, "Only fixture payments may be queried");
    return Response.json(payment);
  };
  let telegramId = 31000;
  async function account(admin = false): Promise<SessionUser> {
    const user = {
      id: randomUUID(),
      telegramUserId: String(++telegramId),
      displayName: "Recovery fixture",
      isAdmin: admin,
    };
    await sql`INSERT INTO users(id,telegram_user_id,display_name,is_admin) VALUES(${user.id},${user.telegramUserId},${user.displayName},${admin})`;
    return user;
  }
  async function draft(user: SessionUser, image = false) {
    const invitation = {
      ...completeInvitation(),
      ...(image
        ? {
            templateId: "oq-atirgul",
            venue: { latitude: 41.3, longitude: 69.2, mapUrl: "" },
          }
        : {}),
    };
    await sql`INSERT INTO invitations(id,owner_id,template_id,data) VALUES(${invitation.id},${user.id},${invitation.templateId},${sql.json(invitation)})`;
    return invitation;
  }
  async function purchase(user: SessionUser) {
    const invitation = await draft(user);
    const order = await createCheckout(
      invitation.id,
      invitation.revision,
      4900000,
      user,
    );
    return {
      invitation,
      order,
      payment: [...remote.values()].find((p) => p.orderId === order.id)!,
    };
  }
  async function acknowledge(user: SessionUser, id: string) {
    const claimed = await claimPaymentCompletion(user.id, id);
    assert.ok(claimed?.order);
    await acknowledgePaymentCompletion(user.id, id, claimed.claimToken);
    return claimed;
  }
  try {
    const directory = new URL(
      "../packages/database/migrations/",
      import.meta.url,
    );
    await db.exec("BEGIN");
    for (const name of [
      "0001_foundation.sql",
      "0002_template_categories.sql",
      "0007_template_event_compatibility.sql",
      "0009_catalog_music.sql",
      "0151_admin_audit_log.sql",
      "0152_admin_management.sql",
      "0160_nodze_payments.sql",
      "0162_two_invitation_states.sql",
      "0209_invitation_edit_approvals.sql",
      "0239_admin_invitation_grants.sql",
      "0245_permanent_invitation_deletion.sql",
    ]) {
      await db.exec(
        "SET CONSTRAINTS ALL IMMEDIATE; SET CONSTRAINTS ALL DEFERRED",
      );
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    }
    await db.exec("COMMIT");
    await db.exec(
      "ALTER TABLE templates ADD COLUMN format text NOT NULL DEFAULT 'web'",
    );
    await sql`INSERT INTO templates(id,name,price_minor,published) VALUES('anor','Anor',4900000,true),('oq-atirgul','Oq atirgul',500000,true)`;
    await sql`UPDATE templates SET format='image' WHERE id='oq-atirgul'`;
    await sql`INSERT INTO template_supported_event_types(template_id,event_type) VALUES('anor','wedding'),('oq-atirgul','wedding')`;
    const owner = await account();
    const stranger = await account();
    const admin = await account(true);

    // Rollout must not silently consume a completed purchase without display.
    const old = await purchase(owner);
    old.payment.status = "SUCCEEDED";
    await applyPayment(old.payment);
    const pendingBeforeMigration = await purchase(owner);
    await db.exec(
      await readFile(
        new URL("0249_invitation_completion_notices.sql", directory),
        "utf8",
      ),
    );
    await db.exec(
      await readFile(
        new URL("0250_acknowledge_only_displayed_completions.sql", directory),
        "utf8",
      ),
    );
    await db.exec(
      await readFile(
        new URL("0251_event_driven_invitation_completions.sql", directory),
        "utf8",
      ),
    );
    assert.equal(
      (await checkPaymentRecovery(owner.id)).completionId,
      old.order.id,
    );
    await acknowledge(owner, old.order.id);
    assert.equal((await checkPaymentRecovery(owner.id)).completionId, null);

    await t.test(
      "a pending payment completes without Click return or browser storage",
      async () => {
        const item = pendingBeforeMigration;
        let recovery = await checkPaymentRecovery(owner.id);
        const callsBeforeDiscovery = providerCalls;
        assert.equal(recovery.completionId, null);
        item.payment.status = "SUCCEEDED";
        await sql`UPDATE payment_orders SET sync_after=now()-interval '1 second' WHERE id=${item.order.id}`;
        assert.equal((await checkPaymentRecovery(owner.id)).completionId, null);
        assert.equal(
          providerCalls,
          callsBeforeDiscovery,
          "Browsing never queries the provider",
        );
        await reconcilePayments();
        recovery = await checkPaymentRecovery(owner.id);
        assert.equal(recovery.completionId, item.order.id);
        const [saved] =
          await sql`SELECT status,slug FROM invitations WHERE id=${item.invitation.id}`;
        assert.equal(saved.status, "published");
        assert.ok(saved.slug);
        const claimed = await acknowledge(owner, item.order.id);
        assert.ok(claimed.order!.url);
        await acknowledgePaymentCompletion(
          owner.id,
          item.order.id,
          claimed.claimToken,
        );
        assert.equal((await checkPaymentRecovery(owner.id)).completionId, null);
        assert.equal(
          await claimPaymentCompletion(owner.id, item.order.id),
          null,
          "later Click return cannot reopen acknowledged receipt",
        );
      },
    );

    await t.test(
      "two tabs claim atomically; abandoned claims expire without consuming success",
      async () => {
        const item = await purchase(owner);
        item.payment.status = "SUCCEEDED";
        await applyPayment(item.payment);
        await checkPaymentRecovery(owner.id);
        const claims = await Promise.all([
          claimPaymentCompletion(owner.id, item.order.id),
          claimPaymentCompletion(owner.id, item.order.id),
        ]);
        assert.equal(claims.filter(Boolean).length, 1);
        const first = claims.find(Boolean)!;
        assert.equal((await checkPaymentRecovery(owner.id)).completionId, null);
        await sql`UPDATE invitation_completion_notices SET claim_until=now()-interval '1 second' WHERE id=${item.order.id}`;
        assert.equal(
          (await checkPaymentRecovery(owner.id)).completionId,
          item.order.id,
        );
        const second = await claimPaymentCompletion(owner.id, item.order.id);
        assert.ok(second);
        await assert.rejects(
          acknowledgePaymentCompletion(
            owner.id,
            item.order.id,
            first.claimToken,
          ),
          (e: any) => e.code === "COMPLETION_CLAIM_EXPIRED",
        );
        await acknowledgePaymentCompletion(
          owner.id,
          item.order.id,
          second.claimToken,
        );
      },
    );

    await t.test(
      "ownership, forged tokens and disabled accounts cannot consume another receipt",
      async () => {
        const item = await purchase(owner);
        item.payment.status = "SUCCEEDED";
        await applyPayment(item.payment);
        await checkPaymentRecovery(owner.id);
        assert.equal(
          (await checkPaymentRecovery(stranger.id)).completionId,
          null,
        );
        assert.equal(
          await claimPaymentCompletion(stranger.id, item.order.id),
          null,
        );
        assert.equal(
          await claimPaymentCompletion(admin.id, item.order.id),
          null,
          "Admin authority does not make another creator's receipt personal",
        );
        const claim = await claimPaymentCompletion(owner.id, item.order.id);
        assert.ok(claim);
        await assert.rejects(
          acknowledgePaymentCompletion(
            stranger.id,
            item.order.id,
            claim.claimToken,
          ),
        );
        await assert.rejects(
          acknowledgePaymentCompletion(owner.id, item.order.id, randomUUID()),
        );
        await sql`UPDATE users SET disabled_at=now() WHERE id=${owner.id}`;
        await assert.rejects(
          checkPaymentRecovery(owner.id),
          (e: any) => e.code === "ACCOUNT_UNAVAILABLE",
        );
        await assert.rejects(
          acknowledgePaymentCompletion(
            owner.id,
            item.order.id,
            claim.claimToken,
          ),
        );
        await sql`UPDATE users SET disabled_at=NULL WHERE id=${owner.id}`;
        await acknowledgePaymentCompletion(
          owner.id,
          item.order.id,
          claim.claimToken,
        );
      },
    );

    await t.test(
      "provider failure does not mark pending paid; verified success survives provider failure",
      async () => {
        const item = await purchase(owner);
        await sql`UPDATE payment_orders SET sync_after=now()-interval '1 second' WHERE id=${item.order.id}`;
        unavailable = true;
        assert.deepEqual(await checkPaymentRecovery(owner.id), {
          completionId: null,
        });
        unavailable = false;
        item.payment.status = "SUCCEEDED";
        await applyPayment(item.payment);
        unavailable = true;
        assert.equal(
          (await checkPaymentRecovery(owner.id)).completionId,
          item.order.id,
        );
        await acknowledge(owner, item.order.id);
        unavailable = false;
      },
    );

    await t.test(
      "confirmed money with a publication issue is recoverable and never charged twice",
      async () => {
        const item = await purchase(owner);
        const changed = {
          ...item.invitation,
          content: {
            ...item.invitation.content,
            "uz-Latn": {
              ...item.invitation.content["uz-Latn"],
              venueName: "",
              address: "",
            },
          },
        };
        await sql`UPDATE invitations SET data=${sql.json(changed)} WHERE id=${item.invitation.id}`;
        item.payment.status = "SUCCEEDED";
        await applyPayment(item.payment);
        assert.equal(
          (await checkPaymentRecovery(owner.id)).completionId,
          item.order.id,
        );
        const notice = await acknowledge(owner, item.order.id);
        assert.equal(notice.order!.status, "SUCCEEDED");
        assert.equal(notice.order!.url, null);
        assert.ok(notice.order!.publicationError);
        const calls = providerCalls;
        await sql`UPDATE invitations SET data=${sql.json(item.invitation)} WHERE id=${item.invitation.id}`;
        await sql`UPDATE payment_orders SET sync_after=now()-interval '1 second' WHERE id=${item.order.id}`;
        await refreshPayment(item.order.id, owner.id);
        assert.equal(
          providerCalls,
          calls,
          "Already verified money needs no provider lookup during fulfillment retry",
        );
        assert.equal(
          (await checkPaymentRecovery(owner.id)).completionId,
          null,
          "Repair cannot replay an acknowledged purchase",
        );
        assert.equal(
          (
            await sql`SELECT status FROM invitations WHERE id=${item.invitation.id}`
          )[0].status,
          "published",
        );
        assert.equal(
          (
            await sql`SELECT id FROM payment_orders WHERE invitation_id=${item.invitation.id}`
          ).length,
          1,
        );
      },
    );

    await t.test(
      "account discovery never refreshes any pending attempt",
      async () => {
        const item = await purchase(owner);
        await sql`UPDATE payment_orders SET sync_after=now()-interval '1 second' WHERE id=${item.order.id}`;
        const count = providerCalls;
        assert.equal((await checkPaymentRecovery(owner.id)).completionId, null);
        assert.equal(
          (await checkPaymentRecovery(stranger.id)).completionId,
          null,
        );
        assert.equal(providerCalls, count);
        item.payment.status = "FAILED";
        await applyPayment(item.payment);
      },
    );

    await t.test(
      "admin's own web/image completion uses grants without provider calls or revenue",
      async () => {
        const count = providerCalls;
        const web = await draft(admin);
        await sql.begin((tx: any) =>
          publishInvitationInTransaction(tx, web.id, web.revision, {
            ...admin,
            isAdmin: false,
          }),
        );
        const recovery = await checkPaymentRecovery(admin.id);
        assert.ok(recovery.completionId);
        const claim = await acknowledge(admin, recovery.completionId);
        assert.equal(claim.invitation.id, web.id);
        assert.ok(claim.order!.url);
        const image = await draft(admin, true);
        await createCheckout(image.id, image.revision, 500000, admin);
        assert.equal(
          (await checkPaymentRecovery(admin.id)).completionId,
          null,
          "unfinished admin export is not a completed invitation",
        );
        await sql`UPDATE invitations SET data=jsonb_set(data,'{imageExportedAt}',to_jsonb(now()::text)) WHERE id=${image.id}`;
        const imageRecovery = await checkPaymentRecovery(admin.id);
        assert.ok(imageRecovery.completionId);
        const imageClaim = await acknowledge(admin, imageRecovery.completionId);
        assert.equal(imageClaim.invitation.id, image.id);
        assert.equal(imageClaim.order!.url, null);
        assert.equal(providerCalls, count);
        assert.equal(
          (await sql`SELECT * FROM payment_orders WHERE owner_id=${admin.id}`)
            .length,
          0,
        );
        assert.equal(
          (
            await sql`SELECT * FROM admin_payment_records WHERE owner_id=${admin.id}`
          ).length,
          0,
        );
      },
    );

    await t.test(
      "recovery never gives ordinary users admin grants, even for a forged role",
      async () => {
        const item = await draft(stranger);
        const forged = { ...stranger, isAdmin: true };
        await assert.rejects(
          sql.begin((tx: any) =>
            publishInvitationInTransaction(tx, item.id, item.revision, forged),
          ),
          (e: any) => e.code === "PAYMENT_REQUIRED",
        );
        assert.equal(
          (await checkPaymentRecovery(stranger.id)).completionId,
          null,
        );
        assert.equal(
          (
            await sql`SELECT * FROM admin_invitation_grants WHERE owner_id=${stranger.id}`
          ).length,
          0,
        );
      },
    );

    await t.test(
      "account notification count stays consistent across completion, acknowledgement and withdrawal",
      async () => {
        const user = await account();
        const count = async () =>
          Number(
            (
              await sql`SELECT unseen_completion_count FROM users WHERE id=${user.id}`
            )[0].unseen_completion_count,
          );
        const first = await purchase(user);
        const second = await purchase(user);
        assert.equal(
          await count(),
          0,
          "Pending payments do not produce attention or polling",
        );
        first.payment.status = second.payment.status = "SUCCEEDED";
        await Promise.all([
          applyPayment(first.payment),
          applyPayment(second.payment),
        ]);
        assert.equal(await count(), 2);
        await applyPayment(first.payment);
        assert.equal(await count(), 2, "Webhook replay never increments twice");
        const claimed = await claimPaymentCompletion(user.id);
        assert.ok(claimed);
        assert.equal(
          await acknowledgePaymentCompletion(
            user.id,
            claimed.order.id,
            claimed.claimToken,
          ),
          true,
        );
        assert.equal(
          await count(),
          1,
          "Another completion cannot be cleared by this acknowledgement",
        );
        const remaining = await claimPaymentCompletion(user.id);
        assert.ok(remaining);
        await sql`UPDATE payment_orders SET status='REFUNDED' WHERE id=${remaining.order.id}`;
        assert.equal(await count(), 0);
        await assert.rejects(
          acknowledgePaymentCompletion(
            user.id,
            remaining.order.id,
            remaining.claimToken,
          ),
        );
        assert.equal(await claimPaymentCompletion(user.id), null);
        const deleted = await purchase(user);
        deleted.payment.status = "SUCCEEDED";
        await applyPayment(deleted.payment);
        assert.equal(await count(), 1);
        await sql`UPDATE invitations SET status='deleted' WHERE id=${deleted.invitation.id}`;
        assert.equal(await count(), 0);
        await sql`DELETE FROM invitation_completion_notices WHERE owner_id=${user.id}`;
        assert.equal(
          await count(),
          0,
          "Purging withdrawn/acknowledged records never decrements twice",
        );
      },
    );

    await db.exec(
      await readFile(
        new URL("0252_owner_payment_recovery_index.sql", directory),
        "utf8",
      ),
    );
    await t.test(
      "entry recovers a missed webhook once, isolates owners and throttles competing tabs",
      async () => {
        const user = await account();
        const item = await purchase(user);
        const before = providerCalls;
        assert.equal(await hasDuePaymentRecovery(user.id), false);
        await sql`UPDATE payment_orders SET sync_after=now()-interval '1 second' WHERE id=${item.order.id}`;
        assert.equal(await hasDuePaymentRecovery(user.id), true);
        const other = await account();
        assert.equal(await hasDuePaymentRecovery(other.id), false);
        await recoverOwnerPayment(other.id);
        assert.equal(providerCalls, before);
        item.payment.status = "SUCCEEDED"; // Intentionally omit webhook.
        await Promise.all([
          recoverOwnerPayment(user.id),
          recoverOwnerPayment(user.id),
        ]);
        assert.equal(providerCalls, before + 1);
        assert.equal(await hasDuePaymentRecovery(user.id), false);
        assert.equal(
          (await checkPaymentRecovery(user.id)).completionId,
          item.order.id,
        );
        await acknowledge(user, item.order.id);
        await recoverOwnerPayment(user.id);
        assert.equal(providerCalls, before + 1);
        assert.equal((await checkPaymentRecovery(user.id)).completionId, null);
      },
    );
    await t.test(
      "provider outage retains the same order and cooldown for later recovery",
      async () => {
        const user = await account();
        const item = await purchase(user);
        await sql`UPDATE payment_orders SET sync_after=now()-interval '1 second' WHERE id=${item.order.id}`;
        const before = providerCalls;
        unavailable = true;
        assert.equal(
          (await recoverOwnerPayment(user.id)).hasUnseenCompletion,
          false,
        );
        assert.equal(await hasDuePaymentRecovery(user.id), false);
        await recoverOwnerPayment(user.id);
        assert.equal(providerCalls, before + 1);
        unavailable = false;
        item.payment.status = "SUCCEEDED";
        await sql`UPDATE payment_orders SET sync_after=now()-interval '1 second' WHERE id=${item.order.id}`;
        assert.equal(
          (await recoverOwnerPayment(user.id)).hasUnseenCompletion,
          true,
        );
        assert.equal(
          (await sql`SELECT id FROM payment_orders WHERE owner_id=${user.id}`)
            .length,
          1,
        );
        await acknowledge(user, item.order.id);
      },
    );
    await t.test(
      "one entry checks one order and skips deleted, terminal, disabled and admin-free events",
      async () => {
        const user = await account();
        await purchase(user);
      const recent = await purchase(user);
      recent.payment.status = "SUCCEEDED";
      await sql`UPDATE payment_orders SET created_at=now()+interval '1 second' WHERE id=${recent.order.id}`;
        await sql`UPDATE payment_orders SET sync_after=now()-interval '1 minute' WHERE owner_id=${user.id}`;
        const before = providerCalls;
        await recoverOwnerPayment(user.id);
        assert.equal(providerCalls, before + 1);
      assert.equal((await checkPaymentRecovery(user.id)).completionId, recent.order.id, "An older abandoned attempt must not hide the recent purchase");
      await acknowledge(user, recent.order.id);
        await sql`UPDATE invitations SET status='deleted' WHERE owner_id=${user.id}`;
        assert.equal(await hasDuePaymentRecovery(user.id), false);
        await recoverOwnerPayment(user.id);
        assert.equal(providerCalls, before + 1);
        await sql`UPDATE payment_orders SET status='FAILED' WHERE owner_id=${user.id}`;
        assert.equal(await hasDuePaymentRecovery(user.id), false);
        await sql`UPDATE users SET disabled_at=now() WHERE id=${user.id}`;
        await assert.rejects(
          recoverOwnerPayment(user.id),
          (e: any) => e.code === "ACCOUNT_UNAVAILABLE",
        );
        assert.equal(await hasDuePaymentRecovery(admin.id), false);
        await recoverOwnerPayment(admin.id);
        assert.equal(providerCalls, before + 1);
      },
    );

    await t.test(
      "worker cooldown and lease keep unresolved recovery independent of visits",
      async () => {
        const user = await account();
        const item = await purchase(user);
        for (const seconds of [60, 60, 60]) {
          await sql`UPDATE payment_orders SET sync_after=now()-interval '1 second' WHERE id=${item.order.id}`;
          await refreshPayment(item.order.id, user.id);
          const [row] =
            await sql`SELECT extract(epoch from sync_after-now()) AS wait FROM payment_orders WHERE id=${item.order.id}`;
          assert.ok(
            Number(row.wait) > seconds - 2 && Number(row.wait) <= seconds,
            `Backoff should be ${seconds}s`,
          );
        }
        const calls = providerCalls;
        await sql`UPDATE payment_worker_state SET lease_until=now()+interval '1 minute' WHERE id=true`;
        assert.equal((await runPaymentMaintenance()).busy, true);
        assert.equal(providerCalls, calls);
        await sql`UPDATE payment_worker_state SET lease_until=NULL WHERE id=true`;
        item.payment.status = "SUCCEEDED";
        await sql`UPDATE payment_orders SET sync_after=now()-interval '1 second' WHERE id=${item.order.id}`;
        assert.equal((await runPaymentMaintenance()).busy, false);
        const [heartbeat] =
          await sql`SELECT last_finished_at,lease_until FROM payment_worker_state WHERE id=true`;
        assert.ok(heartbeat.last_finished_at);
        assert.equal(heartbeat.lease_until, null);
        assert.equal(
          (await checkPaymentRecovery(user.id)).completionId,
          item.order.id,
        );
        await acknowledge(user, item.order.id);
      },
    );

    await t.test(
      "failed/refunded/deleted purchases do not redirect or show success",
      async () => {
        const failed = await purchase(stranger);
        failed.payment.status = "FAILED";
        await applyPayment(failed.payment);
        assert.deepEqual(await checkPaymentRecovery(stranger.id), {
          completionId: null,
        });
        const refunded = await purchase(stranger);
        refunded.payment.status = "SUCCEEDED";
        await applyPayment(refunded.payment);
        await checkPaymentRecovery(stranger.id);
        // A persisted refund is terminal; recovery must never announce it as paid.
        await sql`UPDATE payment_orders SET status='REFUNDED' WHERE id=${refunded.order.id}`;
        assert.equal(
          (await checkPaymentRecovery(stranger.id)).completionId,
          null,
        );
        assert.equal(
          await claimPaymentCompletion(stranger.id, refunded.order.id),
          null,
        );
        await sql`UPDATE invitations SET status='deleted' WHERE id=${refunded.invitation.id}`;
        assert.equal(
          (await checkPaymentRecovery(stranger.id)).completionId,
          null,
        );
      },
    );
  } finally {
    globals.fotihaDatabase = previousDb;
    globalThis.fetch = previousFetch;
    for (const key of keys) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
    await db.close();
  }
});
