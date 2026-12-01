import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import {
  isTemplateDocument,
  publicAssetPrefix,
} from "../apps/web/src/lib/public-asset";

const require = createRequire(import.meta.url);
const { buildSync } = createRequire(require.resolve("tsx/package.json"))(
  "esbuild",
);
const { chromium } = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
)("playwright");
const bundle = buildSync({
  entryPoints: ["apps/web/src/modules/catalog/invitation-signature.ts"],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "FotihaSignature",
  platform: "browser",
  define: { "process.env.NODE_ENV": '"production"' },
}).outputFiles[0].text;
const origin = "https://signature.test";
const href = "/go/QA1234?sig=example";
const ending =
  '<style>footer p:first-child{margin-top:12px}footer small:last-child{display:block;margin-top:20px}</style><footer style="padding:40px 20px 50px;background:#273527;color:#f9f3df"><p>Invitation ending</p><small>Event date</small></footer>';
const content = `<style>body{margin:0}main{max-width:480px;margin:auto}section{height:1600px}</style><main><section>Invitation</section><section hidden id="contacts">Optional contacts</section>${ending}</main>`;

test("template recognition accepts production documents for signature injection and click tracking", () => {
  assert.equal(
    isTemplateDocument(origin + "/templates/ganch/index.html", origin),
    true,
  );
  assert.equal(
    isTemplateDocument(
      origin + publicAssetPrefix + "/templates/ganch/index.html?lang=ru",
      origin,
    ),
    true,
  );
  assert.equal(
    isTemplateDocument(
      "https://elsewhere.test/templates/ganch/index.html",
      origin,
    ),
    false,
  );
  assert.equal(
    isTemplateDocument(origin + "/templates-other/index.html", origin),
    false,
  );
  assert.equal(isTemplateDocument(origin + "/i/QA1234", origin), false);
});

test(
  "invitation credit stays inside the existing design throughout frame lifecycles",
  { timeout: 30000 },
  async (t) => {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    let frameContent = content;
    let framePath = "/templates/ganch/index.html";
    await context.route(origin + "/**", async (route: any) => {
      const url = new URL(route.request().url());
      if (url.pathname.includes("/templates/")) {
        await route.fulfill({
          contentType: "text/html",
          body: `<html lang="uz-Latn"><head></head><body>${frameContent}</body></html>`,
        });
      } else {
        await route.fulfill({
          contentType: "text/html",
          body: `<style>body{margin:0}iframe{display:block;width:100%;height:100dvh;border:0}</style><iframe src="${framePath}"></iframe>`,
        });
      }
    });
    const page = await context.newPage();
    async function install() {
      await page.addScriptTag({ content: bundle });
      await page.evaluate((url: string) => {
        (window as any).stopSignature = (
          window as any
        ).FotihaSignature.manageInvitationSignatures(url, "uz-Latn");
      }, href);
    }
    async function open() {
      await page.goto(origin + "/i/QA1234");
      const frame = page.frames()[1];
      await frame.waitForLoadState();
      return frame;
    }
    try {
      for (const versioned of [false, true]) {
        await t.test(
          `${versioned ? "production" : "development"} URL: no added row, hidden-contact dependency, or viewport attachment`,
          async () => {
            framePath =
              (versioned ? publicAssetPrefix : "") +
              "/templates/ganch/index.html";
            const frame = await open();
            const before = await frame.evaluate(() => ({
              height: document.scrollingElement!.scrollHeight,
              footer: document
                .querySelector("footer")!
                .getBoundingClientRect()
                .toJSON(),
            }));
            await install();
            await frame.locator("[data-fotiha-brand-signature]").waitFor();
            const result = await frame.evaluate(() => {
              const credit = document.querySelector<HTMLElement>(
                "[data-fotiha-brand-signature]",
              )!;
              const link = credit.querySelector("a")!;
              const style = getComputedStyle(link);
              return {
                height: document.scrollingElement!.scrollHeight,
                footer: document
                  .querySelector("footer")!
                  .getBoundingClientRect()
                  .toJSON(),
                parent: credit.parentElement!.tagName,
                gap:
                  credit.parentElement!.getBoundingClientRect().bottom -
                  credit.getBoundingClientRect().bottom,
                creditTop: credit.getBoundingClientRect().top,
                position: getComputedStyle(credit).position,
                background: style.backgroundColor,
                shadow: style.boxShadow,
                border: style.borderWidth,
                href: link.getAttribute("href"),
                target: link.target,
              };
            });
            assert.equal(result.parent, "FOOTER");
            assert.equal(result.height, before.height);
            assert.deepEqual(result.footer, before.footer);
            assert.equal(result.position, "absolute");
            assert.equal(result.background, "rgba(0, 0, 0, 0)");
            assert.equal(result.shadow, "none");
            assert.equal(result.border, "0px");
            assert.equal(result.href, href);
            assert.equal(result.target, "_top");
            assert.ok(result.creditTop > 844);
            assert.equal(result.gap, 8);
            assert.equal(
              await page.locator("[data-fotiha-brand-signature]").count(),
              0,
            );
            assert.equal(
              await page.evaluate(
                () => document.scrollingElement!.scrollHeight,
              ),
              844,
            );
            await frame.evaluate(() =>
              window.scrollTo(0, document.scrollingElement!.scrollHeight),
            );
            const bottom = await frame
              .locator("[data-fotiha-brand-signature]")
              .boundingBox();
            await frame.evaluate(() => window.scrollBy(0, -100));
            const moved = await frame
              .locator("[data-fotiha-brand-signature]")
              .boundingBox();
            assert.equal(Math.round(moved!.y - bottom!.y), 100);
          },
        );
      }
      await t.test(
        "body replacement, language switching and cleanup preserve one credit",
        async () => {
          const frame = await open();
          await install();
          await frame.locator("[data-fotiha-brand-signature]").waitFor();
          await frame.evaluate((html: string) => {
            document.body.innerHTML = html;
          }, content);
          await frame.waitForFunction(
            () =>
              document.querySelectorAll("[data-fotiha-brand-signature]")
                .length === 1,
          );
          for (const [locale, expected] of [
            ["uz-Latn", "Fotiha.uz bilan yaratildi"],
            ["uz-Cyrl", "Fotiha.uz билан яратилди"],
            ["en", "Created with Fotiha.uz"],
            ["ru", "Создано с Fotiha.uz"],
          ]) {
            await frame.evaluate((lang: string) => {
              document.documentElement.lang = lang;
            }, locale);
            await frame.waitForFunction(
              (text: string) =>
                document.querySelector("[data-fotiha-brand-signature]")
                  ?.textContent ===
                "♡" + text,
              expected,
            );
          }
          await page.evaluate(() => (window as any).stopSignature());
          assert.equal(
            await frame
              .locator(
                "[data-fotiha-brand-signature], [data-fotiha-brand-signature-style], [data-fotiha-signature-anchor]",
              )
              .count(),
            0,
          );
          await install();
          await frame.locator("[data-fotiha-brand-signature]").waitFor();
          assert.equal(
            await frame.locator("[data-fotiha-brand-signature]").count(),
            1,
          );
        },
      );
      await t.test(
        "late frames, reloads and removed frames never create an app-shell credit",
        async () => {
          await open();
          await page
            .locator("iframe")
            .evaluate((el: HTMLElement) => el.remove());
          await install();
          assert.equal(
            await page.locator("[data-fotiha-brand-signature]").count(),
            0,
          );
          await page.evaluate((src: string) => {
            const f = document.createElement("iframe");
            f.src = src;
            document.body.append(f);
          }, framePath);
          await page.waitForFunction(
            () =>
              document
                .querySelector("iframe")
                ?.contentDocument?.querySelectorAll(
                  "[data-fotiha-brand-signature]",
                ).length === 1,
          );
          await page.locator("iframe").evaluate((el: HTMLIFrameElement) => {
            el.src += "?reload=1";
          });
          await page.waitForFunction(
            () =>
              document
                .querySelector("iframe")
                ?.contentDocument?.URL.includes("reload=1") &&
              document
                .querySelector("iframe")
                ?.contentDocument?.querySelectorAll(
                  "[data-fotiha-brand-signature]",
                ).length === 1,
          );
          await page
            .locator("iframe")
            .evaluate((el: HTMLElement) => el.remove());
          assert.equal(
            await page.locator("[data-fotiha-brand-signature]").count(),
            0,
          );
        },
      );
      await t.test(
        "internal scrollers retain their dimensions and carry the credit with the final panel",
        async () => {
          frameContent = `<style>body{margin:0;overflow:hidden}#scroll{height:100dvh;overflow:auto}</style><div id="scroll">${content}</div>`;
          const frame = await open();
          const before = await frame
            .locator("#scroll")
            .evaluate((el: HTMLElement) => el.scrollHeight);
          await install();
          await frame.locator("[data-fotiha-brand-signature]").waitFor();
          assert.equal(
            await frame
              .locator("#scroll")
              .evaluate((el: HTMLElement) => el.scrollHeight),
            before,
          );
          await frame.locator("#scroll").evaluate((el: HTMLElement) => {
            el.scrollTop = el.scrollHeight;
          });
          const atEnd = await frame
            .locator("[data-fotiha-brand-signature]")
            .boundingBox();
          assert.ok(atEnd!.y > 0 && atEnd!.y < 844);
          await frame.locator("#scroll").evaluate((el: HTMLElement) => {
            el.scrollTop -= 100;
          });
          const moved = await frame
            .locator("[data-fotiha-brand-signature]")
            .boundingBox();
          assert.equal(Math.round(moved!.y - atEnd!.y), 100);
        },
      );
      await t.test(
        "a one-line closing retains its only-child styling",
        async () => {
          framePath = publicAssetPrefix + "/templates/one-line/index.html";
          frameContent =
            '<style>body{margin:0}footer{padding:40px 20px}footer p:only-child{margin:20px 0;font-size:30px}</style><main><section style="height:900px"></section><footer><p>See you there</p></footer></main>';
          const frame = await open();
          const before = await frame.locator("footer").boundingBox();
          await install();
          await frame.locator("[data-fotiha-brand-signature]").waitFor();
          assert.deepEqual(await frame.locator("footer").boundingBox(), before);
          const gap = await frame.evaluate(() => {
            const credit = document.querySelector(
              "[data-fotiha-brand-signature]",
            )!;
            return (
              document.querySelector("footer")!.getBoundingClientRect().bottom -
              credit.getBoundingClientRect().bottom
            );
          });
          assert.equal(gap, 8);
        },
      );
      await t.test(
        "selected locale overrides stale source HTML and follows language messages",
        async () => {
          framePath = publicAssetPrefix + "/templates/ganch/index.html";
          frameContent = content;
          const frame = await open();
          await frame.evaluate(() => {
            document.documentElement.lang = "ru";
          });
          await install();
          await frame.waitForFunction(
            () =>
              document.querySelector("[data-fotiha-brand-signature]")
                ?.textContent === "♡Fotiha.uz bilan yaratildi",
          );
          await frame.evaluate(() =>
            parent.postMessage(
              { type: "ganch:language", locale: "en" },
              location.origin,
            ),
          );
          await frame.waitForFunction(
            () =>
              document.querySelector("[data-fotiha-brand-signature]")
                ?.textContent === "♡Created with Fotiha.uz",
          );
          await frame.evaluate(() =>
            parent.postMessage(
              { type: "ganch:language", locale: "uz-Cyrl" },
              location.origin,
            ),
          );
          await frame.waitForFunction(
            () =>
              document.querySelector("[data-fotiha-brand-signature]")
                ?.textContent === "♡Fotiha.uz билан яратилди",
          );
        },
      );
    } finally {
      await context.close();
      await browser.close();
    }
  },
);
