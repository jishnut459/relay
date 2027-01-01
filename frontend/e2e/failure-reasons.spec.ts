import { test, expect } from "@playwright/test";
import { createAccount } from "./account";

const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;

test("a failed message says why and what to do", async ({ page }) => {
  const api = async (path: string, method = "GET", data?: unknown) => {
    const response = await page.request.fetch(`/api/v1${path}`, {
      method,
      data,
      headers: { Origin: origin, "X-CSRF": "1" },
    });
    expect(response.ok(), `${method} ${path}`).toBeTruthy();
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  };
  await createAccount(
    page.request,
    `reasons-${crypto.randomUUID()}@example.test`,
    "Qa7-local-reasons-test-password",
  );
  const { id } = await api("/workspaces", "POST", { name: "Reason shop" });
  const base = `/workspaces/${id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  await api(`${base}/fake/inbound`, "POST", {
    id: crypto.randomUUID(),
    name: "Test Customer",
    phone: "919876541234",
    body: "Hello support",
  });
  await expect
    .poll(async () => (await api(`${base}/conversations`)).length)
    .toBe(1);

  await page.goto("/");
  await page.getByRole("button", { name: /Test Customer/ }).click();
  const box = page.getByRole("textbox", { name: "Reply message" });
  const send = async (body: string) => {
    await box.fill(body);
    await box.press("Enter");
  };

  // The whole line is matched, so advice given twice would fail here.
  await send("[fail:131026] Your order is ready");
  await expect(
    page.getByText(
      "WhatsApp could not deliver this. The number may not be on WhatsApp, or the customer's app may be out of date. Contact them another way.",
      { exact: true },
    ),
  ).toBeVisible();

  await send("[fail:999999] Your order is ready");
  await expect(
    page.getByText(
      "Meta returned HTTP 400 (code 999999) · Send a new reply to try again",
      { exact: true },
    ),
  ).toBeVisible();

  await send("[fail:131047] Your order is ready");
  await expect(
    page.getByText("Choose a template to send instead."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Choose another template" }),
  ).toBeVisible();
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/reasons.png` });
});
