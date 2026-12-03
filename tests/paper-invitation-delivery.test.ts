import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, mkdtemp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { PGlite } from "@electric-sql/pglite";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";
import { completeInvitation } from "./fixtures/publication";
import { grantTestPurchase } from "./fixtures/payment";
import {
  enqueuePaymentNotifications,
  processPaymentNotifications,
} from "../apps/web/src/server/payment-notifications";
import { processPaperInvitationNotifications } from "../apps/web/src/server/paper-invitation-notifications";
import { downloadStaticImage } from "../apps/web/src/server/static-images";
import type { PaperNotificationOptions } from "../apps/web/src/server/paper-invitation-notifications";

// Run production queue/export SQL in embedded PostgreSQL, with external sends
// intercepted. No configured account, database, bot or payment provider is used.
function tag(client: any): any {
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
  return sql;
}

test("paper payment, final export and ordered Telegram delivery recover without duplicates", async (t) => {
  const db = new PGlite();
  const globals = globalThis as any;
  const previousDb = globals.fotihaDatabase;
  const sql = tag(db);
  const temporary = await mkdtemp(
    path.join(tmpdir(), "fotiha-paper-delivery-"),
  );
  const keys = [
    "DATABASE_URL",
    "APP_URL",
    "TELEGRAM_BOT_TOKEN",
    "SESSION_SECRET",
    "MEDIA_STORAGE",
    "LOCAL_MEDIA_DIR",
    "VERCEL",
  ] as const;
  const previousEnv = Object.fromEntries(
    keys.map((key) => [key, process.env[key]]),
  );
  const previousFetch = globalThis.fetch;
  const previousCwd = process.cwd();
  process.chdir(fileURLToPath(new URL("../apps/web/", import.meta.url)));
  globals.fotihaDatabase = sql;
  Object.assign(process.env, {
    DATABASE_URL: "postgres://isolated-fixture",
    APP_URL: "https://invitation.example",
    TELEGRAM_BOT_TOKEN: "fixture-no-network",
    SESSION_SECRET: "isolated-paper-export-encryption-secret",
    MEDIA_STORAGE: "local",
    LOCAL_MEDIA_DIR: temporary,
  });
  delete process.env.VERCEL;
  globalThis.fetch = async () => {
    throw new Error("External requests are forbidden");
  };
  const tiny = await sharp({
    create: { width: 30, height: 42, channels: 3, background: "white" },
  })
    .png()
    .toBuffer();
  const exportFixture: NonNullable<
    PaperNotificationOptions["exportImage"]
  > = async (id) => {
    const [row] = await sql`SELECT data FROM invitations WHERE id=${id}`;
    return {
      bytes: tiny,
      filename: "test.png",
      exportedAt: new Date().toISOString(),
      invitation: row.data,
    };
  };
  const sent = async () => ({ state: "sent" as const });
  async function fixture(templateId = "mayin-novda") {
    const owner = {
      id: randomUUID(),
      telegramUserId: String(Math.floor(Math.random() * 1e12)),
      displayName: "Isolated paper creator",
      isAdmin: false,
    };
    const invitation = normalizeInvitation({
      ...completeInvitation(),
      templateId,
    });
    await sql`INSERT INTO users(id,telegram_user_id,display_name) VALUES(${owner.id},${owner.telegramUserId},${owner.displayName})`;
    await sql`INSERT INTO telegram_connections(user_id,telegram_chat_id,status) VALUES(${owner.id},${owner.telegramUserId},'active')`;
    await sql`INSERT INTO invitations(id,owner_id,template_id,data) VALUES(${invitation.id},${owner.id},${templateId},${sql.json(invitation)})`;
    await grantTestPurchase(sql, invitation, owner.id);
    const [order] =
      await sql`SELECT id FROM payment_orders WHERE invitation_id=${invitation.id}`;
    await sql.begin((tx: any) =>
      enqueuePaymentNotifications(tx, invitation.id),
    );
    return { owner, invitation, orderId: String(order.id) };
  }
  async function ready(id: string) {
    await sql`UPDATE jobs SET status='completed',completed_at=now() WHERE type='payment-confirmation'
      AND payload->>'orderId' IN (SELECT id::text FROM payment_orders WHERE invitation_id=${id})`;
  }
  async function state(id: string) {
    return (
      await sql`SELECT * FROM jobs WHERE idempotency_key=${"paper-invitation:" + id}`
    )[0];
  }
  try {
    const directory = new URL(
      "../packages/database/migrations/",
      import.meta.url,
    );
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
    ])
      await db.exec(await readFile(new URL(name, directory), "utf8"));
    await sql`INSERT INTO templates(id,name,price_minor,published) VALUES('mayin-novda','Mayin novda',500000,true),('gulbarg','Gulbarg',500000,true),('anor','Anor',4900000,true)`;
    await sql`INSERT INTO template_supported_event_types(template_id,event_type) VALUES('mayin-novda','wedding'),('gulbarg','wedding'),('anor','wedding')`;

    await t.test(
      "both new designs export real full-size images; confirmation precedes photo and repeat downloads reuse bytes",
      async () => {
        for (const templateId of ["mayin-novda", "gulbarg"]) {
          const f = await fixture(templateId);
          await sql.begin((tx: any) =>
            enqueuePaymentNotifications(tx, f.invitation.id),
          );
          assert.equal(
            (
              await sql`SELECT count(*)::int AS n FROM jobs WHERE type='paper-invitation' AND payload->>'invitationId'=${f.invitation.id}`
            )[0].n,
            1,
          );
          assert.equal(
            await processPaperInvitationNotifications({
              invitationId: f.invitation.id,
              send: async () => {
                assert.fail("receipt must arrive first");
              },
            }),
            0,
          );
          const order: string[] = [];
          await processPaymentNotifications({
            orderId: f.orderId,
            send: async (_chat, message) => {
              order.push("receipt");
              assert.doesNotMatch(
                message.text,
                /PNG rasmni|Qayta to‘lov qilish shart emas/,
              );
              return sent();
            },
            paper: {
              send: async (chat, message) => {
                order.push("photo");
                assert.equal(chat, f.owner.telegramUserId);
                assert.match(message.caption, /<b>TEST VENUE<\/b>/);
                assert.doesNotMatch(message.caption, /Test address/);
                const metadata = await sharp(message.photo).metadata();
                assert.deepEqual(
                  [metadata.width, metadata.height],
                  [1500, 2100],
                );
                return sent();
              },
            },
          });
          assert.deepEqual(order, ["receipt", "photo"]);
          assert.equal((await state(f.invitation.id)).status, "completed");
          const [saved] =
            await sql`SELECT data,identity_locked_at,slug,status FROM invitations WHERE id=${f.invitation.id}`;
          assert.ok(saved.data.imageExportedAt);
          assert.ok(saved.identity_locked_at);
          assert.equal(saved.slug, null);
          assert.equal(saved.status, "draft");
          const first = await downloadStaticImage(
            f.invitation.id,
            f.invitation.revision,
            "uz-Latn",
            f.owner,
          );
          const repeat = await downloadStaticImage(
            f.invitation.id,
            f.invitation.revision,
            "uz-Latn",
            f.owner,
          );
          assert.ok(first.bytes.equals(repeat.bytes));
          assert.equal(first.exportedAt, repeat.exportedAt);
          assert.equal(
            await processPaymentNotifications({
              orderId: f.orderId,
              send: async () => {
                assert.fail("no duplicate receipt");
              },
              paper: {
                send: async () => {
                  assert.fail("no duplicate photo");
                },
              },
            }),
            0,
          );
        }
        const files = await readdir(
          path.join(temporary, "paper-invitations/v1"),
        );
        assert.equal(
          files.length,
          2,
          "one reusable private artifact per design/event",
        );
        const sealed = await readFile(
          path.join(temporary, "paper-invitations/v1", files[0]),
        );
        assert.notEqual(
          sealed.subarray(1, 4).toString(),
          "PNG",
          "stored bytes are encrypted",
        );
      },
    );

    await t.test(
      "website invitations never enqueue a paper photo",
      async () => {
        const f = await fixture("anor");
        assert.equal(await state(f.invitation.id), undefined);
      },
    );

    await t.test(
      "failed rendering retries safely and unknown Telegram acceptance is never repeated",
      async () => {
        const f = await fixture();
        await ready(f.invitation.id);
        await processPaperInvitationNotifications({
          invitationId: f.invitation.id,
          exportImage: async () => {
            throw new Error("render interrupted");
          },
          send: async () => {
            assert.fail("nothing prepared");
          },
        });
        assert.equal((await state(f.invitation.id)).status, "queued");
        await sql`UPDATE jobs SET available_at=now() WHERE idempotency_key=${"paper-invitation:" + f.invitation.id}`;
        await processPaperInvitationNotifications({
          invitationId: f.invitation.id,
          exportImage: exportFixture,
          send: async () => ({ state: "uncertain" }),
        });
        assert.equal((await state(f.invitation.id)).status, "uncertain");
        assert.equal(
          await processPaperInvitationNotifications({
            invitationId: f.invitation.id,
            exportImage: exportFixture,
            send: async () => {
              assert.fail("must not resend");
            },
          }),
          0,
        );
        await sql.begin((tx: any) =>
          enqueuePaymentNotifications(tx, f.invitation.id),
        );
        assert.equal((await state(f.invitation.id)).status, "uncertain");
      },
    );

    await t.test(
      "known rate limits retry once and stale send claims become uncertain",
      async () => {
        const f = await fixture();
        await ready(f.invitation.id);
        await processPaperInvitationNotifications({
          invitationId: f.invitation.id,
          exportImage: exportFixture,
          send: async () => ({ state: "retry", after: 42 }),
        });
        assert.equal((await state(f.invitation.id)).status, "queued");
        await sql`UPDATE jobs SET available_at=now() WHERE idempotency_key=${"paper-invitation:" + f.invitation.id}`;
        await processPaperInvitationNotifications({
          invitationId: f.invitation.id,
          exportImage: exportFixture,
          send: sent,
        });
        assert.equal((await state(f.invitation.id)).status, "completed");
        await sql`UPDATE jobs SET status='processing',locked_at=now()-interval '3 minutes' WHERE idempotency_key=${"paper-invitation:" + f.invitation.id}`;
        await processPaperInvitationNotifications({
          invitationId: f.invitation.id,
          exportImage: exportFixture,
          send: async () => {
            assert.fail("interrupted send is ambiguous");
          },
        });
        assert.equal((await state(f.invitation.id)).status, "uncertain");
      },
    );

    await t.test(
      "a crashed preparation can retry, and a concurrent content edit cannot send an obsolete image",
      async () => {
        const f = await fixture();
        await ready(f.invitation.id);
        await sql`UPDATE jobs SET status='preparing',locked_at=now()-interval '3 minutes' WHERE idempotency_key=${"paper-invitation:" + f.invitation.id}`;
        await processPaperInvitationNotifications({
          invitationId: f.invitation.id,
          exportImage: exportFixture,
          send: sent,
        });
        assert.equal((await state(f.invitation.id)).status, "completed");
        const edited = await fixture();
        await ready(edited.invitation.id);
        await processPaperInvitationNotifications({
          invitationId: edited.invitation.id,
          exportImage: async (...args) => {
            const image = await exportFixture(...args);
            await sql`UPDATE invitations SET data=jsonb_set(data,'{revision}',to_jsonb((data->>'revision')::int+1)) WHERE id=${edited.invitation.id}`;
            return image;
          },
          send: async () => {
            assert.fail("must not send stale artwork/caption");
          },
        });
        assert.equal((await state(edited.invitation.id)).status, "queued");
      },
    );

    await t.test(
      "suspended recipients and refunded purchases are excluded, including changes during rendering",
      async () => {
        const f = await fixture();
        await ready(f.invitation.id);
        await processPaperInvitationNotifications({
          invitationId: f.invitation.id,
          exportImage: async (...args) => {
            await sql`UPDATE users SET disabled_at=now() WHERE id=${f.owner.id}`;
            return exportFixture(...args);
          },
          send: async () => {
            assert.fail("recipient suspended during export");
          },
        });
        await sql`UPDATE jobs SET available_at=now() WHERE idempotency_key=${"paper-invitation:" + f.invitation.id}`;
        await processPaperInvitationNotifications({
          invitationId: f.invitation.id,
          exportImage: exportFixture,
          send: sent,
        });
        assert.equal((await state(f.invitation.id)).status, "skipped");
        const refunded = await fixture();
        await ready(refunded.invitation.id);
        await sql`UPDATE payment_orders SET status='REFUNDED' WHERE id=${refunded.orderId}`;
        await processPaperInvitationNotifications({
          invitationId: refunded.invitation.id,
          exportImage: exportFixture,
          send: async () => {
            assert.fail("refunded purchase");
          },
        });
        assert.equal((await state(refunded.invitation.id)).status, "skipped");
      },
    );
  } finally {
    process.chdir(previousCwd);
    globalThis.fetch = previousFetch;
    globals.fotihaDatabase = previousDb;
    for (const key of keys) {
      const value = previousEnv[key];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await db.close();
    assert.ok(
      temporary.startsWith(path.join(tmpdir(), "fotiha-paper-delivery-")),
    );
    await rm(temporary, { recursive: true, force: true });
  }
});
