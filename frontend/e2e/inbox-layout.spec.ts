import { createAccount } from "./account";
import { assignAgent, conversationStatus, showChats } from "./chat-controls";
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
    password: "Qa7-local-inbox-layout-password",
  };
  await createAccount(page.request, credentials.email, credentials.password);
  const user = await api("/auth/session");
  const workspace = await api("/workspaces", "POST", { name: "Acme Support" });
  const base = `/workspaces/${workspace.id}`;
  await api(base, "PATCH", {
    business: "Acme Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  // Keep new chats unassigned so this test decides who owns which.
  const [team] = await api(`${base}/teams`);
  await api(`${base}/teams/${team.id}/routing`, "PUT", { mode: "disabled" });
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
  for (let index = 0; index < 2; index++) {
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name: "Priya Menon",
      phone: "919876543211",
      body: "Just following up on my question.",
    });
  }
  await expect
    .poll(
      async () =>
        (await api(`${base}/conversations`)).find(
          (row: { name: string }) => row.name === "Priya Menon",
        )?.unread,
    )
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
  await expect(
    page.getByRole("combobox", { name: "Filter assignment" }),
  ).toHaveText("Mine");
  await expect(
    page.getByRole("button", { name: /Aarav Sharma/ }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /Priya Menon/ })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "2 unassigned chats", exact: true }),
  ).toBeVisible();
  await showChats(page, "Everyone");
  await expect(page.locator("#conversation-search")).toBeHidden();
  await page.getByRole("button", { name: "Search chats", exact: true }).click();
  await page.getByLabel("Search conversations", { exact: true }).fill("Priya");
  await expect(page.getByRole("button", { name: /Aarav Sharma/ })).toHaveCount(
    0,
  );
  await expect(page.getByRole("button", { name: /Priya Menon/ })).toBeVisible();
  await page.getByRole("button", { name: "Search chats", exact: true }).click();
  const priya = page.getByRole("button", { name: /Priya Menon/ });
  await expect(priya.locator(".conversation-unread")).toHaveText("3");
  await expect(priya.locator(".conversation-unread")).toHaveAttribute(
    "aria-label",
    "3 unread messages",
  );
  // Tabs and the menu show true totals.
  await expect(page.getByRole("tab", { name: /^All/ })).toHaveText("All3");
  await expect(page.getByRole("tab", { name: /^Unread/ })).toHaveText(
    /^Unread[23]$/,
  );
  await expect(page.locator(".sidebar .count-badge")).toBeVisible();
  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.locator(".sidebar .count-badge")).toBeVisible();
  await page.getByRole("button", { name: "Team Inbox", exact: true }).click();
  await showChats(page, "Everyone");
  await page.getByRole("tab", { name: /^Unread/ }).click();
  await expect(priya).toBeVisible();
  await page.screenshot({
    path: "test-results/inbox-unread-badges.png",
    fullPage: true,
    animations: "disabled",
  });
  await priya.click();
  await expect(
    page
      .locator(".thread-header")
      .getByRole("heading", { name: "Priya Menon", exact: true }),
  ).toBeVisible();
  await expect(priya).toHaveCount(0);
  await expect(priya.locator(".conversation-unread")).toHaveCount(0);
  await page.getByRole("tab", { name: /^All/ }).click();
  await expect(priya.locator(".conversation-unread")).toHaveCount(0);
  const rowNames = page.locator(".conversation-row .conversation-name");
  await expect(rowNames).toHaveText([
    "Aarav Sharma",
    "Priya Menon",
    "Rahul Patel",
  ]);

  await priya.click();
  await assignAgent(page, "You");
  await expect(rowNames).toHaveText([
    "Aarav Sharma",
    "Priya Menon",
    "Rahul Patel",
  ]);
  await page.getByRole("button", { name: /Aarav Sharma/ }).click();
  await expect(page.getByRole("button", { name: /Aarav Sharma/ })).toHaveClass(
    /active/,
  );
  await expect(priya).not.toHaveClass(/active/);
  const header = page.locator(".thread-header");
  expect((await header.boundingBox())!.height).toBeLessThanOrEqual(60);
  await expect(page.getByLabel(/^Reply window: \d{2}:\d{2}$/)).toBeVisible();
  await expect(page.locator(".thread-tools")).toHaveCount(0);
  await header
    .getByRole("button", { name: "Contact details", exact: true })
    .click();
  await expect(page.locator(".contact-panel")).toBeHidden();
  await header
    .getByRole("button", { name: "Contact details", exact: true })
    .click();
  await expect(page.locator(".contact-panel")).toBeVisible();
  await header
    .getByRole("button", { name: "More conversation actions", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Contact details", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Contact details", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await header
    .getByRole("button", { name: "More conversation actions", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name: "Conversation history", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Conversation history", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  const reply = page.getByLabel("Reply message", { exact: true });
  await reply.fill("Thanks");
  await page.getByRole("button", { name: "Add emoji", exact: true }).click();
  // Every emoji is offered, and can be found by name.
  await page.getByPlaceholder("Search emoji").fill("thumbs up");
  await page.locator('[data-epr-category="search"] button').first().click();
  await expect(page.getByLabel("Reply message", { exact: true })).toHaveValue(
    /👍/,
  );
  await expect(reply).toHaveValue("Thanks👍");
  await reply.fill("");
  await reply.press("/");
  await expect(
    page.getByRole("listbox", { name: "Quick replies and templates" }),
  ).toBeVisible();
  await expect(reply).toHaveValue("/");
  await reply.press("Escape");
  await reply.fill("");
  await page
    .getByRole("button", { name: "Message templates", exact: true })
    .click();
  await expect(
    page.getByRole("searchbox", { name: "Search approved templates" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".composer-hint")).toHaveCount(0);
  const mode = page.getByRole("group", { name: "Message type" });
  await expect(mode.getByRole("button", { name: "Reply" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    mode.getByRole("button", { name: "Private note" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Send reply", exact: true }),
  ).toHaveText("Send reply");
  await page.route(`**/api/v1${path}`, (route) => {
    if (
      route.request().method() === "PATCH" &&
      route.request().postDataJSON().status
    )
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Status unavailable" }),
      });
    return route.continue();
  });
  await conversationStatus(page, "Closed");
  await expect(
    header.getByRole("button", { name: "Resolve", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("alert").filter({ hasText: "Status unavailable" }),
  ).toBeVisible();
  await page.unroute(`**/api/v1${path}`);
  await page.getByRole("button", { name: "Dismiss error" }).click();
  await conversationStatus(page, "Closed");
  await expect(
    header.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeVisible();
  await conversationStatus(page, "Open");

  await api(`${base}/fake/inbound`, "POST", {
    id: crypto.randomUUID(),
    name: "Priya Menon",
    phone: "919876543211",
    body: "Fresh customer reply",
  });
  await expect(rowNames).toHaveText([
    "Priya Menon",
    "Aarav Sharma",
    "Rahul Patel",
  ]);
  await api(`${path}/messages`, "POST", {
    body: "New agent reply",
    client_key: crypto.randomUUID(),
  });
  await expect(rowNames).toHaveText([
    "Aarav Sharma",
    "Priya Menon",
    "Rahul Patel",
  ]);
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
  await assignAgent(page, "Unassigned");
  await expect(
    page.getByRole("alert").filter({ hasText: "Assignment unavailable" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Manage assignment", exact: true })
    .click();
  await expect(page.getByRole("combobox", { name: "Assign agent" })).toHaveText(
    "You",
  );
  await page.keyboard.press("Escape");
  await expect(history.locator(".timeline-activity")).toHaveCount(eventsBefore);
  await page.unroute(`**/api/v1${path}`);
  await page.getByRole("button", { name: "Dismiss error" }).click();
  await assignAgent(page, "Unassigned");
  await expect(
    history
      .locator(".timeline-activity")
      .filter({ hasText: "Conversation unassigned from" }),
  ).toBeVisible();
  await assignAgent(page, "You");
  for (const width of [1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const inbox = await page
      .getByRole("region", { name: "Shared inbox" })
      .boundingBox();
    // An open chat hides the top bar on phones.
    expect(inbox!.y).toBe(width <= 720 ? 0 : 64);
    expect(Math.round(inbox!.y + inbox!.height)).toBe(900);
    const composer = await page.locator(".message-composer").boundingBox();
    expect(composer!.y + composer!.height).toBeLessThanOrEqual(900);
    expect(composer!.height).toBeGreaterThan(90);
    expect(composer!.height).toBeLessThanOrEqual(200);
    if (width <= 720) {
      // Phones keep the other tools in the sheet that this opens.
      await expect(page.locator(".composer-actions button")).toHaveCount(1);
      await expect(
        page.getByRole("button", { name: "Add to message", exact: true }),
      ).toBeVisible();
      // Phones keep assignment in the More sheet.
      await expect(
        page.getByRole("button", { name: "Manage assignment", exact: true }),
      ).toHaveCount(0);
      const more = await page
        .getByRole("button", { name: "More conversation actions", exact: true })
        .boundingBox();
      expect(more!.width).toBeGreaterThanOrEqual(44);
      expect(more!.height).toBeGreaterThanOrEqual(44);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    if (width >= 1280) {
      await expect(
        page
          .locator(".contact-panel")
          .getByText(
            "Customer asked for an update. Check with the delivery team before replying.",
            { exact: true },
          ),
      ).toBeVisible();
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
        page.getByRole("dialog").getByRole("button", { name: "+ Add tag" }),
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
