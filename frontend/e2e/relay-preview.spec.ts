import { expect, test, type Page } from "@playwright/test";

test.skip(
  !process.env.E2E_RELAY_PREVIEW,
  "Requires the standalone Next.js development server",
);

const screenshotDirectory = process.env.RELAY_PREVIEW_SCREENSHOTS;

async function capture(page: Page, name: string) {
  if (screenshotDirectory) {
    await page.screenshot({
      path: screenshotDirectory + "/" + name + ".png",
      fullPage: true,
      animations: "disabled",
    });
  }
}

test("desktop workspace supports keyboard navigation, filtering and local messages", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    if (["fetch", "xhr"].includes(request.resourceType()))
      apiRequests.push(request.url());
  });
  await page.goto("/preview/inbox");
  await expect(page.getByRole("heading", { name: "Maya Patel" })).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Customer overview" }),
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await capture(page, "relay-desktop");
  await expect(
    page.getByRole("button", { name: "Contacts (unavailable in preview)" }),
  ).toBeDisabled();

  await page.emulateMedia({ forcedColors: "active" });
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Switch workspace" }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  const collapse = page.getByRole("button", { name: "Collapse navigation" });
  await expect(collapse).toBeFocused();
  await expect(collapse).toHaveCSS("outline-style", "solid");
  await page.emulateMedia({ forcedColors: "none" });
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Expand navigation" }),
  ).toBeFocused();

  for (const name of ["Inbox help", "Workspace updates", "Switch workspace"]) {
    const opener = page.getByRole("button", { name });
    await opener.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await expect(page.getByRole("button", { name: "Close" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  }

  const search = page.getByRole("searchbox", { name: "Search conversations" });
  await search.fill("missing conversation");
  await expect(page.getByText("No conversations found.")).toBeVisible();
  await search.fill("");
  await page
    .getByRole("group", { name: "Conversation filters" })
    .getByRole("button", { name: /^Unread/ })
    .click();
  await expect(page.getByRole("button", { name: /Maya Patel/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Leo Chen/ }).click();
  await expect(page.getByRole("heading", { name: "Leo Chen" })).toBeFocused();
  await page.getByRole("button", { name: "Assigned to me" }).click();
  await expect(page.getByRole("button", { name: /Leo Chen/ })).toHaveCount(0);
  await page.getByRole("combobox", { name: "Assigned to" }).selectOption("sam");
  const leo = page.getByRole("button", { name: /Leo Chen/ });
  await expect(leo).toBeVisible();
  await expect(page.getByRole("button", { name: "Send reply" })).toBeDisabled();
  await page
    .getByRole("textbox", { name: "Write a reply" })
    .fill("The larger size is available.");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(page.getByText("Simulated reply sent.")).toBeAttached();
  await expect(leo).toContainText("The larger size is available.");
  await page.getByRole("button", { name: "Private note" }).click();
  await page
    .getByRole("textbox", { name: "Write a private note" })
    .fill("Keep one aside for Leo.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText("Keep one aside for Leo.")).toBeVisible();
  await expect(leo).toContainText("The larger size is available.");
  await search.fill("Keep one aside for Leo.");
  await expect(page.getByText("No conversations found.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Maya Patel" })).toBeVisible();
  await expect(page.getByText("The larger size is available.")).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(
    page.getByRole("region", { name: "Conversations" }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Maya Patel" })).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Customer overview" }),
  ).toBeHidden();
  await expect(
    page.getByRole("button", { name: "Customer overview" }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1023, height: 768 });
  await expect(page.getByRole("heading", { name: "Maya Patel" })).toBeHidden();
  expect(apiRequests).toEqual([]);
});

test("mobile drawer, queue, thread and detail dialog fit narrow screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/preview/inbox");
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const maya = page.getByRole("button", { name: /Maya Patel/ });
  await expect(maya).toBeVisible();
  await expect(page.getByRole("heading", { name: "Maya Patel" })).toBeHidden();
  await capture(page, "relay-mobile-queue");
  const menu = page.getByRole("button", { name: "Open workspace navigation" });
  await menu.click();
  await expect(
    page.getByRole("dialog", { name: "Workspace navigation" }),
  ).toBeVisible();
  await capture(page, "relay-mobile-drawer");
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();

  await maya.click();
  await expect(page.getByRole("heading", { name: "Maya Patel" })).toBeFocused();
  await expect(maya).toBeHidden();
  await capture(page, "relay-mobile-thread");
  const overview = page.getByRole("button", { name: "Customer overview" });
  await overview.click();
  await expect(
    page.getByRole("dialog", { name: "Customer overview" }),
  ).toContainText("Order #1042");
  await page.keyboard.press("Escape");
  await expect(overview).toBeFocused();

  await page.setViewportSize({ width: 320, height: 700 });
  const scrollWidth = () =>
    page.evaluate(() => document.documentElement.scrollWidth);
  expect(await scrollWidth()).toBe(320);
  await page.getByRole("button", { name: "Back to conversations" }).click();
  await expect(maya).toBeFocused();
  expect(await scrollWidth()).toBe(320);
});
