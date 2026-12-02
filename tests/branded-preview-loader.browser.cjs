// Run against pnpm dev. Held source responses exercise real readiness boundaries.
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
  const loader = page.locator("[data-preview-loader]");
  const clock = () => loader.locator("[data-running]");
  async function pause() {
    await clock()
      .filter({ has: page.locator('[data-heart="drawn"]') })
      .waitFor();
    await page.locator('[data-preview-loader] [data-running="true"]').waitFor();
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
  let releaseSource;
  const gate = new Promise((resolve) => {
    releaseSource = resolve;
  });
  let releaseMusic;
  const musicGate = new Promise((resolve) => {
    releaseMusic = resolve;
  });
  try {
    await fs.mkdir("outputs/preview-loader", { recursive: true });
    await page.route("**/templates/anor/source/index.html*", async (route) => {
      await gate;
      await route.continue().catch(() => {});
    });
    await page.route("**/api/music", async (route) => {
      await musicGate;
      await route.fulfill({ json: { tracks: [] } }).catch(() => {});
    });
    await page.goto("http://127.0.0.1:3001/preview?template=anor&qaSilent=1", {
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
    const signature = loader.locator("[data-brand-signature]");
    assert.equal(
      await signature.innerText(),
      "Fotiha.uz\n\nYaxshi kunlarda birga",
    );
    assert.equal(
      await signature
        .locator("p")
        .first()
        .evaluate((element) => getComputedStyle(element).color),
      "rgb(0, 0, 0)",
    );
    assert.equal(
      await signature
        .locator("span")
        .evaluate((element) => getComputedStyle(element).color),
      "rgb(0, 0, 0)",
    );
    await loader.evaluate((element) =>
      element.getAnimations({ subtree: true }).forEach((animation) => {
        animation.currentTime = 3200 * 0.82;
      }),
    );
    await page.screenshot({
      path: "outputs/preview-loader/integrated-preview.png",
    });

    // A complete pass with a delayed source starts a new pass, never reveals.
    await finish();
    await page.locator('[data-preview-loader][data-cycle="2"]').waitFor();
    await pause();
    releaseSource();
    await page
      .locator('[data-preview-loader][data-ready="true"]')
      .waitFor({ timeout: 20000 });
    // Readiness and completed child animations cannot truncate the current pass.
    await clock()
      .locator("*")
      .evaluateAll((elements) =>
        elements.forEach((element) =>
          element.getAnimations().forEach((animation) => animation.finish()),
        ),
      );
    assert.equal(await loader.count(), 1);
    await finish();
    await loader.waitFor({ state: "detached" });
    releaseMusic();
    await page.unroute("**/api/music");
    assert.ok(
      await page
        .locator("iframe")
        .first()
        .evaluate(
          (frame) =>
            !!frame.contentDocument.documentElement.dataset.fotihaInitialized,
        ),
    );
    await page.unroute("**/templates/anor/source/index.html*");

    // A fast preview still runs an entire real 3.2s pass after assets are ready.
    await page.reload({ waitUntil: "domcontentloaded" });
    await pause();
    await page
      .locator('[data-preview-loader][data-ready="true"]')
      .waitFor({ timeout: 20000 });
    const timing = await clock().evaluate((element) =>
      element.getAnimations()[0].effect.getTiming(),
    );
    assert.equal(timing.duration, 3200);
    assert.equal(await loader.getAttribute("data-cycle"), "1");
    await clock().evaluate((element) => {
      const animation = element.getAnimations()[0];
      animation.currentTime = 2900;
      animation.play();
    });
    await loader.waitFor({ state: "detached" });

    // Another template starts with its own complete animation and readiness.
    await page.goto("http://127.0.0.1:3001/preview?template=atlas&qaSilent=1", {
      waitUntil: "domcontentloaded",
    });
    await pause();
    assert.equal(await loader.getAttribute("data-cycle"), "1");
    await page
      .locator('[data-preview-loader][data-ready="true"]')
      .waitFor({ timeout: 20000 });
    await finish();
    await loader.waitFor({ state: "detached" });

    // Reduced motion remains static while its nonvisual boundary clock works.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("http://127.0.0.1:3001/preview?template=anor&qaSilent=1", {
      waitUntil: "domcontentloaded",
    });
    await pause();
    assert.equal(
      await signature
        .locator("p")
        .first()
        .evaluate((element) => getComputedStyle(element).animationName),
      "none",
    );
    assert.equal(
      await signature
        .locator("p")
        .first()
        .evaluate((element) => getComputedStyle(element).opacity),
      "1",
    );
    await page
      .locator('[data-preview-loader][data-ready="true"]')
      .waitFor({ timeout: 20000 });
    await finish();
    await loader.waitFor({ state: "detached" });

    // Missing brand artwork falls back to the wordmark without blocking reveal.
    await page.route("**/images/brand/fotiha-mark.png", (route) =>
      route.abort(),
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    await pause();
    await page
      .locator('[data-preview-loader][data-ready="true"]')
      .waitFor({ timeout: 20000 });
    await finish();
    await loader.waitFor({ state: "detached" });
    await page.unroute("**/images/brand/fotiha-mark.png");

    // Capture workers, catalog cards and static-image previews get no intro.
    for (const query of [
      "template=anor&card=1",
      "template=anor&poster=1",
      "template=oq-atirgul",
    ]) {
      await page.goto(`http://127.0.0.1:3001/preview?${query}`, {
        waitUntil: "domcontentloaded",
      });
      assert.equal(await loader.count(), 0, query);
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS: integrated branding, full cycles, delayed and fast readiness, template changes, reduced motion, missing artwork, and excluded preview modes.",
    );
  } finally {
    releaseSource();
    releaseMusic();
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
