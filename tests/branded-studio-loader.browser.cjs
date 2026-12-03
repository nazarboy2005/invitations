// Run against pnpm dev. No account, saved invitations, or server writes required.
const { chromium } = require("../apps/web/node_modules/playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");

(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath:
      process.env.CHROME_PATH ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const loader = page.locator("[data-studio-loader]");
  const clock = () => loader.locator("[data-running]");
  async function pause() {
    await loader.locator('[data-running="true"]').waitFor();
    await loader.evaluate((element) =>
      element
        .getAnimations({ subtree: true })
        .forEach((animation) => animation.pause()),
    );
  }
  async function finish() {
    await clock().evaluate((element) =>
      element.getAnimations().forEach((animation) => animation.finish()),
    );
  }
  let releaseSession;
  const sessionGate = new Promise((resolve) => {
    releaseSession = resolve;
  });
  await page.route("**/api/auth/session", async (route) => {
    await sessionGate;
    await route.fulfill({ json: { user: null } });
  });
  try {
    await page.goto("http://127.0.0.1:3001/studio?new=1&template=anor", {
      waitUntil: "domcontentloaded",
    });
    await pause();
    assert.equal(await loader.getAttribute("data-ready"), "false");
    assert.equal(
      await loader.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
      "rgb(250, 250, 250)",
    );
    assert.equal(
      await loader.evaluate((element) => getComputedStyle(element).position),
      "fixed",
    );
    assert.equal(await loader.locator('[data-heart="drawn"]').count(), 1);
    await finish();
    await page.locator('[data-studio-loader][data-cycle="2"]').waitFor();
    await pause();
    releaseSession();
    await page.locator('[data-studio-loader][data-ready="true"]').waitFor();
    // Draft recovery must not remount the loader or reveal a partial cycle.
    assert.equal(await loader.getAttribute("data-cycle"), "2");
    assert.equal(
      await page
        .locator("[data-studio-content]")
        .evaluate((element) => element.inert),
      true,
    );
    await loader.evaluate((element) =>
      element.getAnimations({ subtree: true }).forEach((animation) => {
        animation.currentTime = 3200 * 0.82;
      }),
    );
    await fs.mkdir("outputs/studio-loader", { recursive: true });
    await page.screenshot({ path: "outputs/studio-loader/studio-opening.png" });
    await finish();
    await loader.waitFor({ state: "detached" });
    assert.equal(
      await page
        .locator("[data-studio-content]")
        .evaluate((element) => element.inert),
      false,
    );
    await page
      .getByRole("button", { name: "Qoralamani saqlash va chiqish" })
      .waitFor();
    // Fast recovery still gets one full pass, including a natural clock end.
    await page.reload({ waitUntil: "domcontentloaded" });
    await pause();
    await page.locator('[data-studio-loader][data-ready="true"]').waitFor();
    assert.equal(await loader.getAttribute("data-cycle"), "1");
    assert.equal(
      await clock().evaluate(
        (element) => element.getAnimations()[0].effect.getTiming().duration,
      ),
      3200,
    );
    await clock().evaluate((element) => {
      const animation = element.getAnimations()[0];
      animation.currentTime = 2900;
      animation.play();
    });
    await loader.waitFor({ state: "detached" });
    // Reduced motion keeps the brand static but still honors the boundary.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await pause();
    await page.locator('[data-studio-loader][data-ready="true"]').waitFor();
    assert.equal(
      await loader
        .locator("[data-brand-signature] > p")
        .first()
        .evaluate((element) => getComputedStyle(element).animationName),
      "none",
    );
    await finish();
    await loader.waitFor({ state: "detached" });
    assert.deepEqual(errors, []);
    console.log(
      "PASS: Studio full cycles, delayed and fast draft recovery, blocked editor interaction, and reduced motion.",
    );
  } finally {
    releaseSession();
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
