import { createAccount } from "./account";
import { test, expect, type Page } from "@playwright/test";

const origin = () =>
  new URL(process.env.E2E_URL || "http://localhost:3000").origin;

async function setup(page: Page) {
  const api = async (path: string, method = "GET", data?: unknown) => {
    const res = await page.request.fetch(`/api/v1${path}`, {
      method,
      headers: { Origin: origin(), "X-CSRF": "1" },
      data,
    });
    expect(res.ok()).toBeTruthy();
    const text = await res.text();
    return text ? JSON.parse(text) : undefined;
  };
  const credentials = {
    email: `automations-${Date.now()}@example.test`,
    password: "Qa7-automations-test-password",
  };
  await createAccount(page.request, credentials.email, credentials.password);
  const workspace = await api("/workspaces", "POST", { name: "Automations" });
  const base = `/workspaces/${workspace.id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  await page.goto("/");
  return { base };
}

const nav = (page: Page) =>
  page.getByRole("navigation", { name: "Main navigation" });
async function open(page: Page) {
  const button = nav(page).getByRole("button", {
    name: "Automations",
    exact: true,
  });
  // Wait for the workspace: Reports only appears once the owner role loads.
  await page
    .getByRole("navigation", {
      name: "Main navigation",
      includeHidden: true,
    })
    .getByRole("button", {
      name: "Reports",
      exact: true,
      includeHidden: true,
    })
    .waitFor({ state: "attached" });
  // Phones hide the sidebar until it is expanded.
  if (!(await button.isVisible()))
    await page
      .getByRole("button", { name: "Expand navigation", exact: true })
      .filter({ visible: true })
      .click();
  await button.click();
}
async function openReplies(page: Page) {
  await open(page);
  await page.getByRole("tab", { name: "Quick replies" }).click();
}
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 1 });

test("owner reaches both pages with the sidebar expanded, collapsed and on mobile", async ({
  page,
}) => {
  await setup(page);
  await open(page);
  await expect(heading(page, "WhatsApp templates")).toBeVisible();
  await expect(
    nav(page).getByRole("button", { name: "Templates", exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole("tab").first()).toHaveText("Templates");
  await expect(page.getByText("Automatic sending is coming soon")).toHaveCount(
    0,
  );
  await page.setViewportSize({ width: 320, height: 700 });
  await page.reload();
  await open(page);
  await expect(heading(page, "WhatsApp templates")).toBeVisible();
  await page.getByRole("tab", { name: "Quick replies" }).click();
  await expect(heading(page, "Quick replies")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBeTruthy();
});

test("owner manages quick replies on the page, including failures", async ({
  page,
}) => {
  const { base } = await setup(page);
  const route = `**/api/v1${base}/quick-replies`;
  const fail = (method: string) =>
    page.route(route, (r) =>
      r.request().method() === method
        ? r.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ detail: "Replies unavailable" }),
          })
        : r.continue(),
    );
  await fail("GET");
  await openReplies(page);
  await expect(
    page.getByRole("button", { name: "Retry loading" }),
  ).toBeVisible();
  await expect(page.getByText("No quick responses yet")).toHaveCount(0);
  await page.unroute(route);
  await page.getByRole("button", { name: "Retry loading" }).click();
  await page.getByRole("button", { name: "Create", exact: true }).click();
  const name = page.getByLabel("Name the Quick Response", { exact: true });
  const body = page.getByLabel("Enter your Quick Response", { exact: true });
  await name.fill("welcome");
  await body.fill("Hello there");
  await fail("POST");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Replies unavailable")).toBeVisible();
  await expect(body).toHaveValue("Hello there");
  await page.unroute(route);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("welcome", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Use welcome" })).toHaveCount(
    0,
  );
  await page.getByRole("button", { name: "Edit welcome" }).click();
  await body.fill("Hello again");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Hello again")).toBeVisible();
  await page.getByRole("button", { name: "Delete welcome" }).click();
  await page.getByRole("button", { name: "Delete response" }).click();
  await expect(page.getByText("No quick responses yet")).toBeVisible();
});

test("a second workspace never shows the first workspace's replies", async ({
  page,
}) => {
  const { base } = await setup(page);
  const res = await page.request.post(`/api/v1${base}/quick-replies`, {
    headers: { Origin: origin(), "X-CSRF": "1" },
    data: { name: "only_here", body: "First workspace", media_id: "" },
  });
  expect(res.ok()).toBeTruthy();
  await openReplies(page);
  await expect(page.getByText("only_here", { exact: true })).toBeVisible();
  await page.request.post("/api/v1/workspaces", {
    headers: { Origin: origin(), "X-CSRF": "1" },
    data: { name: "Second shop" },
  });
  await page.reload();
  await page
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  await page.getByRole("combobox", { name: "Switch workspace" }).click();
  await page.getByRole("option", { name: "Second shop" }).click();
  await openReplies(page);
  await expect(page.getByText("No quick responses yet")).toBeVisible();
  await expect(page.getByText("only_here")).toHaveCount(0);
});
