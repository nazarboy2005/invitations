// Read the configured catalog; exercise only local, unsaved invitations.
// Run against pnpm dev: node --import tsx tests/published-studio-previews.browser.mts
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "../apps/web/node_modules/playwright/index.mjs";
import { createInvitation } from "../packages/contracts/src/index";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";

const origin = process.env.APP_URL ?? "http://127.0.0.1:3001";
assert.ok(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
const catalog = await (await fetch(`${origin}/api/catalog`)).json();
assert.equal(
  catalog.configured,
  true,
  "audit the configured publication state",
);
const selected = process.env.PREVIEW_TEMPLATES?.split(",");
const compareFull = process.argv.includes("--compare-full");
const templates = catalog.templates.filter(
  (t: any) => t.format !== "image" && (!selected || selected.includes(t.id)),
);
const output =
  process.env.PREVIEW_OUTPUT ?? "outputs/published-studio-previews";
await mkdir(output, { recursive: true });
await writeFile(`${output}/catalog.json`, JSON.stringify(catalog, null, 2));
const browser = await chromium.launch({
  headless: true,
  executablePath:
    process.env.CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
});
const results: any[] = [];
const failures: any[] = [];
console.log(
  `Auditing ${templates.length} published online templates, normal motion`,
);
try {
  for (const template of templates) {
    for (const width of [390, 1366]) {
      const context = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 768 },
        isMobile: width === 390,
        hasTouch: width === 390,
        reducedMotion: compareFull ? "reduce" : "no-preference",
      });
      const page = await context.newPage();
      page.setDefaultTimeout(25000);
      const errors: string[] = [];
      const badAssets: string[] = [];
      let loads = 0;
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("response", (r) => {
        if (
          r.status() >= 400 &&
          new URL(r.url()).pathname.startsWith("/templates/")
        )
          badAssets.push(`${r.status()} ${new URL(r.url()).pathname}`);
      });
      page.on("framenavigated", (f) => {
        if (new URL(f.url()).pathname.startsWith("/templates/")) loads++;
      });
      const invitation = normalizeInvitation(createInvitation(template.id));
      invitation.content["uz-Latn"]!.people[0] = "Azizbek";
      if (invitation.content["uz-Latn"]!.people.length > 1)
        invitation.content["uz-Latn"]!.people[1] = "Madina";
      invitation.startsAt = "2027-06-14T18:30";
      invitation.venue.name = "QA Palace";
      invitation.venue.address = "Toshkent";
      await context.addInitScript((invitation) => {
        if (window === window.top)
          localStorage.setItem(
            `taklifnoma:draft:v1:${invitation.id}`,
            JSON.stringify({ invitation, dirty: true, ownerId: null }),
          );
        document.addEventListener(
          "DOMContentLoaded",
          () => {
            (window as any).__qaInitialViewport = {
              width: innerWidth,
              height: innerHeight,
              bodyWidth: document.body?.getBoundingClientRect().width,
            };
          },
          { once: true },
        );
      }, invitation);
      await page.route(/\/templates\/.*\.html(?:\?|$)/, async (route) => {
        const response = await route.fetch();
        const html = (await response.text()).replace(
          /<head([^>]*)>/i,
          "$&<script>window.__qaInitialViewport={width:innerWidth,height:innerHeight};</script>",
        );
        await route.fulfill({ response, body: html });
      });
      await context.route("**/api/**", (route) => {
        const path = new URL(route.request().url()).pathname;
        if (path === "/api/auth/session")
          return route.fulfill({ json: { user: null, configured: true } });
        if (path === "/api/catalog") return route.fulfill({ json: catalog });
        if (path === "/api/payments/recovery")
          return route.fulfill({ json: { notices: [] } });
        assert.equal(
          route.request().method(),
          "GET",
          `Unexpected mutation ${path}`,
        );
        return route.fulfill({
          json: { tracks: [], assets: [], invitations: [], requests: [] },
        });
      });
      const result: any = { template: template.id, width };
      try {
        await page.goto(`${origin}/studio?draft=${invitation.id}`, {
          waitUntil: "domcontentloaded",
        });
        await page
          .locator("[data-studio-loader]")
          .waitFor({ state: "detached" });
        if (width === 390) {
          assert.equal(
            await page
              .locator('[aria-label="Taklifnoma ko‘rinishi"] iframe')
              .count(),
            0,
            "no source initializes in a hidden zero-sized viewport",
          );
          await page
            .getByRole("button", { name: "Ko‘rinishi", exact: true })
            .click();
        }
        const preview = page.getByRole("complementary", {
          name: "Taklifnoma ko‘rinishi",
          exact: true,
        });
        await preview.waitFor();
        const frame = preview.locator("iframe");
        await page.waitForFunction(
          () =>
            document.querySelector<HTMLIFrameElement>(
              '[aria-label="Taklifnoma ko‘rinishi"] iframe',
            )?.contentDocument?.documentElement.dataset.fotihaInitialized ===
            "true",
        );
        await preview.locator('[data-preview-ready="true"]').waitFor();
        await page.waitForTimeout(template.id === "anor" ? 12500 : 4500);
        result.initial = await frame.evaluate((f) => ({
          ...(f.contentWindow as any).__qaInitialViewport,
          actualWidth: f.clientWidth,
          actualHeight: f.clientHeight,
          text: f.contentDocument!.body.innerText.slice(0, 140),
          opened: f.contentDocument!.documentElement.dataset.studioOpened,
        }));
        assert.ok(
          result.initial.width > 200 && result.initial.height > 100,
          `valid startup geometry ${JSON.stringify(result.initial)}`,
        );
        if (!result.initial.opened) {
          // Templates with a native seal/cover keep that original interaction.
          // Tap it as a guest would rather than mutating the source DOM.
          const nativeOpener = frame
            .contentFrame()
            .locator(
              ".section-intro__seal-button, .section-intro__button, .section-xatna-intro__button, .section-intro__seal, #gate-knock",
            );
          if (await nativeOpener.count()) {
            // Xatna's native button pulses continuously. Use a real pointer at
            // its current position instead of waiting for that animation to stop.
            const button = (await nativeOpener.first().boundingBox())!;
            assert.ok(
              button?.width && button.height,
              "native opener is visible",
            );
            const x = button.x + button.width / 2,
              y = button.y + button.height / 2;
            if (width === 390) await page.touchscreen.tap(x, y);
            else await page.mouse.click(x, y);
          } else await frame.click();
        }
        await page.waitForFunction(() => {
          const d = document.querySelector<HTMLIFrameElement>(
            '[aria-label="Taklifnoma ko‘rinishi"] iframe',
          )?.contentDocument;
          return (
            d &&
            !d.querySelector("main[inert]") &&
            !/\b(is-locked|velvet-opening)\b/.test(d.documentElement.className)
          );
        });
        assert.ok(
          await frame.evaluate((f) =>
            f
              .contentDocument!.body.textContent!.toLowerCase()
              .includes("azizbek"),
          ),
          "authored names rendered",
        );
        const box = (await frame.boundingBox())!;
        const panel = (await preview.boundingBox())!;
        assert.ok(
          box.height <= panel.height + 1 && box.width <= panel.width + 1,
          `frame clipped: ${JSON.stringify({ box, panel })}`,
        );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        result.opening = await frame.evaluate((f) => {
          const d = f.contentDocument!,
            w = f.contentWindow!;
          const center = d.elementFromPoint(
            w.innerWidth / 2,
            w.innerHeight / 2,
          );
          return {
            rootClass: d.documentElement.className,
            bodyClass: d.body.className,
            center: center?.outerHTML.slice(0, 450),
            broken: Array.from(d.images)
              .filter(
                (i) => i.complete && !i.naturalWidth && !!i.getAttribute("src"),
              )
              .map((i) => i.getAttribute("src")),
          };
        });
        await preview.screenshot({
          path: `${output}/${template.id}-${width}.png`,
        });
        if (compareFull && width === 390) {
          const full = await context.newPage();
          try {
            await full.setViewportSize({
              width: Math.round(box.width),
              height: Math.round(box.height),
            });
            await full.goto(
              `${origin}/preview?template=${template.id}&draft=${invitation.id}&qaSilent=1`,
              { waitUntil: "domcontentloaded" },
            );
            await full.waitForFunction(
              () =>
                document.querySelector("main iframe")?.contentDocument
                  ?.documentElement.dataset.fotihaInitialized === "true",
            );
            await full.getByRole("status").waitFor({ state: "detached" });
            const baseline = full.locator("main iframe");
            await baseline.evaluate((f) => {
              f.contentDocument!.querySelector<HTMLElement>(
                "#open-invitation, #env-stage",
              )?.click();
            });
            await full.waitForTimeout(500);
            const inside = await frame.evaluate((f) => ({
              width: f.contentWindow!.innerWidth,
              height: f.contentWindow!.innerHeight,
              source: new URL(f.contentDocument!.URL).pathname,
              css: Array.from(
                f.contentDocument!.querySelectorAll<HTMLLinkElement>(
                  'link[rel="stylesheet"]',
                ),
              ).map((e) => new URL(e.href).pathname),
              scripts: Array.from(
                f.contentDocument!.querySelectorAll<HTMLScriptElement>(
                  "script[src]",
                ),
              ).map((e) => new URL(e.src).pathname),
            }));
            const outside = await baseline.evaluate((f) => ({
              width: f.contentWindow!.innerWidth,
              height: f.contentWindow!.innerHeight,
              source: new URL(f.contentDocument!.URL).pathname,
              css: Array.from(
                f.contentDocument!.querySelectorAll<HTMLLinkElement>(
                  'link[rel="stylesheet"]',
                ),
              ).map((e) => new URL(e.href).pathname),
              scripts: Array.from(
                f.contentDocument!.querySelectorAll<HTMLScriptElement>(
                  "script[src]",
                ),
              ).map((e) => new URL(e.src).pathname),
            }));
            assert.deepEqual(
              inside,
              outside,
              "embedded and full previews use the identical source package and logical viewport",
            );
            assert.ok(
              await baseline.evaluate((f) =>
                f
                  .contentDocument!.body.textContent!.toLowerCase()
                  .includes("azizbek"),
              ),
            );
            await baseline.screenshot({
              path: `${output}/${template.id}-standalone.png`,
            });
            result.fullPreviewParity = inside;
            console.log(
              `PASS ${template.id}: embedded/full source, viewport, and authored content match`,
            );
          } finally {
            await full.close();
          }
        }
        const previousLoads = loads;
        if (width === 390) {
          await frame.evaluate((f) => {
            (f.contentWindow as any).__qaDocumentToken = "retained";
          });
          for (let i = 0; i < 3; i++) {
            await page
              .getByRole("button", { name: "Tahrirlash", exact: true })
              .click();
            assert.ok(
              await page
                .locator('[aria-label="Taklifnoma ko‘rinishi"] iframe')
                .evaluate((f) => f.clientWidth > 200 && f.clientHeight > 100),
              "hidden preview retains layout",
            );
            await page
              .getByRole("button", { name: "Ko‘rinishi", exact: true })
              .click();
          }
          assert.equal(
            await frame.evaluate(
              (f) => (f.contentWindow as any).__qaDocumentToken,
            ),
            "retained",
          );
          assert.equal(
            loads,
            previousLoads,
            "tab switches preserve the real renderer",
          );
          await page
            .getByRole("button", { name: "Tahrirlash", exact: true })
            .click();
        }
        await page
          .locator('[aria-labelledby="studio-people-title"] input')
          .first()
          .fill("Updated QA name");
        if (width === 390)
          await page
            .getByRole("button", { name: "Ko‘rinishi", exact: true })
            .click();
        await page.waitForFunction(() =>
          document
            .querySelector<HTMLIFrameElement>(
              '[aria-label="Taklifnoma ko‘rinishi"] iframe',
            )
            ?.contentDocument?.body.textContent?.toLowerCase()
            .includes("updated qa name"),
        );
        await page.waitForTimeout(500);
        assert.ok(
          loads <= previousLoads + 1,
          `bounded live update, ${loads - previousLoads} reloads`,
        );
        result.editReloads = loads - previousLoads;
        if (width === 390) {
          await page.setViewportSize({ width: 844, height: 390 });
          await page.waitForTimeout(300);
          const landscape = (await frame.boundingBox())!;
          const bounds = (await preview.boundingBox())!;
          assert.ok(
            landscape.height <= bounds.height + 1 &&
              landscape.y + landscape.height <= 391,
            `landscape clipping ${JSON.stringify({ landscape, bounds })}`,
          );
          await page.setViewportSize({ width: 390, height: 844 });
          await preview.waitFor();
        }
        assert.deepEqual(errors, [], "no uncaught renderer errors");
        assert.deepEqual(badAssets, [], "no broken template resources");
        result.status = "pass";
        console.log(
          `PASS ${template.id} ${width}: opening, layout, retained tabs, edits, rotation`,
        );
      } catch (e: any) {
        result.status = "fail";
        result.error = e.message;
        failures.push(result);
        console.log(`FAIL ${template.id} ${width}: ${e.message.slice(0, 300)}`);
        await page
          .screenshot({ path: `${output}/${template.id}-${width}-failure.png` })
          .catch(() => {});
      } finally {
        result.errors = errors;
        result.badAssets = badAssets;
        results.push(result);
        await writeFile(
          `${output}/results.json`,
          JSON.stringify({ results, failures }, null, 2),
        );
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
assert.deepEqual(failures, []);
console.log(`PASS all ${results.length} published-template/viewport cases`);
