// Actual app rendering with mocked private APIs. No live payment, bot or database.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { completeInvitation } from "./fixtures/publication.ts";

test(
  "site-wide completion recovery, once-only callback, admin and responsive popup",
  { timeout: 240000 },
  async (t) => {
    const require = createRequire(
      new URL("../apps/web/package.json", import.meta.url),
    );
    const { chromium } = require("playwright");
    const listener = createServer();
    await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
    const port = listener.address().port;
    await new Promise((resolve) => listener.close(resolve));
    const origin = `http://127.0.0.1:${port}`;
    const generated = ["next-env.d.ts", "tsconfig.json"].map(
      (name) => new URL(`../apps/web/${name}`, import.meta.url),
    );
    const originals = await Promise.all(
      generated.map((path) => readFile(path, "utf8")),
    );
    const app = spawn(
      process.execPath,
      [
        require.resolve("next/dist/bin/next"),
        "dev",
        "--hostname",
        "127.0.0.1",
        "--port",
        String(port),
      ],
      {
        cwd: new URL("../apps/web", import.meta.url),
        windowsHide: true,
        env: {
          ...process.env,
          DATABASE_URL: "",
          TELEGRAM_BOT_USERNAME: "fixture_bot",
          TELEGRAM_MAIN_MINI_APP_ENABLED: "false",
          NODZE_API_KEY: "",
          NODZE_WEBHOOK_SECRET: "",
          TAKLIFNOMA_BUILD_DIST_DIR: ".next-recovery-browser-test",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let output = "";
    app.stdout.on("data", (data) => {
      output += data;
    });
    app.stderr.on("data", (data) => {
      output += data;
    });
    const screenshots = new URL(
      "../outputs/payment-recovery/",
      import.meta.url,
    );
    await mkdir(screenshots, { recursive: true });
    let browser;
    try {
      let ready = false;
      for (let i = 0; i < 120 && !ready; i++) {
        try {
          ready = (await fetch(origin + "/dashboard")).ok;
        } catch {}
        if (!ready) await new Promise((resolve) => setTimeout(resolve, 500));
      }
      assert.ok(ready, output.slice(-3000));
      browser = await chromium.launch({ channel: "chrome", headless: true });
      async function fixture({
        admin = false,
        image = false,
        anonymous = false,
        storageDenied = false,
        outstanding = true,
        due = false,
        remotePaid = false,
        delayRecovery = false,
      } = {}) {
        const context = await browser.newContext({
          viewport: { width: 1440, height: 1000 },
          reducedMotion: "reduce",
        });
        const state = {
          paid: false,
          due,
          remotePaid,
          recoveries: 0,
          outstanding,
          shown: false,
          claimed: false,
          checks: 0,
          claims: 0,
          acknowledgements: 0,
          failAcknowledgement: false,
          signedIn: !anonymous,
          rejectLaunch: false,
        };
        const errors = [];
        const requests = [];
        const user = {
          id: "fixture-owner",
          telegramUserId: "123",
          displayName: "Fixture",
          isAdmin: admin,
        };
        const invitation = {
          ...completeInvitation(),
          ...(image
            ? {
                templateId: "oq-atirgul",
                imageExportedAt: new Date().toISOString(),
              }
            : { status: "published", slug: "Ab1234" }),
        };
        invitation.content["uz-Latn"].people = ["Nodir", "Madina"];
        invitation.content["uz-Latn"].venueName = "Navro‘z saroyi";
        const order = {
          id: "f9986cab-2ccf-4d14-afd0-bf17858ce154",
          invitationId: invitation.id,
          templateName: image ? "Oq atirgul" : "Anor",
          amountMinor: image ? 500000 : 4900000,
          status: "SUCCEEDED",
          checkoutUrl: null,
          url: image ? null : "https://fotiha.uz/i/Ab1234",
          publicationError: null,
        };
        const completion = {
          invitation,
          order,
          template: { name: order.templateName, priceMinor: order.amountMinor },
          claimToken: "3172cc96-70b6-42c2-b053-328c62df4902",
        };
        await context.addInitScript(
          ({ storageDenied }) => {
            if (storageDenied) {
              Storage.prototype.getItem =
                Storage.prototype.setItem =
                Storage.prototype.removeItem =
                  () => {
                    throw new Error("fixture storage unavailable");
                  };
            }
            window.Telegram = {
              WebApp: {
                initData: "",
                platform: "unknown",
                ready() {},
                expand() {},
              },
            };
            Object.defineProperty(navigator, "clipboard", {
              configurable: true,
              value: { writeText: async () => {} },
            });
          },
          { storageDenied },
        );
        await context.route("**/*", async (route) => {
          const request = route.request();
          const url = new URL(request.url());
          if (url.origin !== origin) {
            if (url.hostname === "telegram.org")
              return route.fulfill({
                body: "",
                contentType: "application/javascript",
              });
            return route.abort();
          }
          if (!url.pathname.startsWith("/api/")) return route.continue();
          requests.push(`${request.method()} ${url.pathname}`);
          if (url.pathname === "/api/auth/telegram/mini-app") {
            if (state.rejectLaunch)
              return route.fulfill({ status: 403, json: {} });
            return route.fulfill({ json: { user } });
          }
          if (url.pathname === "/api/auth/session")
            return route.fulfill({
              json: {
                user: state.signedIn ? user : null,
                configured: true,
                hasPendingPayment: state.signedIn && state.due && !state.paid,
                hasUnseenCompletion:
                  state.signedIn && state.paid && !state.shown,
              },
            });
          if (url.pathname === "/api/invitations")
            return route.fulfill({
              json: {
                invitations: state.paid ? [invitation] : [],
                deletedIds: [],
              },
            });
          if (url.pathname === "/api/payments/recovery") {
            const body = request.postDataJSON();
            if (!state.signedIn)
              return route.fulfill({ status: 401, json: {} });
            if (body.action === "recover") {
              state.recoveries++;
              if (delayRecovery)
                await new Promise((resolve) => setTimeout(resolve, 700));
              state.due = false;
              if (state.remotePaid) state.paid = true;
              return route.fulfill({
                json: {
                  accountId: user.id,
                  hasUnseenCompletion: state.paid && !state.shown,
                },
              });
            }
            if (body.action === "check") {
              state.checks++;
              return route.fulfill({
                json: {
                  accountId: user.id,
                  pending: state.paid ? !state.shown : state.outstanding,
                  completionId:
                    state.paid && !state.shown && !state.claimed
                      ? order.id
                      : null,
                },
              });
            }
            if (body.action === "claim") {
              state.claims++;
              const available = state.paid && !state.shown && !state.claimed;
              if (available) state.claimed = true;
              return route.fulfill({
                json: {
                  accountId: user.id,
                  completion: available ? completion : null,
                },
              });
            }
            if (body.action === "shown") {
              state.acknowledgements++;
              if (state.failAcknowledgement)
                return route.fulfill({ status: 503, json: {} });
              state.shown = true;
              return route.fulfill({
                json: { shown: true, hasUnseenCompletion: false },
              });
            }
          }
          if (url.pathname.endsWith("/image"))
            return route.fulfill({
              body: Buffer.from(
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lp8AAAAASUVORK5CYII=",
                "base64",
              ),
              contentType: "image/png",
            });
          if (url.pathname.endsWith("/payment"))
            return route.fulfill({ json: completion });
          if (url.pathname === "/api/catalog")
            return route.fulfill({ json: { templates: [], categories: [] } });
          if (url.pathname === "/api/music" || url.pathname === "/api/uploads")
            return route.fulfill({ json: { tracks: [], uploads: [] } });
          return route.fulfill({ status: 404, json: {} });
        });
        const page = await context.newPage();
        page.on("pageerror", (error) => errors.push(error.message));
        return {
          context,
          page,
          state,
          errors,
          requests,
          user,
          invitation,
          order,
        };
      }
      const waitUntil = async (fn) => {
        for (let i = 0; i < 150; i++) {
          if (fn()) return;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.ok(fn(), "Expected browser event did not occur");
      };

      await t.test(
        "a due pending hint recovers a missed webhook on entry, redirects and never replays",
        async () => {
          const f = await fixture({ due: true, remotePaid: true });
          await f.page.goto(origin + "/templates");
          await f.page.waitForURL("**/dashboard");
          await f.page.getByRole("dialog").waitFor({ state: "visible" });
          await waitUntil(() => f.state.shown);
          assert.equal(f.state.recoveries, 1);
          await f.page.goto(origin + "/payment/return?payment_status=success");
          await f.page.waitForURL("**/dashboard**");
          await f.page.waitForTimeout(200);
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          assert.equal(f.state.recoveries, 1);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );
      await t.test(
        "a still-pending entry checks once without timers, navigation or session-event retries",
        async () => {
          const f = await fixture({ due: true });
          await f.page.clock.install();
          await f.page.goto(origin + "/templates");
          await waitUntil(() => f.state.recoveries === 1);
          await f.page.waitForTimeout(200);
          await f.page.clock.fastForward(60 * 60_000);
          await f.page.evaluate((userId) => {
            window.dispatchEvent(new Event("focus"));
            document.dispatchEvent(new Event("visibilitychange"));
            window.dispatchEvent(
              new CustomEvent("session-changed", {
                detail: {
                  userId,
                  hasPendingPayment: true,
                  hasUnseenCompletion: false,
                },
              }),
            );
          }, f.user.id);
          await f.page.waitForTimeout(150);
          assert.equal(f.state.recoveries, 1);
          assert.equal(f.state.claims, 0);
          assert.equal(new URL(f.page.url()).pathname, "/templates");
          await f.page.reload();
          await f.page.waitForTimeout(250);
          assert.equal(
            f.state.recoveries,
            1,
            "Cooldown hint suppresses requests on subsequent refreshes",
          );
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );
      await t.test(
        "sign-out during targeted recovery cannot show the previous account's success",
        async () => {
          const f = await fixture({
            due: true,
            remotePaid: true,
            delayRecovery: true,
          });
          await f.page.goto(origin + "/templates");
          await waitUntil(() => f.state.recoveries === 1);
          f.state.signedIn = false;
          await f.page.evaluate(() =>
            window.dispatchEvent(
              new CustomEvent("session-changed", { detail: { userId: null } }),
            ),
          );
          await f.page.waitForTimeout(1000);
          assert.equal(f.state.claims, 0);
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          assert.equal(new URL(f.page.url()).pathname, "/templates");
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );
      await t.test("recovery survives soft navigation and a cooldown hint arriving in flight", async () => {
        const f = await fixture({ due: true, remotePaid: true, delayRecovery: true });
        await f.page.goto(origin + "/templates");
        await waitUntil(() => f.state.recoveries === 1);
        await f.page.evaluate(userId => {
          window.history.pushState(null, "", "/");
          window.dispatchEvent(new CustomEvent("session-changed", { detail: { userId, hasPendingPayment: false, hasUnseenCompletion: false } }));
        }, f.user.id);
        await f.page.waitForURL("**/dashboard");
        await f.page.getByRole("dialog").waitFor({ state: "visible" });
        await waitUntil(() => f.state.shown);
        assert.equal(f.state.recoveries, 1);
        assert.deepEqual(f.errors, []);
        await f.context.close();
      });
      await t.test("an unverified changed Telegram launch invalidates in-flight payment recovery", async () => {
        const f = await fixture({ due: true, remotePaid: true, delayRecovery: true });
        await f.page.goto(origin + "/templates");
        await waitUntil(() => f.state.recoveries === 1);
        f.state.rejectLaunch = true;
        await f.page.evaluate(() => {
          window.Telegram.WebApp.initData = "unverified-new-launch";
          window.dispatchEvent(new Event("hashchange"));
        });
        await f.page.waitForTimeout(1100);
        assert.equal(f.state.claims, 0);
        assert.equal(await f.page.getByRole("dialog").count(), 0);
        assert.deepEqual(f.errors, []);
        await f.context.close();
      });
      await t.test(
        "a later visit discovers recorded success, redirects and shows only one popup",
        async () => {
          const f = await fixture({ storageDenied: true });
          await f.page.clock.install();
          await f.page.goto(origin + "/templates");
          await waitUntil(() =>
            f.requests.some((path) => path.endsWith("/api/auth/session")),
          );
          assert.equal(new URL(f.page.url()).pathname, "/templates");
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          f.state.paid = true;
          await f.page.evaluate(() => window.dispatchEvent(new Event("focus")));
          assert.equal(f.state.checks, 0);
          assert.equal(f.state.claims, 0);
          await f.page.reload();
          await f.page.waitForURL("**/dashboard");
          const dialog = f.page.getByRole("dialog");
          await dialog.waitFor({ state: "visible" });
          await waitUntil(() => f.state.shown);
          await f.page.screenshot({
            path: new URL("popup-desktop.png", screenshots).pathname.replace(
              /^\/(\w:)/,
              "$1",
            ),
            fullPage: true,
          });
          await f.page.setViewportSize({ width: 390, height: 844 });
          await f.page.screenshot({
            path: new URL("popup-mobile.png", screenshots).pathname.replace(
              /^\/(\w:)/,
              "$1",
            ),
            fullPage: true,
          });
          assert.equal(
            await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
            true,
          );
          await dialog
            .getByRole("button", { name: "Havolani nusxalash" })
            .click();
          await dialog
            .getByRole("button", { name: "Havola nusxalandi" })
            .waitFor();
          await dialog
            .getByRole("button", { name: "Yopish", exact: true })
            .last()
            .click();
          for (const path of [
            "/payment/return?payment_status=success&payment_id=fixture&order=" +
              f.order.id,
            "/payment/return?payment_status=success",
            "/payment/return?order=" + f.order.id,
            "/",
            "/dashboard",
          ]) {
            await f.page.goto(origin + path);
            await f.page.waitForLoadState("domcontentloaded");
            await f.page.waitForTimeout(150);
            assert.equal(
              await f.page.getByRole("dialog").count(),
              0,
              `No duplicate popup at ${path}`,
            );
          }
          assert.equal(f.state.claims, 1);
          assert.equal(f.state.acknowledgements, 1);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "homepage discovers success and acknowledgement retries after immediate dismissal",
        async () => {
          const f = await fixture();
          f.state.paid = true;
          f.state.failAcknowledgement = true;
          await f.page.goto(origin + "/");
          await f.page.waitForURL("**/dashboard");
          const dialog = f.page.getByRole("dialog");
          await dialog.waitFor({ state: "visible" });
          await waitUntil(() => f.state.acknowledgements > 0);
          await f.page.keyboard.press("Escape");
          f.state.failAcknowledgement = false;
          await waitUntil(() => f.state.shown);
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          assert.equal(f.state.claims, 1);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "admin's own grant redirects from Studio, offers image download and never launches payment",
        async () => {
          const f = await fixture({ admin: true, image: true });
          f.state.paid = true;
          await f.page.goto(origin + "/studio?template=oq-atirgul&new=1");
          await f.page.waitForURL("**/dashboard");
          const dialog = f.page.getByRole("dialog");
          await dialog.waitFor({ state: "visible" });
          await waitUntil(() => f.state.shown);
          await f.page.screenshot({
            path: new URL("popup-paper.png", screenshots).pathname.replace(
              /^\/(\w:)/,
              "$1",
            ),
            fullPage: true,
          });
          const download = f.page.waitForEvent("download");
          await dialog
            .getByRole("button", { name: "PNG rasmni yuklab olish" })
            .click();
          await download;
          assert.equal(
            await dialog.getByText(/admin|bepul|free|owner/i).count(),
            0,
          );
          assert.equal(
            f.requests.some((request) => request.endsWith("/checkout")),
            false,
          );
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "anonymous callbacks cannot announce success or access recovery",
        async () => {
          const f = await fixture({ anonymous: true });
          f.state.paid = true;
          await f.page.goto(
            origin +
              "/payment/return?payment_status=success&order=" +
              f.order.id,
          );
          await f.page.waitForURL("**/dashboard**");
          await f.page.waitForTimeout(400);
          assert.equal(f.state.checks, 0);
          assert.equal(f.state.claims, 0);
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "sign-out removes another account's open popup immediately",
        async () => {
          const f = await fixture();
          f.state.paid = true;
          await f.page.goto(origin + "/dashboard");
          await f.page.getByRole("dialog").waitFor({ state: "visible" });
          f.state.signedIn = false;
          await f.page.evaluate(() =>
            window.dispatchEvent(
              new CustomEvent("session-changed", { detail: { userId: null } }),
            ),
          );
          await f.page.getByRole("dialog").waitFor({ state: "detached" });
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "an unverified Telegram launch cannot reuse an existing browser account",
        async () => {
          const f = await fixture();
          f.state.paid = true;
          f.state.rejectLaunch = true;
          await f.context.addInitScript(() => {
            window.Telegram.WebApp.initData = "unverified-launch";
          });
          await f.page.goto(origin + "/templates");
          await f.page.waitForTimeout(500);
          assert.equal(f.state.checks, 0);
          assert.equal(f.state.claims, 0);
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          assert.equal(
            f.requests.some((path) => /phone|contact/.test(path)),
            false,
          );
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "Telegram payment launches settle on dashboard without callback loops or repeat popups",
        async () => {
          const f = await fixture({ admin: true });
          f.state.paid = true;
          await f.context.addInitScript(
            ({ id }) => {
              window.Telegram.WebApp.initData = `start_param=payment_return_${id}&user=fixture&hash=fixture`;
            },
            { id: f.order.id },
          );
          await f.page.goto(origin + "/");
          await f.page.waitForURL("**/dashboard**");
          await f.page.getByRole("dialog").waitFor({ state: "visible" });
          await waitUntil(() => f.state.shown);
          await f.page.waitForTimeout(400);
          assert.equal(new URL(f.page.url()).pathname, "/dashboard");
          await f.page.keyboard.press("Escape");
          await f.page.goto(origin + "/payment/return?order=" + f.order.id);
          await f.page.waitForURL("**/dashboard**");
          await f.page.waitForTimeout(400);
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          assert.equal(f.state.claims, 1);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "client navigation away from an open popup cannot replay it",
        async () => {
          const f = await fixture();
          f.state.paid = true;
          await f.page.goto(origin + "/dashboard");
          await f.page.getByRole("dialog").waitFor({ state: "visible" });
          await waitUntil(() => f.state.shown);
          await f.page.evaluate(() =>
            window.history.pushState(null, "", "/templates"),
          );
          await f.page.getByRole("dialog").waitFor({ state: "detached" });
          await f.page.evaluate(() =>
            window.history.pushState(null, "", "/dashboard"),
          );
          await f.page.waitForTimeout(300);
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          assert.equal(f.state.claims, 1);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "pending browsing never polls; success waits for the next visit",
        async () => {
          const f = await fixture();
          await f.page.clock.install();
          await f.page.goto(origin + "/templates");
          await waitUntil(() =>
            f.requests.some((path) => path.endsWith("/api/auth/session")),
          );
          await f.page.waitForTimeout(100);
          const sessions = f.requests.filter((path) =>
            path.endsWith("/api/auth/session"),
          ).length;
          f.state.paid = true;
          await f.page.clock.fastForward(60 * 60_000);
          for (const event of ["focus", "pageshow", "fotiha:payment-pending"])
            await f.page.evaluate(
              (event) => window.dispatchEvent(new Event(event)),
              event,
            );
          await f.page.evaluate(() =>
            document.dispatchEvent(new Event("visibilitychange")),
          );
          await f.page.waitForTimeout(100);
          assert.equal(f.state.checks, 0);
          assert.equal(f.state.claims, 0);
          assert.equal(
            f.requests.filter((path) => path.endsWith("/api/auth/session"))
              .length,
            sessions,
          );
          assert.equal(
            f.requests.some((path) => path.endsWith("/refresh")),
            false,
          );
          await f.page.reload();
          await f.page.waitForURL("**/dashboard");
          await f.page.getByRole("dialog").waitFor({ state: "visible" });
          await waitUntil(() => f.state.shown);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "embedded pages cannot claim or display the account popup",
        async () => {
          const f = await fixture();
          f.state.paid = true;
          // SAMEORIGIN framing protection correctly rejects an about:blank parent.
          // Use a same-origin test document without loading the top-level app.
          await f.context.route(origin + "/fixture-parent", (route) =>
            route.fulfill({
              body: "<!doctype html><html><body></body></html>",
              contentType: "text/html",
            }),
          );
          await f.page.goto(origin + "/fixture-parent");
          await f.page.setContent(
            `<iframe src="${origin}/dashboard" title="Embedded invitation"></iframe>`,
          );
          await f.page
            .frameLocator("iframe")
            .getByRole("heading", { name: "Taklifnomalarim", exact: true })
            .waitFor();
          await f.page.waitForTimeout(300);
          assert.equal(f.state.checks, 0);
          assert.equal(f.state.claims, 0);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "idle refreshes and navigation never scan payments or call recovery",
        async () => {
          const f = await fixture({ outstanding: false });
          await f.page.clock.install();
          await f.page.goto(origin + "/templates");
          await waitUntil(() =>
            f.requests.some((path) => path.endsWith("/api/auth/session")),
          );
          await f.page.waitForTimeout(100);
          const sessions = () =>
            f.requests.filter((path) => path.endsWith("/api/auth/session"))
              .length;
          const before = sessions();
          await f.page.clock.fastForward(60 * 60_000);
          for (const path of ["/services", "/templates", "/services"])
            await f.page.evaluate((path) => {
              window.history.pushState(null, "", path);
              for (let i = 0; i < 10; i++)
                window.dispatchEvent(new Event("focus"));
            }, path);
          await f.page.waitForTimeout(100);
          assert.equal(sessions(), before);
          for (let i = 0; i < 3; i++) await f.page.goto(origin + "/templates");
          await f.page.waitForTimeout(100);
          assert.equal(
            f.requests.some((path) => path.includes("/api/payments/")),
            false,
          );
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "a known local completion refreshes the account hint once without payment discovery",
        async () => {
          const f = await fixture({ admin: true, outstanding: false });
          await f.page.goto(origin + "/templates");
          await waitUntil(() =>
            f.requests.some((path) => path.endsWith("/api/auth/session")),
          );
          await f.page.waitForTimeout(100);
          f.state.paid = true;
          await f.page.evaluate(() =>
            window.dispatchEvent(new Event("fotiha:completion-ready")),
          );
          await f.page.waitForURL("**/dashboard");
          await f.page.getByRole("dialog").waitFor({ state: "visible" });
          await waitUntil(() => f.state.shown);
          assert.equal(f.state.checks, 0);
          assert.equal(f.state.claims, 1);
          assert.equal(
            f.requests.some(
              (path) => path.endsWith("/refresh") || path.endsWith("/checkout"),
            ),
            false,
          );
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "a stale hint for an already claimed notice never interrupts another page",
        async () => {
          const f = await fixture();
          f.state.paid = true;
          f.state.claimed = true;
          await f.page.goto(origin + "/templates");
          await waitUntil(() => f.state.claims === 1);
          await f.page.waitForTimeout(200);
          assert.equal(new URL(f.page.url()).pathname, "/templates");
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          await f.page.evaluate(() => window.dispatchEvent(new Event("focus")));
          assert.equal(f.state.claims, 1);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );

      await t.test(
        "a changed Telegram launch invalidates the idle bootstrap without trusting the old cookie",
        async () => {
          const f = await fixture({ outstanding: false });
          await f.page.goto(origin + "/templates");
          await waitUntil(() =>
            f.requests.some((path) => path.endsWith("/api/auth/session")),
          );
          f.state.paid = true;
          f.state.rejectLaunch = true;
          await f.page.evaluate(() => {
            window.Telegram.WebApp.initData = "unverified-new-launch";
            window.dispatchEvent(new Event("hashchange"));
          });
          await waitUntil(() =>
            f.requests.some((path) =>
              path.endsWith("/api/auth/telegram/mini-app"),
            ),
          );
          await f.page.waitForTimeout(150);
          assert.equal(f.state.checks, 0);
          assert.equal(f.state.claims, 0);
          assert.equal(await f.page.getByRole("dialog").count(), 0);
          assert.deepEqual(f.errors, []);
          await f.context.close();
        },
      );
    } finally {
      await browser?.close();
      app.kill();
      await Promise.all(
        generated.map((path, index) => writeFile(path, originals[index])),
      );
    }
  },
);
