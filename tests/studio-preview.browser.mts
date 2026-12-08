// Local-only preview regression checks. API requests never reach the database.
// Run: node --import tsx tests/studio-preview.browser.mts
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { chromium } from "../apps/web/node_modules/playwright/index.mjs";
import { createInvitation, TEMPLATES } from "../packages/contracts/src/index";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";

const origin = process.env.APP_URL ?? "http://127.0.0.1:3001";
assert.ok(["127.0.0.1", "localhost"].includes(new URL(origin).hostname));
const output = "outputs/studio-preview";
await mkdir(output, { recursive: true });
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const errors: string[] = [];
const results: unknown[] = [];
const poster = await readFile("apps/web/public/templates/gulbarg/preview.webp");

async function open(
  template: string,
  width: number,
  height = 844,
  holdLater = false,
  options: {
    normalMotion?: boolean;
    realPaper?: boolean;
    cpuRate?: number;
    holdOpening?: boolean;
  } = {},
) {
  const draft = normalizeInvitation(createInvitation(template));
  draft.content["uz-Latn"]!.people = ["Azizbek", "Madina"];
  draft.startsAt = "2027-06-14T18:30";
  draft.venue.name = "QA Palace";
  draft.venue.address = "Toshkent";
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: width < 741,
    hasTouch: width < 741,
    reducedMotion: options.normalMotion ? "no-preference" : "reduce",
  });
  const page = await context.newPage();
  if (options.cpuRate)
    await (
      await context.newCDPSession(page)
    ).send("Emulation.setCPUThrottlingRate", { rate: options.cpuRate });
  const imageInputs: any[] = [];
  page.setDefaultTimeout(20000);
  page.on("pageerror", (e) =>
    errors.push(`${template}/${width}: ${e.message}`),
  );
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/auth/session")
      return route.fulfill({ json: { user: null, configured: true } });
    if (path === "/api/catalog")
      return route.fulfill({
        json: { templates: TEMPLATES.filter((t) => t.published) },
      });
    if (path === "/api/static-images/preview") {
      imageInputs.push(route.request().postDataJSON());
      return options.realPaper
        ? route.continue()
        : route.fulfill({ contentType: "image/webp", body: poster });
    }
    if (path === "/api/payments/recovery")
      return route.fulfill({ json: { notices: [] } });
    assert.equal(
      route.request().method(),
      "GET",
      `Unexpected mutation: ${path}`,
    );
    return route.fulfill({
      json: { invitations: [], tracks: [], requests: [] },
    });
  });
  await context.addInitScript((draft) => {
    localStorage.setItem(
      `taklifnoma:draft:v1:${draft.id}`,
      JSON.stringify({ invitation: draft, dirty: true, ownerId: null }),
    );
    (window as any).__qaLongTasks = [];
    new PerformanceObserver((list) =>
      (window as any).__qaLongTasks.push(
        ...list.getEntries().map((e) => e.duration),
      ),
    ).observe({ type: "longtask", buffered: true });
  }, draft);
  let release = () => {};
  let releaseOpening = () => {};
  if (options.holdOpening) {
    const gate = new Promise<void>((resolve) => {
      releaseOpening = resolve;
    });
    await page.route(
      "**/templates/anor/source/art/stage.webp*",
      async (route) => {
        await gate;
        await route.continue().catch(() => {});
      },
    );
  }
  if (holdLater) {
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/templates/anor/source/index.html*", async (route) => {
      const response = await route.fetch();
      const html = (await response.text()).replace(
        "</body>",
        '<img src="/__qa__/studio-later.png" style="position:absolute;top:10000px;width:1px;height:1px" alt=""></body>',
      );
      await route.fulfill({ response, body: html });
    });
    await page.route("**/__qa__/studio-later.png", async (route) => {
      await gate;
      await route.fulfill({ status: 204 });
    });
  }
  await page.goto(`${origin}/studio?draft=${draft.id}`, {
    waitUntil: "domcontentloaded",
  });
  await page.locator("[data-studio-loader]").waitFor({ state: "detached" });
  const preview = page.getByRole("complementary", {
    name: "Taklifnoma ko‘rinishi",
    exact: true,
  });
  if (width < 741)
    await page.getByRole("button", { name: "Ko‘rinishi", exact: true }).click();
  await preview.waitFor();
  return {
    context,
    page,
    preview,
    draft,
    release,
    releaseOpening,
    imageInputs,
  };
}

try {
  const openingOnly = process.argv.includes("--opening-only");
  const loadingOnly = process.argv.includes("--loading-only");
  const templates =
    openingOnly || loadingOnly
      ? []
      : (process.env.STUDIO_PREVIEW_TEMPLATES?.split(",").filter(Boolean) ?? [
          "anor",
          "gulchambar",
          "safir",
          "kongillar-oroli",
          "yulduzli-tun",
          "baxt-darvozasi",
          "gulbarg",
        ]);
  for (const template of templates)
    for (const width of [390, 1366]) {
      const t = await open(template, width, width === 390 ? 844 : 768);
      try {
        const { page, preview } = t;
        if (template === "gulbarg") await preview.locator("img").waitFor();
        else
          await page.waitForFunction(
            () =>
              !!document.querySelector(
                '[aria-label="Taklifnoma ko‘rinishi"] iframe',
              )?.contentDocument?.documentElement.dataset.fotihaInitialized,
          );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        const box = (await preview.boundingBox())!;
        assert.ok(
          box.width > 200 &&
            box.height > 200 &&
            box.y >= 0 &&
            box.y + box.height <= (width === 390 ? 844 : 768) + 1,
          JSON.stringify(box),
        );
        // Toggle without reloading the source or losing authored content.
        let navigations = 0;
        page.on("framenavigated", (frame) => {
          if (/\/templates\//.test(frame.url())) navigations++;
        });
        if (width === 390)
          for (let i = 0; i < 4; i++) {
            await page
              .getByRole("button", { name: "Tahrirlash", exact: true })
              .click();
            await page
              .getByRole("button", { name: "Ko‘rinishi", exact: true })
              .click();
          }
        assert.equal(
          navigations,
          0,
          "tab toggles must not reload the invitation",
        );
        if (template !== "gulbarg")
          assert.ok(
            await preview
              .locator("iframe")
              .evaluate((frame) =>
                frame
                  .contentDocument!.body.textContent!.toLowerCase()
                  .includes("azizbek"),
              ),
            "authored names reach the renderer",
          );
        if (template === "anor")
          await preview
            .locator("iframe")
            .contentFrame()
            .locator('#intro[aria-hidden="true"]')
            .waitFor({ state: "attached" });
        const metrics = await page.evaluate(() => {
          const frame = document.querySelector<HTMLIFrameElement>(
            '[aria-label="Taklifnoma ko‘rinishi"] iframe',
          );
          return {
            longTasks: (window as any).__qaLongTasks,
            frame: frame
              ? {
                  width: frame.clientWidth,
                  height: frame.clientHeight,
                  text: frame.contentDocument?.body.innerText.slice(0, 180),
                  opened:
                    frame.contentDocument?.documentElement.dataset.studioOpened,
                }
              : null,
          };
        });
        results.push({ template, width, box, ...metrics });
        await page.screenshot({ path: `${output}/${template}-${width}.png` });
        if (width === 390)
          await page
            .getByRole("button", { name: "Tahrirlash", exact: true })
            .click();
        await page
          .locator('[aria-labelledby="studio-people-title"] input')
          .first()
          .fill("Updated QA name");
        if (width === 390)
          await page
            .getByRole("button", { name: "Ko‘rinishi", exact: true })
            .click();
        if (template === "gulbarg") {
          await page.waitForResponse(
            (response) =>
              response.url().endsWith("/api/static-images/preview") &&
              response.request().postDataJSON().invitation.content["uz-Latn"]
                .people[0] === "Updated QA name",
          );
        } else
          await page.waitForFunction(() =>
            document
              .querySelector<HTMLIFrameElement>(
                '[aria-label="Taklifnoma ko‘rinishi"] iframe',
              )
              ?.contentDocument?.body?.textContent?.toLowerCase()
              .includes("updated qa name"),
          );
        // The island engine captures its event data at startup and intentionally
        // reloads once to apply edits. Other families update their live document.
        assert.equal(
          navigations,
          template === "kongillar-oroli" ? 1 : 0,
          "one bounded update, without a reload loop",
        );
        if (width === 390) {
          await page.setViewportSize({ width: 844, height: 390 });
          const landscape = (await preview.boundingBox())!;
          assert.ok(
            landscape.height > 100 && landscape.y + landscape.height <= 391,
            `landscape preview: ${JSON.stringify(landscape)}`,
          );
          await page.setViewportSize({ width: 390, height: 844 });
          await preview.waitFor();
        }
        console.log(
          `PASS ${template} ${width}: viewport fit, stable toggles, live edits, rotation`,
        );
      } finally {
        await t.context.close();
      }
    }
  if (!openingOnly) {
    const critical = await open("anor", 390, 844, false, { holdOpening: true });
    try {
      await critical.page.waitForFunction(
        () =>
          document.querySelector("iframe")?.contentDocument?.documentElement
            .dataset.fotihaInitialized === "true",
      );
      await critical.preview.getByRole("status").waitFor();
      assert.equal(
        await critical.preview
          .locator("iframe")
          .evaluate(
            (frame) =>
              frame.contentDocument!.documentElement.dataset.studioOpened,
          ),
        undefined,
        "do not start the opening before its artwork is available",
      );
      critical.releaseOpening();
      await critical.preview.locator('[data-preview-ready="true"]').waitFor();
      assert.ok(
        await critical.preview
          .locator("iframe")
          .contentFrame()
          .locator(".intro__stage")
          .evaluate(
            (image) =>
              (image as HTMLImageElement).complete &&
              (image as HTMLImageElement).naturalWidth > 0,
          ),
      );
      console.log(
        "PASS inside preview waits for opening artwork before revealing and opening",
      );
    } finally {
      critical.releaseOpening();
      await critical.context.close();
    }
    const slow = await open("anor", 390, 844, true);
    try {
      await slow.page.waitForFunction(
        () =>
          !!document.querySelector("iframe")?.contentDocument?.documentElement
            .dataset.studioOpened,
        undefined,
        { timeout: 5000 },
      );
      console.log(
        "PASS preview opens while offscreen artwork still blocks window.load",
      );
      const frame = slow.preview.locator("iframe").contentFrame();
      await frame
        .locator('#intro[aria-hidden="true"]')
        .waitFor({ state: "attached" });
      await frame.locator("body").dispatchEvent("wheel", { deltaY: 500 });
      await frame.locator("body").evaluate(() => window.scrollTo(0, 500));
      const before = await frame.locator("body").evaluate(() => scrollY);
      assert.ok(before > 100, "invitation scrolls independently");
      await slow.page.waitForTimeout(1800);
      assert.equal(
        await frame.locator("body").evaluate(() => scrollY),
        before,
        "delayed section follow-up must not undo visitor scrolling",
      );
      slow.release();
      await frame.locator("body").evaluate(
        () =>
          new Promise<void>((resolve) =>
            document.readyState === "complete"
              ? resolve()
              : window.addEventListener("load", () => resolve(), {
                  once: true,
                }),
          ),
      );
      await slow.page.waitForTimeout(1800);
      assert.equal(
        await frame.locator("body").evaluate(() => scrollY),
        before,
        "late load event must not reset a ready preview",
      );
      console.log(
        "PASS user scroll survives delayed section follow-up and late asset load",
      );
      for (const section of [
        "3. Tadbir tafsilotlari",
        "2. Asosiy ma’lumotlar",
      ]) {
        await slow.page
          .getByRole("button", { name: "Tahrirlash", exact: true })
          .click();
        await slow.page.locator("[data-mobile-steps] > summary").click();
        await slow.page
          .getByRole("button", { name: section, exact: true })
          .click();
        await slow.page
          .getByRole("button", { name: "Ko‘rinishi", exact: true })
          .click();
        await slow.page.waitForTimeout(500);
      }
      await slow.page.route("**/__qa__/section-lookahead.png", (route) =>
        route.fulfill({ status: 204 }),
      );
      await frame.locator("body").evaluate(() => {
        const image = document.createElement("img");
        image.id = "qa-section-lookahead";
        image.loading = "lazy";
        image.src = "/__qa__/section-lookahead.png";
        image.style.cssText = `position:absolute;top:${scrollY + innerHeight * 1.5}px;width:20px;height:20px`;
        document.body.append(image);
      });
      await slow.page.waitForFunction(
        () =>
          (
            document
              .querySelector("iframe")
              ?.contentDocument?.getElementById(
                "qa-section-lookahead",
              ) as HTMLImageElement | null
          )?.loading === "eager",
      );
      console.log("PASS section changes retain the document's image lookahead");
    } finally {
      slow.release();
      await slow.context.close();
    }
  }
  if (!process.env.STUDIO_PREVIEW_TEMPLATES && !loadingOnly) {
    for (const width of openingOnly ? [] : [320, 740, 741, 1024, 1440]) {
      const t = await open("anor", width, 740);
      try {
        assert.equal(
          await t.page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        const box = (await t.preview.boundingBox())!;
        assert.ok(box.height > 200 && box.y + box.height <= 741);
        console.log(`PASS responsive boundary ${width}px`);
      } finally {
        await t.context.close();
      }
    }
    const animatedWidth = Number(process.env.STUDIO_PREVIEW_WIDTH ?? 390);
    const cpuRate = Number(process.env.STUDIO_PREVIEW_CPU ?? 4);
    const screen = animatedWidth <= 740 ? "phone" : "laptop";
    const animated = await open(
      "anor",
      animatedWidth,
      animatedWidth <= 740 ? 844 : 768,
      false,
      {
        normalMotion: true,
        cpuRate,
      },
    );
    try {
      const opening = animated.preview.locator("iframe").contentFrame();
      await animated.preview.locator('[data-preview-ready="true"]').waitFor();
      // Capture outside the timing window; screenshots can stall headless paint.
      await animated.page.screenshot({
        path: `${output}/anor-${screen}-opening.png`,
      });
      const cdp = await animated.context.newCDPSession(animated.page);
      await cdp.send("Performance.enable");
      const before = await cdp.send("Performance.getMetrics");
      await animated.page.evaluate(`(() => {
        window.__qaOpeningFrames = { samples: [], running: true, previous: performance.now() };
        requestAnimationFrame(function tick(now) {
          const state = window.__qaOpeningFrames;
          if (!state.running) return;
          state.samples.push(now - state.previous);
          state.previous = now;
          requestAnimationFrame(tick);
        });
      })()`);
      const fruit = await opening.locator("#fruit").boundingBox();
      assert.ok(
        fruit && fruit.width > 100,
        `opening fruit must be laid out at phone width: ${JSON.stringify(fruit)}`,
      );
      assert.ok(
        await opening.locator(".intro__hint").evaluate((hint) => {
          const rect = hint.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth;
        }),
        "opening instruction stays centered inside the phone preview",
      );
      await animated.preview
        .locator("iframe")
        .contentFrame()
        .locator('#intro[aria-hidden="true"]')
        .waitFor({ state: "attached", timeout: 30000 });
      const samples: number[] = await animated.page.evaluate(`(() => {
        window.__qaOpeningFrames.running = false;
        return window.__qaOpeningFrames.samples;
      })()`);
      const after = await cdp.send("Performance.getMetrics");
      await animated.page.screenshot({
        path: `${output}/anor-${screen}-normal-motion.png`,
      });
      const metric = (m: typeof before, name: string) =>
        m.metrics.find((v) => v.name === name)!.value;
      const perf = {
        samples: samples.length,
        framesOver50ms: samples.filter((v) => v > 50).length,
        maxFrameMs: Math.max(...samples),
        mainThreadBusyMs:
          (metric(after, "TaskDuration") - metric(before, "TaskDuration")) *
          1000,
      };
      results.push({ normalMotion: true, width: animatedWidth, cpuRate, perf });
      console.log(
        `PASS normal animation completes at ${animatedWidth}px, CPU slowdown ${cpuRate}x`,
        JSON.stringify(perf),
      );
    } finally {
      await animated.context.close();
    }
    const paper = await open("gulbarg", 390, 844, false, { realPaper: true });
    try {
      await paper.preview.locator("img").waitFor({ timeout: 30000 });
      await paper.preview.locator("img").evaluate((image) => image.decode());
      assert.ok(
        await paper.preview
          .locator("img")
          .evaluate((image) => image.naturalWidth >= 500),
      );
      await paper.page.screenshot({
        path: `${output}/gulbarg-real-render.png`,
      });
      console.log("PASS actual paper preview API renders and decodes on phone");
    } finally {
      await paper.context.close();
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await writeFile(
    `${output}/results.json`,
    JSON.stringify({ results, errors }, null, 2),
  );
  await browser.close();
}
