// Production HTTP/browser security checks with an in-memory PostgreSQL fixture.
// Build first; set TAKLIFNOMA_BUILD_DIST_DIR if using a separate build directory.
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { completeInvitation } from "./fixtures/publication";
import { normalizeInvitation } from "../packages/contracts/src/capabilities";

const root = fileURLToPath(new URL("../", import.meta.url));
const web = path.join(root, "apps/web");
const requireWeb = createRequire(path.join(web, "package.json"));
const { chromium } = requireWeb("playwright");
const temporary = await mkdtemp(path.join(tmpdir(), "fotiha-admin-security-"));
const origin = "http://127.0.0.1:3047";
const appOrigin = "https://admin-security.invalid";
const accounts = [
  { name: "Security admin", admin: true },
  { name: "Security creator", admin: false },
  { name: "Security outsider", admin: false },
  { name: "Security stale admin", admin: true, age: "8 days" },
  { name: "Security disabled admin", admin: true, disabled: true },
  { name: "Security revoked admin", admin: true, revoked: true },
  { name: "Security expired admin", admin: true, expiry: "-1 hour" },
].map((account, index) => ({
  ...account,
  id: randomUUID(),
  telegramId: String(900000000 + index),
  token: randomBytes(32).toString("base64url"),
}));
const [admin, creator, outsider, stale, disabled, revoked, expired] = accounts;
const paper = normalizeInvitation({
  ...completeInvitation(),
  templateId: "mayin-novda",
});
const adminPaper = normalizeInvitation({
  ...completeInvitation(),
  templateId: "mayin-novda",
});
const adminWeb = completeInvitation();
const published = {
  ...completeInvitation(),
  status: "published",
  templateData: { private: { token_hash: "PRIVATE_PAYLOAD_SENTINEL" } },
};
const migrations = [
  "0001_foundation.sql",
  "0002_template_categories.sql",
  "0007_template_event_compatibility.sql",
  "0009_catalog_music.sql",
  "0061_invitation_view_counts.sql",
  "0151_admin_audit_log.sql",
  "0152_admin_management.sql",
  "0160_nodze_payments.sql",
  "0162_two_invitation_states.sql",
  "0209_invitation_edit_approvals.sql",
  "0239_admin_invitation_grants.sql",
  "0245_permanent_invitation_deletion.sql",
  "0249_invitation_completion_notices.sql",
  "0250_acknowledge_only_displayed_completions.sql",
  "0251_event_driven_invitation_completions.sql",
  "0252_owner_payment_recovery_index.sql",
];
await writeFile(
  path.join(temporary, "seed.json"),
  JSON.stringify({
    accounts,
    migrations: migrations.map((name) =>
      path.join(root, "packages/database/migrations", name),
    ),
    invitations: [
      { ownerId: creator.id, data: paper },
      { ownerId: admin.id, data: adminPaper },
      { ownerId: admin.id, data: adminWeb },
      { ownerId: creator.id, data: published, slug: "Secu01" },
    ],
  }),
);
let log = "";
const server = spawn(
  process.execPath,
  [
    "--require",
    path.join(root, "tests/fixtures/admin-security-isolated-server.cjs"),
    requireWeb.resolve("next/dist/bin/next"),
    "start",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3047",
  ],
  {
    cwd: web,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      NODE_ENV: "production",
      ADMIN_SECURITY_LOCAL_FIXTURE: "1",
      ADMIN_SECURITY_SEED: path.join(temporary, "seed.json"),
      DATABASE_URL: "postgres://isolated-admin-security",
      APP_URL: appOrigin,
      SESSION_SECRET: "isolated-admin-security-secret-at-least-32-characters",
      TELEGRAM_BOT_TOKEN: "isolated-admin-security-bot",
      TELEGRAM_BOT_USERNAME: "security_fixture_bot",
      TELEGRAM_WEBHOOK_SECRET: "isolated-security-webhook-secret",
      PLATFORM_ADMIN_TELEGRAM_IDS: "",
      CRON_SECRET: "isolated-security-cron-secret-at-least-32",
      NODZE_API_KEY: "isolated-security-payment-key",
    },
  },
);
server.stdout.on("data", (chunk) => {
  log += chunk;
});
server.stderr.on("data", (chunk) => {
  log += chunk;
});
let browser;
let assertions = 0;
const checked = (value: unknown, message: string) => {
  assert.ok(value, message);
  assertions++;
};
async function request(
  route: string,
  account = creator,
  method = "GET",
  body?: unknown,
  extra: Record<string, string> = {},
) {
  return fetch(origin + route, {
    method,
    redirect: "manual",
    headers: {
      Origin: appOrigin,
      ...(account
        ? { Cookie: `__Host-taklifnoma_session=${account.token}` }
        : {}),
      "Content-Type": "application/json",
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function denied(response: Response, status: number, code?: string) {
  checked(
    response.status === status,
    `Expected ${status}; got ${response.status}: ${await response.clone().text()}`,
  );
  checked(
    /no-store/.test(response.headers.get("cache-control") || ""),
    "Denied responses must not be cached",
  );
  if (code)
    checked((await response.json()).error.code === code, `Expected ${code}`);
}
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null)
      throw new Error(`Test server stopped: ${log}`);
    try {
      if ((await fetch(origin + "/api/auth/session")).status === 200) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  // Fresh admin succeeds; every inactive or unprivileged session fails closed.
  const authorized = await request("/api/admin/users", admin);
  checked(
    authorized.status === 200,
    `Admin fixture must succeed: ${await authorized.clone().text()}`,
  );
  for (const [account, status, code] of [
    [undefined, 401, "LOGIN_REQUIRED"],
    [creator, 403, "FORBIDDEN"],
    [stale, 401, "ADMIN_REAUTH_REQUIRED"],
    [disabled, 401, "LOGIN_REQUIRED"],
    [revoked, 401, "LOGIN_REQUIRED"],
    [expired, 401, "LOGIN_REQUIRED"],
  ] as const)
    await denied(
      await request(
        "/api/admin/users",
        account ?? { ...creator, token: "invalid" },
      ),
      status,
      code,
    );

  for (const route of [
    "templates",
    "categories",
    "music",
    "invitations",
    "payments",
    "broadcasts",
    "services",
    "reauth",
  ])
    await denied(
      await request(
        `/api/admin/${route}?isAdmin=true&userId=${admin.id}`,
        creator,
        "GET",
        undefined,
        {
          "x-admin-invitation": adminPaper.id,
          "x-user-id": admin.id,
          "x-admin": "true",
        },
      ),
      403,
      "FORBIDDEN",
    );
  await denied(
    await request(
      "/api/admin/categories",
      admin,
      "POST",
      {},
      { Origin: "https://attacker.invalid" },
    ),
    403,
    "INVALID_ORIGIN",
  );
  await denied(
    await request(
      "/api/admin/categories",
      admin,
      "POST",
      {},
      { Origin: "null" },
    ),
    403,
    "INVALID_ORIGIN",
  );
  await denied(
    await request(
      "/api/admin/categories",
      admin,
      "POST",
      {},
      { "Sec-Fetch-Site": "cross-site" },
    ),
    403,
    "INVALID_ORIGIN",
  );

  // Leaked/guessed invitation IDs and forged admin context cannot cross owners.
  for (const invalid of [disabled, revoked, expired, { ...creator, token: "invalid" }])
    await denied(await request("/api/payments/recovery", invalid, "POST", { action: "check" }), 401, "LOGIN_REQUIRED");
  await denied(await request("/api/payments/recovery", admin, "POST", { action: "check" }, { Origin: "https://attacker.invalid" }), 403, "INVALID_ORIGIN");
  await denied(await request("/api/payments/recovery", creator, "POST", { action: "check", ownerId: admin.id, isAdmin: true }), 400, "INVALID_INPUT");
  for (const invalid of [null, disabled, revoked, expired])
    await denied(await request("/api/payments/recovery", invalid, "POST", { action: "recover" }), 401, "LOGIN_REQUIRED");
  await denied(await request("/api/payments/recovery", creator, "POST", { action: "recover", ownerId: admin.id }), 400, "INVALID_INPUT");
  await denied(await request("/api/payments/recovery", creator, "POST", { action: "recover", isAdmin: true }), 400, "INVALID_INPUT");
  await denied(await request("/api/payments/recovery", admin, "POST", { action: "recover" }, { Origin: "https://attacker.invalid" }), 403, "INVALID_ORIGIN");
  const noPending = await request("/api/payments/recovery", creator, "POST", { action: "recover" });
  checked(noPending.status === 200 && (await noPending.json()).hasUnseenCompletion === false, "Recovery cannot invent an entitlement for an unpaid creator");
  checked(/no-store/.test(noPending.headers.get("cache-control") || ""), "Targeted recovery remains private");
  checked((await (await request("/api/auth/session", creator)).json()).hasPendingPayment === false, "No pending order means no browser recovery hint");
  const emptyRecovery = await request("/api/payments/recovery", creator, "POST", { action: "check" });
  checked(emptyRecovery.status === 200 && (await emptyRecovery.json()).completionId === null, "Ordinary recovery cannot manufacture admin access");
  const publication = await request(`/api/invitations/${adminWeb.id}/publish`, admin, "POST", { revision: adminWeb.revision });
  checked(publication.status === 200, "Admin's own publication succeeds without provider payment");
  const adminNoticeSession = await request("/api/auth/session", admin);
  checked((await adminNoticeSession.json()).hasUnseenCompletion === true, "Existing account lookup carries the completion hint without payment discovery");
  checked((await (await request("/api/auth/session", creator)).json()).hasUnseenCompletion === false, "Another account cannot see the admin's notification hint");
  const recoveryResponse = await request("/api/payments/recovery", admin, "POST", { action: "check" });
  checked(recoveryResponse.status === 200 && /no-store/.test(recoveryResponse.headers.get("cache-control") || ""), "Account recovery is private and uncached");
  const recoveryBody = await recoveryResponse.json();
  checked(!!recoveryBody.completionId && recoveryBody.accountId === admin.id, "Admin's real grant is discovered for its owner");
  const foreignClaim = await request("/api/payments/recovery", creator, "POST", { action: "claim", id: recoveryBody.completionId });
  checked(foreignClaim.status === 200 && (await foreignClaim.json()).completion === null, "Another account cannot claim an admin's completion");
  const claimedResponse = await request("/api/payments/recovery", admin, "POST", { action: "claim", id: recoveryBody.completionId });
  const claimedBody = await claimedResponse.json();
  checked(claimedResponse.status === 200 && claimedBody.completion.invitation.id === adminWeb.id, "Owner receives only the actual completed invitation");
  checked(!/identity_snapshot|token_hash|owner_id|request_body/.test(JSON.stringify(claimedBody)), "Recovery excludes credentials and internal authority records");
  await denied(await request("/api/payments/recovery", creator, "POST", { action: "shown", id: recoveryBody.completionId, token: claimedBody.completion.claimToken }), 409, "COMPLETION_CLAIM_EXPIRED");
  await denied(await request("/api/payments/recovery", admin, "POST", { action: "shown", id: recoveryBody.completionId, token: randomUUID() }), 409, "COMPLETION_CLAIM_EXPIRED");
  const acknowledged = await request("/api/payments/recovery", admin, "POST", { action: "shown", id: recoveryBody.completionId, token: claimedBody.completion.claimToken });
  checked(acknowledged.status === 200, "Only the owner's display claim can acknowledge success");
  checked((await acknowledged.json()).hasUnseenCompletion === false, "Acknowledgement clears the account hint");
  checked((await (await request("/api/auth/session", admin)).json()).hasUnseenCompletion === false, "Refresh after acknowledgement does not rediscover the popup");
  const repeatedRecovery = await request("/api/payments/recovery", admin, "POST", { action: "check" });
  checked((await repeatedRecovery.json()).completionId === null, "A later visit/Click callback cannot replay the acknowledged popup");

  await denied(
    await request(`/api/invitations/${adminPaper.id}`),
    404,
    "NOT_FOUND",
  );
  const granted = await request(
    `/api/invitations/${adminPaper.id}/checkout`,
    admin,
    "POST",
    {
      revision: adminPaper.revision,
      expectedAmountMinor: 500000,
    },
  );
  checked(
    granted.status === 200,
    "Only the authenticated admin owner receives event access",
  );
  const grantBody = await granted.json();
  const grantId = grantBody.order.id;
  checked(
    grantBody.order.status === "SUCCEEDED" && !grantBody.order.checkoutUrl,
    "Admin access stays separate from provider checkout",
  );
  await denied(
    await request(`/api/payments/${grantId}`, creator),
    404,
    "NOT_FOUND",
  );
  const ownGrant = await request(`/api/payments/${grantId}`, admin);
  checked(
    ownGrant.status === 200,
    "Grant ID resolves only for its authenticated owner",
  );
  const ownGrantBody = await ownGrant.text();
  checked(
    !/identity_snapshot|token_hash|adminGrantId|owner_id/.test(ownGrantBody),
    "Owner-facing grant response excludes internal authority records",
  );
  await denied(
    await request(`/api/invitations/${paper.id}/checkout`, creator, "POST", {
      revision: paper.revision,
      expectedAmountMinor: 500000,
      adminGrantId: grantId,
    }),
    400,
    "INVALID_INPUT",
  );
  await denied(
    await request(
      `/api/invitations/${adminPaper.id}`,
      creator,
      "GET",
      undefined,
      { "x-admin-invitation": adminPaper.id },
    ),
    403,
    "FORBIDDEN",
  );
  await denied(
    await request(`/api/invitations/${adminPaper.id}/image`, creator, "POST", {
      revision: 1,
      locale: "uz-Latn",
      isAdmin: true,
      ownerId: admin.id,
    }),
    404,
    "NOT_FOUND",
  );
  await denied(
    await request(`/api/invitations/${paper.id}/image`, creator, "POST", {
      revision: 1,
      locale: "uz-Latn",
      isAdmin: true,
    }),
    402,
    "PAYMENT_REQUIRED",
  );
  await denied(
    await request(`/api/invitations/${paper.id}/checkout`, creator, "POST", {
      revision: 1,
      expectedAmountMinor: 500000,
      isAdmin: true,
    }),
    400,
    "INVALID_INPUT",
  );
  await denied(
    await request(`/api/invitations/${paper.id}/checkout`, outsider, "POST", {
      revision: 1,
      expectedAmountMinor: 500000,
    }),
    404,
    "NOT_FOUND",
  );
  checked(
    (await request("/api/internal/payments", admin)).status === 401,
    "Admin cookie cannot substitute for cron secret",
  );
  const workerResponse = await request("/api/internal/payments", admin, "GET", undefined, {
    Authorization: "Bearer isolated-security-cron-secret-at-least-32",
  });
  checked(workerResponse.status === 200 && /no-store/.test(workerResponse.headers.get("cache-control") || ""), "Only the configured scheduler secret runs private maintenance");
  checked((await workerResponse.json()).busy === false, "Scheduled maintenance works without a customer payment check");

  const sessionResponse = await request("/api/auth/session");
  const sessionBody = await sessionResponse.json();
  checked(
    Object.keys(sessionBody.user).sort().join(",") ===
      "displayName,id,isAdmin,telegramUserId",
    "Session response uses an explicit safe user view",
  );
  checked(
    sessionBody.user.id === creator.id && sessionBody.user.isAdmin === false,
    "Session cannot claim another user's admin role",
  );
  const cookie = sessionResponse.headers.get("set-cookie") || "";
  checked(
    cookie.includes("HttpOnly") &&
      cookie.includes("Secure") &&
      /SameSite=lax/i.test(cookie) &&
      cookie.includes("Path=/"),
    "Production session cookie security flags",
  );

  // Exercise a real browser and inspect the same bodies visible in Network.
  browser = await chromium.launch({
    executablePath:
      process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  const context = await browser.newContext();
  const page = await context.newPage();
  const adminPageResponse = await page.goto(origin + "/admin", {
    waitUntil: "domcontentloaded",
  });
  checked(
    adminPageResponse?.status() === 404,
    "Anonymous browser cannot enter admin",
  );
  const networkBodies = await page.evaluate(
    async ({ adminId, cardId }) => {
      const paths = [
        "/api/auth/session",
        `/api/admin/users?isAdmin=true&userId=${adminId}`,
        `/api/invitations/${cardId}`,
      ];
      return Promise.all(
        paths.map(async (route) => {
          const response = await fetch(route);
          return {
            route,
            status: response.status,
            body: await response.text(),
          };
        }),
      );
    },
    { adminId: admin.id, cardId: adminPaper.id },
  );
  checked(
    networkBodies[0].status === 200 &&
      JSON.parse(networkBodies[0].body).user === null,
    "Anonymous network response has no account",
  );
  checked(
    networkBodies.slice(1).every((result) => result.status === 401),
    "Anonymous Network requests cannot read private accounts or cards",
  );
  const publicPage = await fetch(origin + "/i/Secu01");
  checked(publicPage.status === 200, "Published invitation is reachable");
  const publicBody = await publicPage.text();
  const exposed = [
    publicBody,
    ...networkBodies.map((result) => result.body),
  ].join("\n");
  for (const marker of [
    admin.id,
    creator.id,
    ...accounts.map((account) => account.telegramId),
    "PRIVATE_PAYLOAD_SENTINEL",
    "token_hash",
    "identity_snapshot",
    "isolated-admin-security-bot",
    "isolated-security-payment-key",
    ...accounts.map((account) => account.token),
  ])
    checked(
      !exposed.includes(marker),
      "Public/denied HTTP bodies exclude private markers",
    );

  // Check shipped client JavaScript and sourcemaps against real configured secrets.
  const env = Object.assign(
    {},
    ...(await Promise.all(
      [".env", ".env.local"].map(async (name) => {
        try {
          return parseEnv(await readFile(path.join(web, name), "utf8"));
        } catch {
          return {};
        }
      }),
    )),
  );
  const privateValues = Object.entries(env).filter(
    ([name, value]) =>
      !name.startsWith("NEXT_PUBLIC_") &&
      /(?:SECRET|TOKEN|PASSWORD|DATABASE_URL|API_KEY|ACCESS_KEY|ADMIN_TELEGRAM_IDS)/.test(
        name,
      ) &&
      String(value).length >= 8,
  );
  for (const [name, value] of privateValues)
    checked(
      !exposed.includes(String(value)),
      `Configured ${name} must not enter public HTTP bodies`,
    );
  const staticRoot = path.join(
    web,
    process.env.TAKLIFNOMA_BUILD_DIST_DIR || ".next",
    "static",
  );
  let scanned = 0;
  for (const file of await readdir(staticRoot, { recursive: true })) {
    if (!/\.(?:js|map)$/.test(file)) continue;
    const content = await readFile(path.join(staticRoot, file), "utf8");
    for (const [name, value] of privateValues)
      checked(
        !content.includes(String(value)),
        `Configured ${name} must not enter a browser asset`,
      );
    scanned++;
  }
  console.log(
    `Passed ${assertions} security assertions; scanned ${scanned} browser assets. No external services used.`,
  );
} finally {
  await browser?.close();
  server.kill();
  await new Promise<void>((resolve) => {
    if (server.exitCode !== null) resolve();
    else server.once("exit", () => resolve());
  });
  assert.ok(
    temporary.startsWith(path.join(tmpdir(), "fotiha-admin-security-")),
  );
  await rm(temporary, { recursive: true, force: true });
}
