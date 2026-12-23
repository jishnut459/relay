import { createAccount } from "./account";
import { test, expect, type Route } from "@playwright/test";
import { conversationStatus } from "./chat-controls";

test("stale inbox responses cannot undo close or mix selected threads and filters", async ({
  page,
}) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const api = async (path: string, method = "GET", data?: unknown) => {
    const response = await page.request.fetch(`/api/v1${path}`, {
      method,
      headers: { Origin: origin, "X-CSRF": "1" },
      data,
    });
    expect(response.ok()).toBeTruthy();
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  };
  const credentials = {
    email: `inbox-race-${Date.now()}@example.test`,
    password: "Qa7-local-inbox-race-password",
  };
  await createAccount(page.request, credentials.email, credentials.password);
  const workspace = await api("/workspaces", "POST", {
    name: "Inbox ordering",
  });
  const base = `/workspaces/${workspace.id}`;
  await api(base, "PATCH", {
    business: "Inbox reliability",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  for (const [name, phone, body] of [
    ["Alpha Customer", "919876543211", "Alpha thread only"],
    ["Beta Customer", "919876543212", "Beta thread only"],
  ]) {
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name,
      phone,
      body,
    });
  }
  let conversations: { id: string; name: string }[] = [];
  await expect
    .poll(async () => {
      conversations = await api(`${base}/conversations`);
      return conversations.length;
    })
    .toBe(2);
  const alpha = conversations.find((c) => c.name === "Alpha Customer")!;
  const second = await api("/workspaces", "POST", { name: "Separate inbox" });
  const secondBase = `/workspaces/${second.id}`;
  await api(secondBase, "PATCH", {
    business: "Other business",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${secondBase}/connection`, "PUT", { mode: "fake" });
  await api(`${secondBase}/fake/inbound`, "POST", {
    id: crypto.randomUUID(),
    name: "Gamma Customer",
    phone: "919876543213",
    body: "Other workspace only",
  });
  let gamma = "";
  await expect
    .poll(async () => {
      const cs = await api(`${secondBase}/conversations`);
      gamma = cs[0]?.id;
      return !!gamma;
    })
    .toBeTruthy();
  let holdList = false,
    holdHistory = false;
  let started = () => {},
    release = () => {};
  const hold = async (route: Route) => {
    const response = await route.fetch();
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    started();
    await gate;
    await route.fulfill({
      response,
      headers: { ...response.headers(), "x-inbox-test-stale": "1" },
    });
  };
  await page.route(`**/api/v1${base}/conversations?*`, async (route) => {
    if (!holdList) return route.continue();
    holdList = false;
    await hold(route);
  });
  await page.route(
    `**/api/v1${base}/conversations/${alpha.id}/messages?*`,
    async (route) => {
      if (!holdHistory) return route.continue();
      holdHistory = false;
      await hold(route);
    },
  );
  const startStale = async (kind: "list" | "history") => {
    const waiting = new Promise<void>((resolve) => {
      started = resolve;
    });
    if (kind === "list") holdList = true;
    else holdHistory = true;
    // An independent agent update triggers SSE/refetch without making the UI busy.
    await api(`${base}/conversations/${alpha.id}`, "PATCH", { read: true });
    await waiting;
  };
  const finishStale = async () => {
    const completed = page
      .waitForResponse((r) => r.headers()["x-inbox-test-stale"] === "1")
      .then((r) => r.finished());
    release();
    await completed;
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  };
  await page.goto("/");
  await page.getByRole("button", { name: /Alpha Customer/ }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "Alpha thread only",
  );
  await startStale("list");
  await conversationStatus(page, "Closed");
  await expect(
    page.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeVisible();
  await finishStale();
  await expect(
    page.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeVisible();
  await conversationStatus(page, "Open");
  await expect(
    page.getByRole("button", { name: /Alpha Customer/ }),
  ).toBeVisible();
  await startStale("history");
  await page.getByRole("button", { name: /Beta Customer/ }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "Beta thread only",
  );
  await finishStale();
  await expect(page.getByLabel("Message history")).not.toContainText(
    "Alpha thread only",
  );
  await startStale("list");
  await page.getByRole("tab", { name: /^Closed/ }).click();
  await expect(page.getByText("No chats assigned to you.")).toBeVisible();
  await finishStale();
  await expect(page.getByText("No chats assigned to you.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Alpha Customer|Beta Customer/ }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: /^Open/ }).click();
  await page.getByRole("button", { name: /Alpha Customer/ }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "Alpha thread only",
  );
  await startStale("history");
  await page
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  await page.getByRole("combobox", { name: "Switch workspace" }).click();
  await page
    .getByRole("option", { name: "Separate inbox", exact: true })
    .click();
  // Switching keeps the current screen, so go back to the inbox.
  await expect(page.getByText("Separate inbox workspace")).toBeVisible();
  await page.getByRole("button", { name: "Team Inbox", exact: true }).click();
  await page.getByRole("button", { name: /Gamma Customer/ }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "Other workspace only",
  );
  await finishStale();
  await expect(page.getByLabel("Message history")).not.toContainText(
    "Alpha thread only",
  );
  await page.route(`**/api/v1${secondBase}/conversations?*`, (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/problem+json",
      body: JSON.stringify({ detail: "Temporary inbox outage" }),
    }),
  );
  await api(`${secondBase}/conversations/${gamma}`, "PATCH", { read: true });
  await expect(
    page.getByRole("alert").filter({ hasText: "Temporary inbox outage" }),
  ).toBeVisible();
});
