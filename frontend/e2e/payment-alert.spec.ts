import { test, expect } from "@playwright/test";
import { createAccount, mailTo } from "./account";
import { verifyEmailPreview } from "./email-preview";

const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;

test("a payment block reaches admins until it is fixed", async ({
  page,
  browser,
}) => {
  const email = `payment-${crypto.randomUUID()}@example.test`;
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
  await createAccount(page.request, email, "Qa7-local-payment-test-password");
  const { id } = await api("/workspaces", "POST", { name: "Payment shop" });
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
  const alert = page
    .getByRole("alert")
    .filter({ hasText: "Meta is blocking your messages" });
  const box = page.getByRole("textbox", { name: "Reply message" });
  await expect(box).toBeVisible();
  await expect(alert).toBeHidden();
  await box.fill("[payment] Your order is ready");
  await box.press("Enter");

  await expect(alert).toBeVisible();
  await expect(
    page.getByText(
      "Meta blocked this message because of a payment problem. · Fix the payment in Meta, then send it again",
    ),
  ).toBeVisible();
  const link = alert.getByRole("link", { name: "Fix in Meta" });
  await expect(link).toHaveAttribute(
    "href",
    "https://business.facebook.com/billing_hub/accounts/",
  );
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(box).toBeInViewport();
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/app-desktop.png` });

  // It leaves in the background, so the sign-up email may still be the newest.
  const mail = await mailTo(
    page.request,
    email,
    "Meta is blocking messages for Payment shop",
  );
  await verifyEmailPreview(
    browser,
    mail.HTML,
    "Fix in Meta",
    "https://business.facebook.com/billing_hub/accounts/",
  );

  // An open chat on a phone keeps its reply box on the screen.
  await page.setViewportSize({ width: 390, height: 700 });
  await expect(alert).toBeVisible();
  await expect(box).toBeInViewport();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/app-phone.png` });

  // Other screens show it too, and it ends when an admin says so.
  await page.setViewportSize({ width: 1280, height: 720 });
  const number = new URL(page.url()).pathname.split("/")[2];
  await page.goto(`/w/${number}/settings/business`);
  await expect(alert).toBeVisible();
  await alert.getByRole("button", { name: "I’ve fixed it" }).click();
  await expect(alert).toBeHidden();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(alert).toBeHidden();
});
