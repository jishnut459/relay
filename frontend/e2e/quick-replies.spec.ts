import { createAccount } from "./account";
import { freshAuthWindow } from "./auth-window";
import { openTool } from "./chat-controls";
import { test, expect } from "@playwright/test";

freshAuthWindow();

test("WATI quick replies are managed in the inbox and inserted as editable drafts", async ({
  page,
}) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const api = async (path: string, method = "GET", data?: unknown) => {
    const res = await page.request.fetch(`/api/v1${path}`, {
      method,
      headers: { Origin: origin, "X-CSRF": "1" },
      data,
    });
    expect(res.ok()).toBeTruthy();
    const text = await res.text();
    return text ? JSON.parse(text) : undefined;
  };
  const credentials = {
    email: `quick-${Date.now()}@example.test`,
    password: "Qa7-quick-replies-test-password",
  };
  await createAccount(page.request, credentials.email, credentials.password);
  const workspace = await api("/workspaces", "POST", {
    name: "Quick response shop",
  });
  const base = `/workspaces/${workspace.id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  for (const [name, phone] of [
    ["Aarav", "919876543211"],
    ["Priya", "919876543212"],
  ]) {
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name,
      phone,
      body: "Hello support",
    });
  }
  await expect
    .poll(async () => (await api(`${base}/conversations`)).length)
    .toBe(2);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: /Aarav/ }).click();
  const reply = page.getByLabel("Reply message", { exact: true });
  const openLibrary = () => openTool(page, "Quick replies");
  await reply.fill("/");
  await page
    .getByRole("button", { name: "Create a quick response", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await dialog
    .getByLabel("Name the Quick Response", { exact: true })
    .fill("welcome");
  await dialog
    .getByLabel("Enter your Quick Response", { exact: true })
    .fill("Hello {{name}}, how can we help?");
  await page.screenshot({
    path: "test-results/quick-response-create.png",
    fullPage: true,
  });
  await page.route(`**/api/v1${base}/quick-replies`, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ detail: "Saved response unavailable" }),
        })
      : route.continue(),
  );
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText(
    "Saved response unavailable",
  );
  await expect(
    dialog.getByLabel("Enter your Quick Response", { exact: true }),
  ).toHaveValue("Hello {{name}}, how can we help?");
  await page.unroute(`**/api/v1${base}/quick-replies`);
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByText("welcome", { exact: true })).toBeVisible();
  await expect(reply).toHaveValue("/"); // Saving a response must never submit or clear the outer message form.
  await dialog
    .getByRole("button", { name: "Edit welcome", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Back", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Resume draft", exact: true }),
  ).toHaveCount(0);
  await dialog
    .getByRole("button", { name: "Duplicate welcome", exact: true })
    .click();
  await dialog
    .getByLabel("Name the Quick Response", { exact: true })
    .fill("delivery");
  await dialog
    .getByLabel("Enter your Quick Response", { exact: true })
    .fill("Delivery usually takes 3–5 days.");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "Use delivery", exact: true }),
  ).toBeVisible();
  const sort = dialog.getByRole("combobox", { name: "Sort quick responses" });
  await sort.click();
  await page.getByRole("option", { name: "Name", exact: true }).click();
  await expect(sort).toHaveText("Name");
  await sort.click();
  await page.getByRole("option", { name: "Most Used", exact: true }).click();
  await expect(sort).toHaveText("Most Used");
  const controlBounds = await Promise.all(
    [
      sort,
      dialog.getByLabel("Search quick responses"),
      dialog.getByRole("button", { name: "Create", exact: true }),
    ].map((control) => control.boundingBox()),
  );
  expect(new Set(controlBounds.map((bounds) => bounds!.height)).size).toBe(1);
  const closeBounds = await dialog
    .getByRole("button", { name: "Close", exact: true })
    .boundingBox();
  expect(
    Math.abs(
      closeBounds!.y +
        closeBounds!.height / 2 -
        (await dialog.getByRole("heading").boundingBox())!.y -
        (await dialog.getByRole("heading").boundingBox())!.height / 2,
    ),
  ).toBeLessThan(1);
  expect(controlBounds[0]!.y).toBeGreaterThan(
    closeBounds!.y + closeBounds!.height,
  );
  await page.screenshot({
    path: "test-results/quick-response-library.png",
    fullPage: true,
  });
  await dialog.getByLabel("Search quick responses").fill("welcome");
  await expect(
    dialog.getByRole("button", { name: "Use delivery", exact: true }),
  ).toHaveCount(0);
  await dialog.getByLabel("Search quick responses").fill("");
  await dialog
    .getByRole("button", { name: "Edit delivery", exact: true })
    .click();
  await dialog
    .getByLabel("Enter your Quick Response", { exact: true })
    .fill("Delivery takes 2–4 days.");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(
    dialog.getByText("Delivery takes 2–4 days.", { exact: true }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Create", exact: true }).click();
  await dialog
    .getByLabel("Name the Quick Response", { exact: true })
    .fill("brochure");
  await dialog
    .getByLabel("Quick response attachment", { exact: true })
    .setInputFiles({
      name: "brochure.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n%%EOF"),
    });
  await expect(
    dialog.getByRole("link", { name: "View document" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Use brochure", exact: true })
    .click();
  await expect(
    page.getByText("Attachment ready", { exact: false }),
  ).toBeVisible();
  await expect(reply).toHaveValue("");
  await page.getByRole("button", { name: "× Remove", exact: true }).click();
  await openLibrary();
  await dialog
    .getByRole("button", { name: "Delete brochure", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Delete response", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Use brochure", exact: true }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await reply.fill("Before /wel after");
  await reply.evaluate((el: HTMLTextAreaElement) => {
    el.setSelectionRange(11, 11);
  });
  await reply.press("ArrowLeft");
  await reply.press("ArrowRight");
  const list = page.getByRole("listbox", { name: "Quick replies" });
  await expect(list.getByRole("option")).toHaveCount(1);
  await page.screenshot({
    path: "test-results/quick-response-slash.png",
    fullPage: true,
  });
  await reply.press("Enter");
  await expect(reply).toHaveValue("Before Hello Aarav, how can we help? after");
  await expect(reply).toBeEditable();
  await expect(reply).toBeFocused();
  await expect(page.getByLabel("Message history")).not.toContainText(
    "Before Hello Aarav, how can we help? after",
  );
  await reply.fill("Edited quick reply");
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "Edited quick reply",
  );
  await reply.fill("/");
  // Two quick replies, then the simulator's three templates.
  await expect(list.getByRole("option")).toHaveCount(5);
  await reply.press("ArrowDown");
  await expect(reply).toHaveAttribute("aria-activedescendant", "quick-reply-1");
  await reply.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(reply).toHaveValue("/");
  await reply.fill("/unmatched");
  await expect(list).toContainText("No quick replies match your search");
  await reply.press("Escape");
  await reply.fill("");
  await page.getByRole("button", { name: "Priya", exact: false }).click();
  await reply.fill("/welcome");
  await list.getByRole("option").click();
  await expect(reply).toHaveValue("Hello Priya, how can we help?");
  await page.reload();
  await page.getByRole("button", { name: /Aarav/ }).click();
  await openLibrary();
  await expect(dialog.getByText("welcome", { exact: true })).toBeVisible();
  await dialog
    .getByRole("button", { name: "Delete delivery", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Delete response", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Use delivery", exact: true }),
  ).toHaveCount(0);
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const bounds = await dialog.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    if (width <= 600) {
      const searchBounds = await dialog
        .getByLabel("Search quick responses")
        .boundingBox();
      expect(searchBounds!.width).toBeGreaterThan(150);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: `test-results/quick-response-library-${width}.png`,
      fullPage: true,
    });
  }
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  const sendBounds = await page
    .getByRole("button", { name: "Send reply", exact: true })
    .boundingBox();
  expect(sendBounds!.x + sendBounds!.width).toBeLessThanOrEqual(320);
  for (let index = 0; index < 7; index++) {
    await api(`${base}/quick-replies`, "POST", {
      name: `Response ${index} with a longer name`,
      body: "Hello {{name}}, this is a longer preview to check that suggestions stay inside the composer.",
      media_id: "",
    });
  }
  // Reopening refreshes the workspace library before exercising its slash list.
  await openLibrary();
  await expect(dialog.getByRole("button", { name: /^Use / })).toHaveCount(8);
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await reply.fill("");
    await reply.fill("/");
    await expect(list.getByRole("option")).toHaveCount(11);
    const listBounds = await list.boundingBox();
    const inputBounds = await reply.boundingBox();
    // On phones the list also covers the width of "+" and Send.
    const across =
      width <= 720
        ? await page.locator(".composer-box").boundingBox()
        : inputBounds;
    expect(listBounds!.x).toBeGreaterThanOrEqual(0);
    expect(listBounds!.x + listBounds!.width).toBeLessThanOrEqual(width);
    expect(listBounds!.width).toBeCloseTo(across!.width, 0);
    expect(listBounds!.y + listBounds!.height).toBeLessThan(inputBounds!.y);
    const firstOption = list.getByRole("option").first();
    const rowBounds = await firstOption.boundingBox();
    // Phones and tablets give each option a 44 px touch.
    expect(rowBounds!.height).toBe(width <= 1000 ? 44 : 40);
    // Highlight covers the row up to the list border, without white side gutters.
    expect(rowBounds!.x - listBounds!.x).toBeLessThanOrEqual(1);
    expect(rowBounds!.width).toBeCloseTo(
      await list.evaluate((el) => el.clientWidth),
      0,
    );
    const hoveredOption = list.getByRole("option").nth(1);
    await hoveredOption.hover();
    await expect(hoveredOption).toHaveAttribute("aria-selected", "true");
    await expect(firstOption).toHaveAttribute("aria-selected", "false");
    await reply.press("Enter");
    await expect(reply).toHaveValue(/Hello Aarav, this is a longer preview/);
    await reply.fill("/");
    expect(
      await list.evaluate((el) => el.scrollHeight > el.clientHeight),
    ).toBeTruthy();
    expect(
      await list.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBeTruthy();
    await reply.press("ArrowUp");
    await expect(reply).toHaveAttribute(
      "aria-activedescendant",
      "quick-reply-10",
    );
    await expect(list.getByRole("option").last()).toBeInViewport();
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `test-results/quick-response-slash-${width}.png`,
      fullPage: true,
    });
    await reply.press("Escape");
    await expect(list).toHaveCount(0);
  }
});
