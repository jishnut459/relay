import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createAccount } from "./account";

const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;

/** Holds every matching answer until it is released. */
async function hold(page: Page, url: RegExp) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(url, async (route) => {
    await held;
    await route.continue();
  });
  return () => release();
}

const heard = (page: Page, text: string) =>
  page.getByRole("status").filter({ hasText: text });

/** Shapes wait before they show, and Playwright counts them as visible then. */
async function expectShapes(page: Page, within = "") {
  await expect(page.locator(`${within} .bone`).first()).toBeVisible();
  const skeletons = page.locator(".skeleton");
  for (let i = 0; i < (await skeletons.count()); i++)
    await expect(skeletons.nth(i)).toHaveCSS("opacity", "1");
}

test.beforeEach(async ({ page }) => {
  const headers = { Origin: origin, "X-CSRF": "1" };
  await createAccount(
    page.request,
    `loading-${randomUUID()}@example.test`,
    "Qa7-local-loading-password",
  );
  const created = await page.request.post("/api/v1/workspaces", {
    headers,
    data: { name: "Loading checks" },
  });
  const base = `/api/v1/workspaces/${(await created.json()).id}`;
  await page.request.put(`${base}/connection`, {
    headers,
    data: { mode: "fake" },
  });
  const received = await page.request.post(`${base}/fake/inbound`, {
    headers,
    data: {
      id: randomUUID(),
      name: "Mira Shah",
      phone: "919800002124",
      body: "Is my order ready?",
    },
  });
  expect(received.ok()).toBeTruthy();
  await page.goto("/");
  await expect(page.locator("button.conversation-row")).toHaveCount(1);
});

test("each screen keeps its place while it loads", async ({ page }) => {
  const root = page.url().replace(/(\/w\/[^/]+).*/, "$1");
  for (const [path, request, label, ready] of [
    ["inbox", /\/auth\/session/, "Opening your workspace…", "Mira Shah"],
    ["inbox", /\/conversations\?/, "Loading conversations…", "Mira Shah"],
    ["templates", /\/template-library/, "Loading templates…", "Hello world"],
    [
      "quick-replies",
      /\/api\/.*\/quick-replies/,
      "Loading quick responses…",
      "No quick responses yet",
    ],
    ["reports", /\/agent-performance\?/, "Loading report…", "Reporting began"],
    ["users", /\/invitations/, "Loading your team…", "Workspace owner"],
    ["setup", /\/onboarding/, "Loading saved setup…", "Step"],
  ] as const) {
    const release = await hold(page, request);
    await page.goto(`${root}/${path}`);
    await expect(heard(page, label)).toHaveCount(1);
    await expectShapes(page);
    // Nothing that screen readers or the keyboard could reach by mistake.
    await expect(
      page.locator(".skeleton :is(a, button, input, [tabindex])"),
    ).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBeTruthy();
    if (path === "templates")
      await expect(
        page.getByRole("group", { name: "Status" }).getByRole("button"),
      ).toHaveText(["All", "Approved", "Rejected", "In review", "Drafts"]);
    await page.screenshot({
      path: `test-results/loading-${path}-${label.split(" ")[1]}.png`,
    });
    release();
    await expect(page.getByText(ready).first()).toBeVisible();
    await expect(page.locator(".bone")).toHaveCount(0);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("messages have a skeleton, and a refresh keeps the list", async ({
  page,
}) => {
  let release = await hold(page, /\/messages\?/);
  await page.locator("button.conversation-row").click();
  await expect(heard(page, "Loading messages…")).toHaveCount(1);
  await expectShapes(page, ".message-timeline");
  await page.screenshot({ path: "test-results/loading-messages.png" });
  release();
  await expect(page.locator(".message-timeline .bone")).toHaveCount(0);
  await expect(page.locator(".message-timeline")).toContainText("Is my order");

  await page.getByRole("link", { name: "Automations", exact: true }).click();
  await page.getByRole("tab", { name: "Templates" }).click();
  const name = page.getByRole("button", { name: "Hello world", exact: true });
  await expect(name).toBeVisible();
  release = await hold(page, /\/template-library/);
  await page.getByRole("button", { name: "Refresh simulated catalog" }).click();
  await expect(heard(page, "Refreshing templates…")).toHaveCount(1);
  await expect(name).toBeVisible();
  await expect(page.locator(".bone")).toHaveCount(0);
  release();
  await expect(heard(page, "Refreshing templates…")).toHaveCount(0);
});

test("a phone gets its own shapes, and the entry page none", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("button.conversation-row").click();
  await expect(page).toHaveURL(/\/inbox\/.+/);
  let release = await hold(page, /\/auth\/session/);
  await page.reload();
  await expectShapes(page, ".thread-detail");
  await expect(page.locator(".thread-list")).toBeHidden();
  await page.screenshot({ path: "test-results/loading-phone-chat.png" });
  release();
  await expect(page.locator(".message-timeline")).toContainText("Is my order");
  await page.unrouteAll({ behavior: "ignoreErrors" });

  const root = page.url().replace(/(\/w\/[^/]+).*/, "$1");
  release = await hold(page, /\/template-library/);
  await page.goto(`${root}/templates`);
  await expectShapes(page, ".template-name");
  await page.screenshot({ path: "test-results/loading-phone-templates.png" });
  release();
  await expect(page.locator(".bone")).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });

  // It can still lead to signing in, which looks nothing like the app.
  release = await hold(page, /\/auth\/session/);
  await page.goto("/");
  await expect(heard(page, "Opening your workspace…")).toBeVisible();
  await expect(page.locator(".bone")).toHaveCount(0);
  release();
  await expect(page.locator("button.conversation-row")).toHaveCount(1);
});
