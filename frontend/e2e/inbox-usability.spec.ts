import { createAccount } from "./account";
import { test, expect, type Page, type Locator } from "@playwright/test";

async function setup(page: Page, notes = 0) {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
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
  const account = {
    email: `usability-${crypto.randomUUID()}@example.test`,
    password: "Qa7-local-usability-test-password",
  };
  await createAccount(page.request, account.email, account.password);
  const workspace = await api("/workspaces", "POST", {
    name: "Inbox usability",
  });
  const base = `/workspaces/${workspace.id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  for (const [name, phone] of [
    ["Test Customer", "919876541234"],
    ["Another Customer", "919876541235"],
  ])
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name,
      phone,
      body: "Hello support",
    });
  await expect
    .poll(async () => (await api(`${base}/conversations`)).length)
    .toBe(2);
  const conversation = (await api(`${base}/conversations`)).find(
    (row: { name: string }) => row.name === "Test Customer",
  );
  const path = `${base}/conversations/${conversation.id}`;
  for (let i = 0; i < notes; i++)
    await api(`${path}/messages`, "POST", {
      body: `Earlier note ${i}: Check the delivery details and customer request before replying.`,
      note: true,
      client_key: crypto.randomUUID(),
    });
  await page.goto("/");
  await page.getByRole("button", { name: /Test Customer/ }).click();
  await expect(page.getByLabel("Reply message", { exact: true })).toBeVisible();
  await expect(page.locator(".bubble").first()).toBeVisible();
  return { api, base, path };
}

async function withinViewport(page: Page, element: Locator) {
  const box = await element.boundingBox();
  expect(box).not.toBeNull();
  const viewport = page.viewportSize()!;
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 1);
}

test("inbox dialogs fit short screens, keep actions visible and retain drafts", async ({
  page,
}) => {
  await setup(page, 12);
  const dialog = page.getByRole("dialog");
  for (const [width, height] of [
    [1440, 900],
    [844, 390],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await page
      .getByRole("button", { name: "More conversation actions", exact: true })
      .click();
    await page
      .getByRole("menuitem", { name: "Conversation history", exact: true })
      .click();
    await withinViewport(page, dialog);
    await withinViewport(
      page,
      dialog.getByRole("heading", { name: "Conversation history" }),
    );
    await withinViewport(
      page,
      dialog.getByRole("button", { name: "Close", exact: true }),
    );
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    if (width <= 720)
      await page.getByRole("button", { name: "Back to conversations" }).click();
    await page
      .getByRole("button", { name: "Simulate message", exact: true })
      .click();
    await withinViewport(page, dialog);
    await withinViewport(
      page,
      dialog.getByRole("button", { name: "Receive message" }),
    );
    await expect(page.getByRole("tooltip")).toHaveCount(0);
    await page.route("**/fake/inbound", (route) =>
      route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ detail: "Customer simulator unavailable" }),
      }),
    );
    await dialog.getByRole("button", { name: "Receive message" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "Customer simulator unavailable",
    );
    await withinViewport(page, dialog.getByRole("alert"));
    await withinViewport(
      page,
      dialog.getByRole("button", { name: "Receive message" }),
    );
    await page.unroute("**/fake/inbound");
    await page.screenshot({
      path: `test-results/inbox-dialog-error-${width}.png`,
    });
    await dialog.getByRole("button", { name: "Close", exact: true }).click();
    if (width <= 720)
      await page.getByRole("button", { name: /Test Customer/ }).click();
    await page
      .getByRole("button", { name: "Quick replies", exact: true })
      .click();
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    for (const label of [
      "Name the Quick Response",
      "Enter your Quick Response",
    ]) {
      const field = dialog.getByLabel(label, { exact: true });
      await field.focus();
      const bounds = await field.boundingBox();
      const scroll = await dialog
        .locator(".quick-response-fields")
        .boundingBox();
      expect(bounds!.x - scroll!.x).toBeGreaterThanOrEqual(3);
      expect(
        scroll!.x + scroll!.width - bounds!.x - bounds!.width,
      ).toBeGreaterThanOrEqual(3);
      await withinViewport(
        page,
        dialog.getByRole("button", { name: "Save", exact: true }),
      );
      await withinViewport(
        page,
        dialog.getByRole("button", { name: "Back", exact: true }),
      );
    }
    await page.screenshot({
      path: `test-results/inbox-create-compact-${width}.png`,
    });
    await page.keyboard.press("Escape");
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .getByRole("button", { name: "Quick replies", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await dialog
    .getByLabel("Name the Quick Response", { exact: true })
    .fill("Retained response");
  await dialog
    .getByLabel("Enter your Quick Response", { exact: true })
    .fill("Keep this unsaved text");
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Quick replies", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Resume draft", exact: true })
    .click();
  await expect(
    dialog.getByLabel("Enter your Quick Response", { exact: true }),
  ).toHaveValue("Keep this unsaved text");
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Resume draft", exact: true })
    .click();
  await expect(
    dialog.getByLabel("Name the Quick Response", { exact: true }),
  ).toHaveValue("Retained response");
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Discard draft", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Resume draft", exact: true }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const reply = page.getByLabel("Reply message", { exact: true });
  await reply.fill("My unsent customer reply");
  await page.getByRole("button", { name: "Private note", exact: true }).click();
  await page
    .getByLabel("Private note", { exact: true })
    .fill("My separate private note");
  await page
    .getByRole("button", { name: "Quick replies", exact: true })
    .click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(reply).toHaveValue("My unsent customer reply");
  await page.getByRole("button", { name: "Private note", exact: true }).click();
  await expect(page.getByLabel("Private note", { exact: true })).toHaveValue(
    "My separate private note",
  );
  await page.getByRole("button", { name: /Another Customer/ }).click();
  await expect(reply).toHaveValue("");
});

test("history preserves reading anchors and follows the latest message across resizes", async ({
  page,
}) => {
  const { api, base } = await setup(page, 60);
  const history = page.getByLabel("Message history");
  await expect(history.locator(".bubble")).toHaveCount(50);
  const atBottom = async () =>
    history.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  await expect.poll(atBottom).toBeLessThan(3);
  await history.evaluate((el) => {
    el.scrollTop = 0;
    el.dispatchEvent(new Event("scroll"));
  });
  const anchor = await history
    .locator("[data-timeline-id]")
    .first()
    .getAttribute("data-timeline-id");
  const anchorOffset = async () =>
    history
      .locator(`[data-timeline-id="${anchor}"]`)
      .evaluate(
        (el) =>
          el.getBoundingClientRect().top -
          el.closest(".message-timeline")!.getBoundingClientRect().top,
      );
  const before = await anchorOffset();
  await history.getByRole("button", { name: "Load earlier messages" }).click();
  await expect(history.locator(".bubble")).toHaveCount(61);
  await expect
    .poll(async () => Math.abs((await anchorOffset()) - before))
    .toBeLessThan(3);
  const incoming = `Latest customer message ${crypto.randomUUID()}`;
  await api(`${base}/fake/inbound`, "POST", {
    id: crypto.randomUUID(),
    name: "Test Customer",
    phone: "919876541234",
    body: incoming,
  });
  await expect(history).toContainText(incoming);
  await expect
    .poll(async () => Math.abs((await anchorOffset()) - before))
    .toBeLessThan(3);
  await expect(
    page.getByRole("button", { name: "Jump to latest" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Jump to latest" }).click();
  await expect.poll(atBottom).toBeLessThan(3);
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width, height });
    await expect.poll(atBottom).toBeLessThan(3);
    await withinViewport(
      page,
      page.getByRole("button", { name: "Send reply", exact: true }),
    );
    await page.screenshot({
      path: `test-results/inbox-history-pinned-${width}.png`,
    });
  }
});

test("expired replies guide template use and mobile actions remain accessible", async ({
  page,
}) => {
  const { base, path } = await setup(page);
  const matcher = (url: URL) =>
    url.pathname === `/api/v1${base}/conversations` ||
    url.pathname === `/api/v1${path}`;
  await page.route(matcher, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const body = await response.json();
    const expire = (row: object) => ({
      ...row,
      last_inbound: "2020-01-01T00:00:00Z",
    });
    await route.fulfill({
      response,
      json: Array.isArray(body) ? body.map(expire) : expire(body),
    });
  });
  await page.reload();
  await page.getByRole("button", { name: /Test Customer/ }).click();
  await page
    .getByLabel("Reply message", { exact: true })
    .fill("Free-form draft");
  await expect(
    page.getByRole("button", { name: "Send reply", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("status").filter({ hasText: "reply window has expired" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Choose a template" }).click();
  const picker = page.getByRole("dialog", { name: "Choose a template" });
  await picker.getByRole("button", { name: /order_update.*en_US/ }).click();
  await picker.getByLabel("Template value 1", { exact: true }).fill("Customer");
  await picker
    .getByLabel("Template value 2", { exact: true })
    .fill("Order 123");
  await expect(
    picker.getByRole("button", { name: "Send template" }),
  ).toBeEnabled();
  await picker.getByRole("button", { name: "Close" }).click();
  await expect(page.getByLabel("Reply message", { exact: true })).toHaveValue(
    "Free-form draft",
  );
  const templates = page.getByRole("button", {
    name: "Message templates",
    exact: true,
  });
  await page.getByRole("button", { name: "Private note", exact: true }).click();
  await page
    .getByLabel("Private note", { exact: true })
    .fill("Team-only update");
  await expect(
    page.getByRole("button", { name: "Add note", exact: true }),
  ).toBeEnabled();
  await templates.click();
  await expect(
    picker.getByLabel("Template value 1", { exact: true }),
  ).toHaveValue("Customer");
  await picker.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Private note", exact: true }).click();
  await expect(page.getByLabel("Private note", { exact: true })).toHaveValue(
    "Team-only update",
  );
  await templates.click();
  await expect(picker).toBeVisible();
  await picker.getByRole("button", { name: "Close" }).click();
  for (const [width, height] of [
    [844, 390],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await withinViewport(
      page,
      page.getByRole("button", { name: "Send reply", exact: true }),
    );
    if (width <= 720) {
      for (const name of [
        "Quick replies",
        "Message templates",
        "Add emoji",
        "Private note",
      ]) {
        const box = await page
          .getByRole("button", { name, exact: true })
          .boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }
      expect((await page.locator("main").boundingBox())!.x).toBe(0);
      await page
        .getByRole("button", { name: "Expand navigation", exact: true })
        .click();
      await expect(
        page.getByRole("navigation", { name: "Main navigation" }),
      ).toBeVisible();
      await page
        .getByRole("button", { name: "Close navigation", exact: true })
        .click({ position: { x: width - 10, y: 100 } });
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: `test-results/inbox-template-mobile-${width}.png`,
    });
  }
});

test("Enter sends one reply or note and Shift+Enter adds a line", async ({
  page,
}) => {
  await setup(page, 1);
  let posts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/messages"))
      posts++;
  });
  const reply = page.getByLabel("Reply message", { exact: true });
  // The inbox alone uses WhatsApp green for its primary action.
  await expect(page.getByRole("button", { name: "Send reply" })).toHaveCSS(
    "background-color",
    "rgb(15, 122, 95)",
  );
  await reply.press("Enter");
  await reply.fill("First line");
  await reply.press("Shift+Enter");
  await reply.pressSequentially("second line");
  await expect(reply).toHaveValue("First line\nsecond line");
  expect(posts).toBe(0);
  await reply.press("Enter");
  await reply.press("Enter");
  await expect(reply).toHaveValue("");
  expect(posts).toBe(1);
  await page.getByRole("button", { name: "Private note" }).click();
  const note = page.getByRole("textbox", { name: "Private note", exact: true });
  await note.fill("Internal note");
  await note.press("Enter");
  await expect(note).toHaveValue("");
  expect(posts).toBe(2);
});
