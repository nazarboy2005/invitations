// Run against pnpm dev: node --import tsx tests/studio-navigation.browser.mts
// All API requests are mocked; this never creates account or database records.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "../apps/web/node_modules/playwright/index.mjs";
import { createInvitation, TEMPLATES } from "../packages/contracts/src/index";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";

const origin = process.env.APP_URL ?? "http://127.0.0.1:3001";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const output = new URL("../outputs/studio-navigation/", import.meta.url);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const user = { id: "5defde8d-833c-4eaa-8325-3c8f2305856e", displayName: "Studio QA", isAdmin: false };
const exitName = "Qoralamani saqlash va chiqish";
const publishedOnly = process.argv.includes("--published-only");
const errors: string[] = [];
const paperPreview = await readFile(new URL("../apps/web/public/templates/gulbarg/preview.webp", import.meta.url));

async function openStudio(template: string, width: number, signedIn = false, published = false) {
  const invitation = normalizeInvitation(createInvitation(template));
  if (published) {
    invitation.status = "published";
    invitation.slug = "QAabcd";
    invitation.startsAt = "2027-06-14T18:30";
  }
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", error => { errors.push(error.message); console.error("Page error:", error.message); });
  let saveCount = 0;
  let save: (draft: typeof invitation) => Promise<{ status: number; json: unknown }> = async draft => ({ status: 200, json: { invitation: { ...draft, revision: draft.revision + 1 } } });
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/auth/session")
      return route.fulfill({ json: { user: signedIn ? user : null, configured: true } });
    if (url.pathname === "/api/catalog")
      return route.fulfill({ json: { templates: TEMPLATES.filter(t => t.published) } });
    if (url.pathname === "/api/static-images/preview")
      return route.fulfill({ contentType: "image/webp", body: paperPreview });
    if (url.pathname === `/api/invitations/${invitation.id}`)
      return route.fulfill({ json: { invitation, editAccess: { locked: published, deadlineAt: "2027-06-14T23:59:59+05:00", approvedEventDate: "2027-06-14" } } });
    if (url.pathname === "/api/invitations" && route.request().method() === "POST") {
      saveCount++;
      return route.fulfill(await save(route.request().postDataJSON().invitation));
    }
    assert.equal(route.request().method(), "GET", `Unexpected mutation: ${url.pathname}`);
    return route.fulfill({ json: { invitations: [], tracks: [], requests: [] } });
  });
  await context.addInitScript(({ draft, owner }) => {
    const key = `taklifnoma:draft:v1:${draft.id}`;
    if (!localStorage.getItem(key))
      localStorage.setItem(key, JSON.stringify({ invitation: draft, dirty: true, ownerId: owner }));
  }, { draft: invitation, owner: signedIn ? user.id : null });
  await page.goto(`${origin}/studio?draft=${invitation.id}`, { waitUntil: "domcontentloaded" });
  await page.locator("[data-studio-loader]").waitFor({ state: "detached" });
  try {
    await page.getByRole("button", { name: exitName, exact: true }).waitFor();
  } catch (error) {
    await page.screenshot({ path: new URL("failed-opening.png", output).pathname.replace(/^\/(\w:)/, "$1") });
    console.error((await page.locator("body").innerText()).slice(0, 3000));
    throw error;
  }
  const name = page.locator('[aria-labelledby="studio-people-title"] input').first();
  if (!published) await name.waitFor();
  return {
    context, page, name, invitation,
    exit: page.getByRole("button", { name: exitName, exact: true }),
    saves: () => saveCount,
    onSave: (handler: typeof save) => { save = handler; },
    stored: () => page.evaluate(id => JSON.parse(localStorage.getItem(`taklifnoma:draft:v1:${id}`)!), invitation.id),
  };
}

try {
  for (const template of publishedOnly ? [] : ["anor", "gulbarg"]) {
    for (const width of [320, 390, 1440]) {
      const t = await openStudio(template, width);
      try {
        const { page } = t;
        assert.equal(await page.getByRole("button", { name: "Saqlash", exact: true }).count(), 0);
        assert.equal(await page.getByRole("link", { name: /Rasmni ko‘rish|Mehmon sifatida ko‘rish/ }).count(), 0);
        assert.equal(await page.locator('a[href^="/preview?"]').count(), 0);
        if (width < 741) {
          assert.equal(await page.locator("[data-studio-content] > header").isVisible(), false);
          const edit = page.getByRole("button", { name: "Tahrirlash", exact: true });
          const preview = page.getByRole("button", { name: "Ko‘rinishi", exact: true });
          const arrowBox = (await t.exit.boundingBox())!;
          const editBox = (await edit.boundingBox())!;
          assert.ok(arrowBox.x < editBox.x && Math.abs(arrowBox.y - editBox.y) < 2);
          assert.ok(arrowBox.width >= 44 && arrowBox.height >= 44);
          await preview.click();
          assert.equal(await preview.getAttribute("aria-pressed"), "true");
          assert.equal(await t.exit.isVisible(), true);
          await edit.click();
        } else {
          assert.equal(await page.locator("[data-studio-content] > header").isVisible(), true);
          assert.equal(await page.locator("[data-studio-content] > header").getByRole("button", { name: exitName }).count(), 1);
        }
        assert.equal(await page.getByRole("button", { name: "Orqaga", exact: true }).isVisible(), true);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        if (width !== 320) await page.screenshot({ path: new URL(`${template}-${width}.png`, output).pathname.replace(/^\/(\w:)/, "$1") });
        // Exit immediately after typing, before the debounced autosave runs.
        await t.name.fill(`Saved ${template} ${width}`);
        await t.exit.click();
        await page.waitForURL("**/dashboard");
        const stored = await t.stored();
        assert.equal(stored.invitation.content["uz-Latn"].people[0], `Saved ${template} ${width}`);
        assert.equal(stored.invitation.status, "draft");
        assert.equal(stored.dirty, true);
        assert.equal(t.saves(), 0);
        console.log(`PASS: ${template} at ${width}px, controls, preview tabs, immediate local save and exit`);
      } finally { await t.context.close(); }
    }
  }

  for (const [template, width] of (publishedOnly ? [] : [["anor", 1440], ["gulbarg", 390]]) as [string, number][]) {
    const t = await openStudio(template, width, true);
    try {
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      t.onSave(async draft => { await gate; return { status: 200, json: { invitation: { ...draft, revision: 2 } } }; });
      await t.name.fill("Account draft");
      const saving = t.page.waitForRequest(r => r.url().endsWith("/api/invitations") && r.method() === "POST");
      await t.exit.click();
      await saving;
      assert.ok(!t.page.url().endsWith("/dashboard"));
      assert.equal(await t.exit.isDisabled(), true);
      release();
      await t.page.waitForURL("**/dashboard");
      const stored = await t.stored();
      assert.equal(stored.invitation.content["uz-Latn"].people[0], "Account draft");
      assert.equal(stored.invitation.revision, 2);
      assert.equal(stored.dirty, false);
      assert.equal(t.saves(), 1);
      console.log(`PASS: ${template} waits for account save before exit and retains the saved revision`);
    } finally { await t.context.close(); }
  }

  if (!publishedOnly) {
    const failure = await openStudio("anor", 390, true);
    try {
      failure.onSave(async () => ({ status: 500, json: { error: { message: "Test save failure" } } }));
      await failure.name.fill("Recoverable draft");
      await failure.exit.click();
      await failure.page.getByRole("alert").filter({ hasText: "Test save failure" }).waitFor();
      assert.ok(!failure.page.url().endsWith("/dashboard"));
      assert.equal((await failure.stored()).invitation.content["uz-Latn"].people[0], "Recoverable draft");
      failure.onSave(async draft => ({ status: 200, json: { invitation: { ...draft, revision: 2 } } }));
      await failure.exit.click();
      await failure.page.waitForURL("**/dashboard");
      console.log("PASS: failed account save retains the editor and draft; retry saves and exits");
    } finally { await failure.context.close(); }
  }

  for (const width of [390, 1440]) {
    const t = await openStudio("anor", width, true, true);
    try {
      assert.equal(await t.page.locator("[data-studio-content] > header").isVisible(), true);
      assert.equal(await t.page.getByText("Nashr qilingan", { exact: true }).isVisible(), true);
      assert.equal(await t.page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      await t.page.screenshot({ path: new URL(`published-${width}.png`, output).pathname.replace(/^\/(\w:)/, "$1") });
      await t.exit.click();
      await t.page.waitForURL("**/dashboard");
      assert.equal((await t.stored()).invitation.status, "published");
      assert.equal(t.saves(), 1);
      console.log(`PASS: published invitation at ${width}px retains its sharing controls and publication status on exit`);
    } finally { await t.context.close(); }
  }

  assert.deepEqual(errors, []);
} finally { await browser.close(); }
