// Disposable records against a localhost app. Never calls payment or Telegram APIs.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdir } from "node:fs/promises";
import { getDb, closeDb } from "../packages/database/src/index";
import { digest, randomToken } from "../apps/web/src/server/auth/crypto";
const origin = "http://127.0.0.1:3001";
const { chromium } = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
)("playwright") as typeof import("../apps/web/node_modules/playwright");
test("permanent deletion HTTP authorization, confirmation, audit and owner recovery", async () => {
  const db = getDb(),
    owner = crypto.randomUUID(),
    admin = crypto.randomUUID(),
    id = crypto.randomUUID();
  const tokens = {
    admin: randomToken(),
    owner: randomToken(),
    stale: randomToken(),
  };
  const request = (
    role: keyof typeof tokens | null,
    body: unknown,
    headers: Record<string, string> = {},
  ) =>
    fetch(`${origin}/api/admin/invitations/${id}`, {
      method: "PATCH",
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(role ? { Cookie: `taklifnoma_session=${tokens[role]}` } : {}),
        ...headers,
      },
      body: JSON.stringify(body),
    });
  const payload = {
    action: "purge",
    reason: "Disposable deletion verification",
    confirmationId: id,
  };
  try {
    for (const [user, isAdmin] of [
      [owner, false],
      [admin, true],
    ] as const)
      await db`INSERT INTO users(id,telegram_user_id,display_name,is_admin) VALUES(${user},${Math.floor(Math.random() * 1e12) + 1},'Disposable purge QA',${isAdmin})`;
    for (const role of ["owner", "admin", "stale"] as const)
      await db`INSERT INTO sessions(user_id,token_hash,created_at,expires_at,absolute_expires_at) VALUES(${role === "owner" ? owner : admin},${digest(tokens[role])},${new Date(Date.now() - (role === "stale" ? 8 * 86400000 : 0))},now()+interval '1 hour',now()+interval '1 hour')`;
    await db`INSERT INTO invitations(id,owner_id,status,data) VALUES(${id},${owner},'deleted','{}')`;
    for (const [role, headers, status] of [
      [null, {}, 401],
      ["owner", {}, 403],
      ["stale", {}, 401],
      ["admin", { Origin: "https://evil.example" }, 403],
      ["admin", { "sec-fetch-site": "cross-site" }, 403],
    ] as const) {
      const res = await request(role, payload, headers);
      assert.equal(res.status, status, await res.text());
      assert.match(res.headers.get("Cache-Control") ?? "", /no-store/);
    }
    assert.equal(
      (
        await request("admin", {
          ...payload,
          confirmationId: crypto.randomUUID(),
        })
      ).status,
      400,
    );
    assert.equal(
      (await request("admin", { ...payload, isAdmin: true })).status,
      400,
    );
    assert.equal(
      (await request("admin", { ...payload, reason: "x" })).status,
      400,
    );
    assert.equal(
      (await db`SELECT id FROM invitations WHERE id=${id}`).length,
      1,
    );
    await db`UPDATE rate_limits SET count=30 WHERE key=${"admin-write:" + admin}`;
    assert.equal((await request("admin", payload)).status, 429);
    await db`DELETE FROM rate_limits WHERE key=${"admin-write:" + admin}`;
    const browser = await chromium.launch({ headless: true });
    try {
      const context = await browser.newContext();
      await context.addCookies([
        { name: "taklifnoma_session", value: tokens.admin, url: origin },
      ]);
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(`${origin}/admin?view=invitations&q=${id}`);
      await page
        .getByRole("button", { name: "Butunlay o‘chirish", exact: true })
        .click();
      const dialog = page.getByRole("dialog");
      const confirm = dialog.getByRole("button", {
        name: "Butunlay o‘chirish",
        exact: true,
      });
      assert.equal(await confirm.isDisabled(), true);
      await dialog.getByLabel(/Tasdiqlash uchun/).fill(id);
      await dialog.getByLabel("Amal sababi").fill(payload.reason);
      assert.equal(await confirm.isEnabled(), true);
      await mkdir("test-results/purge-invitation", { recursive: true });
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        );
        await page.screenshot({
          path: `test-results/purge-invitation/confirmation-${width}.png`,
        });
      }
      await dialog
        .getByRole("button", { name: "Bekor qilish", exact: true })
        .click();
      assert.deepEqual(errors, []);
    } finally {
      await browser.close();
    }
    const result = await request("admin", payload);
    assert.equal(result.status, 200, await result.text());
    assert.equal(
      (await db`SELECT id FROM invitations WHERE id=${id}`).length,
      0,
    );
    const [audit] =
      await db`SELECT new_values FROM admin_audit_log WHERE actor_id=${admin} AND target_id=${id}`;
    assert.equal(audit.new_values.permanent, true);
    const ownerResponse = await fetch(`${origin}/api/invitations`, {
      headers: { Cookie: `taklifnoma_session=${tokens.owner}` },
    });
    assert.equal(ownerResponse.status, 200);
    assert.ok((await ownerResponse.json()).deletedIds.includes(id));
    assert.equal((await request("admin", payload)).status, 404);
  } finally {
    await db`DELETE FROM invitations WHERE id=${id}`;
    await db`DELETE FROM deleted_invitation_ids WHERE id=${id}`;
    await db`DELETE FROM admin_audit_log WHERE actor_id=${admin}`;
    await db`DELETE FROM sessions WHERE user_id IN (${owner},${admin})`;
    await db`DELETE FROM rate_limits WHERE key=${"admin-write:" + admin}`;
    await db`DELETE FROM users WHERE id IN (${owner},${admin})`;
    await closeDb();
  }
});
