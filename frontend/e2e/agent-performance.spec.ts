import { createAccount } from "./account";
import { expect, test } from "@playwright/test";

test("agent performance filters and focused activity sampling", async ({
  page,
}) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  async function api(path: string, method = "GET", data?: unknown) {
    const response = await page.request.fetch(`/api/v1${path}`, {
      method,
      headers: { Origin: origin, "X-CSRF": "1" },
      data,
    });
    expect(response.ok(), `${method} ${path}`).toBeTruthy();
    const body = await response.text();
    return body ? JSON.parse(body) : undefined;
  }

  const credentials = {
    email: `report-${Date.now()}@example.test`,
    password: "Qa7-local-reports-test-password",
  };
  await createAccount(page.request, credentials.email, credentials.password);
  const owner = await api("/auth/session");
  const workspace = await api("/workspaces", "POST", {
    name: "Support metrics",
  });
  const base = `/workspaces/${workspace.id}`;
  await api(base, "PATCH", { timezone: "Asia/Kolkata" });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  await api(`${base}/fake/inbound`, "POST", {
    id: crypto.randomUUID(),
    name: "Reporting customer",
    phone: "919876543281",
    body: "Can you help?",
  });
  let conversation = "";
  await expect
    .poll(async () => {
      conversation = (await api(`${base}/conversations`))[0]?.id;
      return Boolean(conversation);
    })
    .toBe(true);
  const path = `${base}/conversations/${conversation}`;
  await api(path, "PATCH", { assigned_to: owner.id });

  await page.addInitScript(() => {
    Object.defineProperty(document, "hasFocus", { value: () => true });
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
  });
  const samples: { pause: boolean; number: number }[] = [];
  await page.route(`**/api/v1${path}/activity`, async (route) => {
    samples.push(route.request().postDataJSON());
    await route.fulfill({ status: 204 });
  });
  await page.clock.install();
  await page.goto("/");
  await page.getByRole("button", { name: /Reporting customer/ }).click();
  await expect(page.getByText(/Active chat time is estimated/)).toHaveCount(0);
  await expect.poll(() => samples.length).toBe(1);
  await page.clock.runFor(15_500);
  await expect.poll(() => samples.length).toBe(2);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      value: "hidden",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => samples.at(-1)?.pause).toBe(true);
  await page.clock.runFor(15_000);
  expect(samples).toHaveLength(3);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => samples.length).toBe(4);
  await page.clock.runFor(32_000);
  await expect.poll(() => samples.at(-1)?.pause).toBe(true);
  const idleCount = samples.length;
  await page.clock.runFor(20_000);
  expect(samples).toHaveLength(idleCount);

  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Team performance" }),
  ).toBeVisible();
  await expect(page.getByText("Simulator data")).toBeVisible();
  await expect(page.getByText(/Asia\/Kolkata.*Reporting began/)).toBeVisible();
  const row = page.getByRole("row", { name: new RegExp(credentials.email) });
  await expect(
    page.getByRole("button", { name: "Show all metrics" }),
  ).toHaveCount(0);
  await expect(row.getByRole("cell").nth(0)).toHaveText("1");
  await expect(row.getByRole("cell").nth(2)).toHaveText("—");
  const totals = page.getByRole("group", { name: "Totals" });
  await expect(totals).toContainText("Waiting for a reply now1");
  await expect(row.getByRole("cell").nth(3)).toHaveText("0");
  await page
    .getByRole("button", { name: "Missed replies", exact: true })
    .click();
  await expect(
    page.getByRole("columnheader", { name: "Missed replies", exact: true }),
  ).toHaveAttribute("aria-sort", "descending");
  await page.getByRole("button", { name: "Custom", exact: true }).click();
  await page.getByRole("combobox", { name: "Team" }).click();
  await page.getByRole("option", { name: "Default team", exact: true }).click();
  await expect(page.getByText("Refreshing report…")).toHaveCount(0);
  await page.getByLabel("From", { exact: true }).fill("2025-01-01");
  await page.getByLabel("Through", { exact: true }).fill("2025-01-01");
  let finishRefresh: () => void = () => {};
  const pendingRefresh = new Promise<void>((done) => {
    finishRefresh = done;
  });
  await page.route(
    /\/reports\/agent-performance\?/,
    async (route) => {
      await pendingRefresh;
      await route.continue();
    },
    { times: 1 },
  );
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("Refreshing report…")).toBeVisible();
  // The previous rows stay up while the new range loads.
  await expect(row).toBeVisible();
  finishRefresh();
  await expect(row.getByRole("cell").nth(3)).toHaveText("0");
  await expect(row.getByRole("cell").nth(0)).toHaveText("1");
});
