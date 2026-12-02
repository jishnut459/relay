import { expect, test, type Page } from "@playwright/test";

test.skip(
  !process.env.E2E_RELAY_PREVIEW,
  "Requires the standalone Next.js development server",
);

async function capture(page: Page, name: string) {
  const directory = process.env.RELAY_PREVIEW_SCREENSHOTS;
  if (directory) {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await page.screenshot({
      path: directory + "/" + name + ".png",
      fullPage: true,
      animations: "disabled",
    });
  }
}

test("desktop uses Relay's workspace and inbox controls with local data", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const requests: string[] = [];
  page.on("request", (request) => {
    if (["fetch", "xhr"].includes(request.resourceType()))
      requests.push(request.url());
  });
  await page.goto("/preview/inbox");
  await expect(
    page.getByRole("heading", { name: "Maya Patel", level: 2 }),
  ).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Customer overview" }),
  ).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Inbox views" }),
  ).toBeVisible();
  await expect(
    page.getByText("That would be great, thank you!", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.locator(".brand-mark")).toHaveCSS(
    "background-color",
    "rgb(23, 23, 23)",
  );
  await expect(page.locator(".conversation-row.active")).toHaveCSS(
    "background-color",
    "rgb(237, 237, 237)",
  );
  await expect(page.locator(".bubble-outbound")).toHaveCSS(
    "background-color",
    "rgb(240, 240, 240)",
  );
  await expect(page.locator(".thread-identity h2")).toHaveCSS(
    "font-family",
    /Favorit.*Relay Preview Geist/,
  );
  await page.evaluate(() =>
    document.fonts.load('600 14px "Relay Preview Geist"'),
  );
  expect(
    await page.evaluate(() =>
      document.fonts.check('600 14px "Relay Preview Geist"'),
    ),
  ).toBe(true);
  await capture(page, "relay-light-desktop");

  const expand = page
    .getByRole("complementary", { name: "Business sidebar" })
    .getByRole("button", { name: "Expand navigation" });
  await page.emulateMedia({ forcedColors: "active" });
  await expand.focus();
  await expect(expand).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("button", { name: "Collapse navigation" }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Contacts (unavailable in preview)" }),
  ).toBeDisabled();
  await page.emulateMedia({ forcedColors: "none" });

  for (const name of ["Inbox help", "Workspace updates"]) {
    const opener = page.getByRole("button", { name });
    await opener.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(opener).toBeFocused();
  }

  await page.getByRole("button", { name: "Search chats" }).click();
  const search = page.getByRole("textbox", { name: "Search conversations" });
  await search.fill("missing conversation");
  await expect(page.getByText("No chats match this view.")).toBeVisible();
  await search.fill("");
  await page.getByRole("tab", { name: "Unread" }).click();
  await expect(page.getByRole("button", { name: /Maya Patel/ })).toHaveCount(0);
  await page.getByRole("button", { name: /Leo Chen/ }).click();
  await expect(
    page.getByRole("heading", { name: "Leo Chen", level: 2 }),
  ).toBeVisible();

  const reply = page.getByRole("textbox", { name: "Reply message" });
  await reply.fill("The larger size is available.");
  await page.getByRole("button", { name: "Send reply" }).click();
  const history = page.getByLabel("Message history");
  await expect(
    history.getByText("The larger size is available."),
  ).toBeVisible();
  await page.getByRole("button", { name: "Private note" }).click();
  await page
    .getByRole("textbox", { name: "Private note" })
    .fill("Keep one aside for Leo.");
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(history.getByText("Keep one aside for Leo.")).toBeVisible();
  await page.getByRole("button", { name: "Quick replies" }).click();
  await expect(
    page.getByRole("dialog", { name: "Use a Quick Response" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Maya Patel", level: 2 }),
  ).toBeVisible();
  await expect(page.getByText("The larger size is available.")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("mobile uses Relay's drawer, queue, thread and customer details", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/preview/inbox");
  const maya = page.getByRole("button", { name: /Maya Patel/ });
  await expect(maya).toBeVisible();
  await capture(page, "relay-light-mobile-queue");
  await page
    .getByRole("banner")
    .getByRole("button", { name: "Expand navigation" })
    .click();
  await expect(
    page.getByRole("button", { name: "Collapse navigation" }),
  ).toBeVisible();
  await capture(page, "relay-light-mobile-drawer");
  await page.getByRole("button", { name: "Collapse navigation" }).click();
  await maya.click();
  await expect(
    page.getByRole("heading", { name: "Maya Patel", level: 2 }),
  ).toBeVisible();
  await expect(
    page
      .getByLabel("Message history")
      .getByText("That would be great, thank you!"),
  ).toBeVisible();
  await expect(maya).toBeHidden();
  await capture(page, "relay-light-mobile-thread");

  const overview = page.getByRole("button", {
    name: "Contact details",
    exact: true,
  });
  await overview.click();
  await expect(
    page.getByRole("dialog", { name: "Contact details" }),
  ).toContainText("Maya Patel");
  await page.keyboard.press("Escape");
  await expect(overview).toBeFocused();

  await page.setViewportSize({ width: 320, height: 700 });
  const scrollWidth = () =>
    page.evaluate(() => document.documentElement.scrollWidth);
  expect(await scrollWidth()).toBe(320);
  await page.getByRole("button", { name: "Back to conversations" }).click();
  await expect(maya).toBeVisible();
  expect(await scrollWidth()).toBe(320);
});
