import { test, expect } from "@playwright/test";

test("inbox fills the workspace and keeps assignment activity visible across layouts", async ({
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
    const body = await response.text();
    return body ? JSON.parse(body) : undefined;
  };
  const credentials = {
    email: `layout-${Date.now()}@example.test`,
    password: "local-inbox-layout-password",
  };
  await api("/auth/signup", "POST", credentials);
  await api("/auth/login", "POST", credentials);
  const user = await api("/auth/session");
  const workspace = await api("/workspaces", "POST", { name: "Acme Support" });
  const base = `/workspaces/${workspace.id}`;
  await api(base, "PATCH", {
    business: "Acme Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  for (const [index, name] of [
    "Aarav Sharma",
    "Priya Menon",
    "Rahul Patel",
  ].entries()) {
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name,
      phone: `91987654321${index}`,
      body: index
        ? "Thanks! Could you share a little more information?"
        : "Hi, could you help me with the delivery of my order?",
    });
  }
  let conversation = "";
  await expect
    .poll(async () => {
      const rows = await api(`${base}/conversations`);
      conversation = rows.find(
        (row: { name: string }) => row.name === "Aarav Sharma",
      )?.id;
      return rows.length;
    })
    .toBe(3);
  const path = `${base}/conversations/${conversation}`;
  await api(path, "PATCH", {
    assigned_to: user.id,
    tags: ["Order enquiry", "Priority"],
  });
  await api(`${path}/messages`, "POST", {
    body: "Customer asked for an update. Check with the delivery team before replying.",
    note: true,
    client_key: crypto.randomUUID(),
  });
  await api(`${path}/messages`, "POST", {
    body: "Hi Aarav! I’ll check the delivery status and get back to you shortly.",
    client_key: crypto.randomUUID(),
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: /Aarav Sharma/ }).click();
  const history = page.getByLabel("Message history");
  await expect(history.locator(".timeline-activity")).toContainText([
    `Conversation assigned to ${credentials.email}`,
  ]);
  const eventsBefore = await history.locator(".timeline-activity").count();
  await page.route(`**/api/v1${path}`, (route) => {
    if (
      route.request().method() === "PATCH" &&
      Object.hasOwn(route.request().postDataJSON(), "assigned_to")
    )
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Assignment unavailable" }),
      });
    return route.continue();
  });
  await page.getByRole("combobox", { name: "Assign agent" }).click();
  await page.getByRole("option", { name: "Unassigned", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Assignment unavailable" }),
  ).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Assign agent" })).toHaveText(
    "You",
  );
  await expect(history.locator(".timeline-activity")).toHaveCount(eventsBefore);
  await page.unroute(`**/api/v1${path}`);
  await page.getByRole("button", { name: "Dismiss error" }).click();
  await page.getByRole("combobox", { name: "Assign agent" }).click();
  await page.getByRole("option", { name: "Unassigned", exact: true }).click();
  await expect(
    history
      .locator(".timeline-activity")
      .filter({ hasText: "Conversation unassigned from" }),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Assign agent" }).click();
  await page.getByRole("option", { name: "You", exact: true }).click();
  for (const width of [1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const inbox = await page
      .getByRole("region", { name: "Shared inbox" })
      .boundingBox();
    expect(inbox!.y).toBe(width <= 720 ? 56 : 64);
    expect(Math.round(inbox!.y + inbox!.height)).toBe(900);
    const composer = await page.locator(".message-composer").boundingBox();
    expect(composer!.y + composer!.height).toBeLessThanOrEqual(900);
    expect(composer!.height).toBeGreaterThan(150);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    if (width >= 1280) {
      await expect(page.locator(".contact-panel")).toBeVisible();
      await expect(page.locator(".thread-list")).toBeVisible();
      await expect(
        page
          .locator(".contact-panel")
          .getByText("Private notes", { exact: true }),
      ).toBeVisible();
    } else {
      await page
        .getByRole("button", { name: "Contact details", exact: true })
        .click();
      await expect(
        page.getByRole("dialog").getByText("Private notes", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("dialog").getByLabel("Add tag"),
      ).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await history.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await page.screenshot({
      path: `test-results/inbox-redesign-${width}.png`,
      fullPage: true,
      animations: "disabled",
    });
  }
});
