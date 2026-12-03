// Local application QA with disposable records; no provider calls or messages.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { chromium } from "../apps/web/node_modules/playwright-core/index.mjs";
import { getDb, closeDb } from "../packages/database/src/index";
import { digest, randomToken } from "../apps/web/src/server/auth/crypto";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";
import { completeInvitation } from "../tests/fixtures/publication";

const release = process.argv.includes("--release");
const origin = process.env.STATIC_QA_ORIGIN ?? "http://127.0.0.1:3001";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const outArg = process.argv.find((arg) => arg.startsWith("--out="))?.slice(6);
const out = fileURLToPath(
  new URL(
    outArg
      ? `../${outArg}/`
      : `../docs/templates/two-paper-invitations-verification/${release ? "release/" : ""}`,
    import.meta.url,
  ),
);
await mkdir(out, { recursive: true });
const sql = getDb();
const ids = ["mayin-novda", "gulbarg"];
const names = ["Mayin novda", "Gulbarg"];
const owners = [randomUUID(), randomUUID()];
const tokens = [randomToken(), randomToken()];
const invitations = ids.map((templateId) => {
  const invitation = normalizeInvitation({
    ...completeInvitation(),
    templateId,
  });
  Object.assign(invitation.content["uz-Latn"], {
    greeting: "Assalomu alaykum, aziz mehmon!",
    hosts: "Nodir va Madina oilalari",
  });
  invitation.venue = {
    latitude: 41.311,
    longitude: 69.279,
    mapUrl: "https://yandex.uz/maps/?ll=69.279%2C41.311&z=16",
  };
  return normalizeInvitation(invitation);
});
const unpaid = normalizeInvitation({
  ...completeInvitation(),
  templateId: ids[0],
});
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
async function post(route: string, body: unknown, who = 0) {
  return fetch(origin + route, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      ...(who >= 0 ? { Cookie: `taklifnoma_session=${tokens[who]}` } : {}),
    },
    body: JSON.stringify(body),
  });
}
async function okay(response: Response, status = 200) {
  assert.equal(
    response.status,
    status,
    response.status === status
      ? undefined
      : (await response.text()).slice(0, 500),
  );
}
try {
  for (const [index, owner] of owners.entries()) {
    await sql`INSERT INTO users(id,telegram_user_id,display_name,is_admin) VALUES(${owner},${-Math.floor(Math.random() * 1e12) - 1},'Disposable paper invitation QA',${index === 0})`;
    await sql`INSERT INTO sessions(user_id,token_hash,user_agent,expires_at,absolute_expires_at) VALUES(${owner},${digest(tokens[index])},'Two paper QA',now()+interval '1 hour',now()+interval '1 hour')`;
  }
  for (const invitation of invitations) {
    if (release)
      await okay(await post("/api/invitations", { invitation }), 201);
    else
      await sql`INSERT INTO invitations(id,owner_id,template_id,status,data) VALUES(${invitation.id},${owners[0]},${invitation.templateId},'draft',${sql.json(invitation)})`;
  }
  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.addCookies([
    { name: "taklifnoma_session", value: tokens[0], url: origin },
  ]);
  const page = await context.newPage();
  page.setDefaultTimeout(60000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (
      response.status() >= 400 &&
      /static-images|api\/auth|api\/catalog|\.webp/.test(response.url())
    )
      errors.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });
  async function ready(alt: string) {
    const image = page.getByAltText(alt);
    await image.waitFor();
    await image.evaluate((img: HTMLImageElement) => img.decode());
    assert.equal(
      await image.evaluate(
        (img: HTMLImageElement) => img.naturalWidth / img.naturalHeight,
      ),
      5 / 7,
    );
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
    );
  }
  for (const viewport of [
    { width: 1440, height: 1000 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    for (const [index, id] of ids.entries()) {
      await page.goto(`${origin}/preview?template=${id}`);
      await ready("Taklifnoma namunasi");
      await page.screenshot({
        path: out + `${id}-preview-${viewport.width}.png`,
        fullPage: true,
      });
      await page.goto(`${origin}/studio/${invitations[index].id}`);
      if (viewport.width < 700)
        await page
          .getByRole("button", { name: "Ko‘rinishi", exact: true })
          .click();
      await ready("Rasm taklifnoma ko‘rinishi");
      await page.screenshot({
        path: out + `${id}-studio-${viewport.width}.png`,
        fullPage: true,
      });
      console.log(
        `PASS ${id}: ${viewport.width}px preview and authored Studio, no overflow`,
      );
    }
    if (release) {
      await page.goto(origin + "/templates");
      await page
        .getByRole("button", { name: "Rasm taklifnoma", exact: true })
        .click();
      for (const name of names) {
        const card = page.getByRole("button", {
          name: `${name}: batafsil ko‘rish`,
          exact: true,
        });
        await card.scrollIntoViewIfNeeded();
        await card
          .locator("img")
          .first()
          .evaluate((img: HTMLImageElement) => img.decode());
        await card.click();
        await page
          .getByRole("dialog")
          .locator("img")
          .first()
          .evaluate((img: HTMLImageElement) => img.decode());
        await page.getByRole("button", { name: "Yopish", exact: true }).click();
      }
      await page.screenshot({
        path: out + `catalog-${viewport.width}.png`,
        fullPage: true,
      });
    }
  }
  if (release) {
    await okay(await post("/api/invitations", { invitation: unpaid }, 1), 201);
    await okay(
      await post(
        `/api/invitations/${unpaid.id}/image`,
        { revision: unpaid.revision, locale: "uz-Latn" },
        1,
      ),
      402,
    );
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto(origin + "/studio?new=1");
    await page
      .getByRole("group", { name: "Taklifnoma formati" })
      .getByRole("button", { name: "Rasm taklifnoma", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Tadbir turi", exact: true })
      .click();
    await page.getByRole("option", { name: "Fotiha", exact: true }).click();
    for (const id of ids)
      assert.ok(
        await page
          .locator(`[data-template-id="${id}"] button[data-card-art]`)
          .first()
          .isVisible(),
      );
    await page.screenshot({ path: out + "studio-fotiha-selection.png" });
    for (const [index, invitation] of invitations.entries()) {
      let response = await post("/api/invitations", {
        invitation: {
          ...invitation,
          templateId: ids[(index + 1) % ids.length],
        },
      });
      await okay(response, 201);
      let saved = (await response.json()).invitation;
      assert.deepEqual(saved.content["uz-Latn"], invitation.content["uz-Latn"]);
      response = await post("/api/invitations", {
        invitation: { ...saved, templateId: invitation.templateId },
      });
      await okay(response, 201);
      saved = (await response.json()).invitation;
      const reopened = await fetch(
        `${origin}/api/invitations/${invitation.id}`,
        { headers: { Cookie: `taklifnoma_session=${tokens[0]}` } },
      );
      await okay(reopened);
      assert.equal(
        (await reopened.json()).invitation.templateId,
        invitation.templateId,
      );
      await okay(
        await post("/api/invitations", {
          invitation: { ...saved, eventType: "birthday" },
        }),
        409,
      );
      await okay(
        await post(
          `/api/invitations/${invitation.id}/image`,
          { revision: saved.revision, locale: "uz-Latn" },
          -1,
        ),
        401,
      );
      await okay(
        await post(
          `/api/invitations/${invitation.id}/image`,
          { revision: saved.revision, locale: "uz-Latn" },
          1,
        ),
        404,
      );
      const download = await post(`/api/invitations/${invitation.id}/image`, {
        revision: saved.revision,
        locale: "uz-Latn",
      });
      await okay(download);
      const png = Buffer.from(await download.arrayBuffer());
      const meta = await sharp(png).metadata();
      assert.equal(meta.width, 1500);
      assert.equal(meta.height, 2100);
      await writeFile(out + `${invitation.templateId}-owned-download.png`, png);
      const [row] =
        await sql`SELECT data,identity_locked_at,slug FROM invitations WHERE id=${invitation.id}`;
      assert.ok(row.identity_locked_at);
      assert.ok(row.data.imageExportedAt);
      assert.equal(row.slug, null);
      assert.equal(
        (
          await sql`SELECT count(*)::int AS n FROM payment_orders WHERE invitation_id=${invitation.id}`
        )[0].n,
        0,
      );
      const changed = structuredClone(row.data);
      changed.content["uz-Latn"].people[0] = "Changed identity";
      await okay(await post("/api/invitations", { invitation: changed }), 403);
      const correction = structuredClone(row.data);
      correction.content["uz-Latn"].address = "Corrected authored address";
      correction.venue.mapUrl = "https://yandex.uz/maps/-/QAmanualVenue";
      response = await post("/api/invitations", { invitation: correction });
      await okay(response, 201);
      saved = (await response.json()).invitation;
      response = await post(`/api/invitations/${invitation.id}/image`, {
        revision: saved.revision,
        locale: "uz-Latn",
      });
      await okay(response);
      await response.arrayBuffer();
      console.log(
        `PASS ${invitation.templateId}: save/reopen/switch, compatibility, private PNG, admin entitlement, identity lock, venue correction/repeat download`,
      );
    }
  }
  assert.deepEqual(errors, []);
  console.log(
    `PASS ${release ? "release" : "preflight"}: no browser or asset failures`,
  );
} finally {
  await browser?.close();
  await sql.begin(async (tx) => {
    const invitationIds = [...invitations.map((i) => i.id), unpaid.id];
    await tx`DELETE FROM admin_invitation_grants WHERE invitation_id IN ${tx(invitationIds)}`;
    await tx`DELETE FROM invitation_audit_log WHERE invitation_id IN ${tx(invitationIds)}`;
    await tx`DELETE FROM invitations WHERE owner_id IN ${tx(owners)}`;
    await tx`DELETE FROM sessions WHERE user_id IN ${tx(owners)}`;
    await tx`DELETE FROM users WHERE id IN ${tx(owners)}`;
  });
  await closeDb();
}
