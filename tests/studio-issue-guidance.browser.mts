// Local UI checks with mocked APIs: no accounts, payments or saved records.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "../apps/web/node_modules/playwright/index.mjs";
import {
  TEMPLATES,
  addLanguage,
  type Invitation,
} from "../packages/contracts/src/index";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";
import { publicationIssues } from "../packages/contracts/src/publication";
import { completeInvitation } from "./fixtures/publication";

const origin = process.env.APP_URL ?? "http://127.0.0.1:3001";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const output = new URL("../outputs/studio-issue-guidance/", import.meta.url);
await mkdir(output, { recursive: true });
const poster = await readFile(
  new URL("../apps/web/public/templates/gulbarg/preview.webp", import.meta.url),
);
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const errors: string[] = [];

async function open(invitation: Invitation, width: number, reduced = false) {
  const context = await browser.newContext({
    viewport: { width, height: 850 },
    reducedMotion: reduced ? "reduce" : "no-preference",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("https://**", (route) => route.abort());
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/session")
      return route.fulfill({ json: { user: null, configured: true } });
    if (path === "/api/catalog")
      return route.fulfill({
        json: { templates: TEMPLATES.filter((t) => t.published) },
      });
    if (path === "/api/static-images/preview")
      return route.fulfill({ contentType: "image/webp", body: poster });
    assert.equal(
      route.request().method(),
      "GET",
      `Unexpected mutation: ${path}`,
    );
    return route.fulfill({ json: { invitations: [], tracks: [], places: [] } });
  });
  await context.addInitScript(
    (draft) =>
      localStorage.setItem(
        `taklifnoma:draft:v1:${draft.id}`,
        JSON.stringify({ invitation: draft, dirty: true, ownerId: null }),
      ),
    invitation,
  );
  await page.goto(`${origin}/studio?draft=${invitation.id}`, {
    waitUntil: "domcontentloaded",
  });
  await page.locator("[data-studio-loader]").waitFor({ state: "detached" });
  await page.locator("[data-studio-content]").waitFor();
  async function review() {
    const steps = page.locator("[data-mobile-steps]");
    if (await steps.isVisible())
      await steps.evaluate((element: HTMLDetailsElement) => {
        element.open = true;
      });
    await page
      .getByRole("button", { name: /Yakunlash/ })
      .filter({ visible: true })
      .first()
      .click();
    await page
      .getByRole("heading", { name: "Yakunlash", exact: true })
      .waitFor();
  }
  async function reveal(path: string, targetPath: string, shot?: string) {
    await review();
    const issue = publicationIssues(normalizeInvitation(invitation)).find(
      (item) => item.path === path,
    );
    assert.ok(issue, path);
    await page.getByTitle(issue.message, { exact: true }).click();
    const target = page.locator(`[data-issue-path="${targetPath}"]`);
    await page
      .locator(`[data-issue-path="${targetPath}"][data-issue-reveal]`)
      .waitFor();
    assert.equal(
      await target.getAttribute("data-issue-reveal"),
      reduced ? "still" : "pulse",
    );
    const result = await target.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const host = element
        .closest('[class*="editorScroll"]')!
        .getBoundingClientRect();
      const style = getComputedStyle(element, "::after");
      return {
        visible: rect.top < host.bottom && rect.bottom > host.top,
        iterations: style.animationIterationCount,
        animation: style.animationName,
        inputFocused:
          document.activeElement instanceof HTMLInputElement ||
          document.activeElement instanceof HTMLTextAreaElement,
      };
    });
    assert.equal(
      result.visible,
      true,
      `${targetPath} scrolled into the editor viewport`,
    );
    assert.equal(
      result.inputFocused,
      false,
      "guidance must not open the mobile keyboard",
    );
    if (reduced) assert.equal(result.animation, "none");
    else assert.equal(result.iterations, "2");
    if (shot) {
      await target.evaluate((element) =>
        element.getAnimations({ subtree: true }).forEach((animation) => {
          animation.pause();
          animation.currentTime = 300;
        }),
      );
      await page.screenshot({ path: fileURLToPath(new URL(shot, output)) });
    }
    console.log(
      `PASS ${width}px ${reduced ? "reduced" : "motion"}: ${path} → ${targetPath}`,
    );
  }
  return { page, context, reveal, review };
}

try {
  for (const [width, reduced] of [
    [1440, false],
    [390, false],
    [390, true],
  ] as const) {
    const invitation = normalizeInvitation({
      ...completeInvitation(),
      templateId: "gulbarg",
    });
    invitation.content["uz-Latn"].people[1] = "";
    invitation.content["uz-Latn"].message = "";
    invitation.content["uz-Latn"].address = "";
    invitation.content["uz-Latn"].venueName = "";
    invitation.startsAt = "";
    const t = await open(invitation, width, reduced);
    try {
      await t.review();
      const pay = t.page.getByRole("button", { name: /To‘lash va PNG/ });
      const checklist = t.page.locator("[data-readiness-checklist]");
      assert.ok(await pay.isEnabled());
      const before = await pay.boundingBox();
      await t.page.locator('[class*="editorScroll"]').evaluate(el => { el.scrollTop = 0; });
      assert.deepEqual(await pay.boundingBox(), before, "payment stays fixed while scrolling");
      if (width === 390) {
        await t.page.getByRole("button", { name: "Ko‘rinishi", exact: true }).click();
        assert.ok(await pay.isVisible(), "payment available in preview");
      }
      await pay.click();
      await t.page.waitForFunction("document.activeElement?.hasAttribute('data-readiness-checklist')");
      assert.ok(await checklist.isVisible());
      assert.equal(await checklist.evaluate(el => el.getAnimations().length > 0), !reduced);
      await pay.click();
      await t.page.waitForTimeout(700);
      assert.equal(await checklist.evaluate(el => getComputedStyle(el).transform), "none");
      console.log(`PASS ${width}px: fixed payment, checklist feedback, preview return, reduced=${reduced}`);
      await t.reveal("content.uz-Latn.people", "people.1");
      await t.reveal("content.uz-Latn.message", "message");
      await t.reveal("startsAt", "startsAt");
      await t.reveal("content.uz-Latn.venueName", "venueName");
      await t.reveal(
        "content.uz-Latn.address",
        "address",
        `venue-${width}-${reduced ? "reduced" : "motion"}.png`,
      );
      assert.equal(
        await t.page
          .getByText("Bu dizaynda QR kod yo‘q.", { exact: false })
          .count(),
        1,
      );
      // Clicking the same error again restarts guidance after returning to review.
      await t.reveal("content.uz-Latn.address", "address");
    } finally {
      await t.context.close();
    }
  }
  const qr = normalizeInvitation({
    ...completeInvitation(),
    templateId: "oq-atirgul",
  });
  const qrUI = await open(qr, 390);
  try {
    await qrUI.reveal("venue.mapUrl", "venue.mapUrl", "qr-location-mobile.png");
    assert.ok(
      await qrUI.page
        .getByText("Yandex Maps havolasi · QR kod uchun zarur", { exact: true })
        .isVisible(),
    );
  } finally {
    await qrUI.context.close();
  }

  let web = addLanguage(completeInvitation(), "ru");
  web.content.ru = {
    ...web.content["uz-Latn"],
    people: ["", ""],
    programTitles: {},
  };
  web.program = [{ id: "test-program", time: "" }];
  web.gift = { ...web.gift, enabled: true, cardNumber: "", cardHolder: "" };
  web.contacts.phoneNumber = "invalid-phone";
  web.optionalFeatures.contacts = true;
  const webUI = await open(web, 1440);
  try {
    await webUI.reveal("content.ru.people", "people.0");
    assert.equal(
      await webUI.page
        .locator('[data-issue-path="people.0"] input')
        .inputValue(),
      "",
      "opened the Russian editor, not the populated Uzbek variant",
    );
    await webUI.reveal("program.0.time", "program.test-program.time");
    await webUI.reveal(
      "content.ru.programTitles.test-program",
      "program.test-program.title",
    );
    await webUI.reveal("gift", "gift.cardNumber", "gift-desktop.png");
    await webUI.reveal("contacts.phoneNumber", "contacts.phoneNumber");
  } finally {
    await webUI.context.close();
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
