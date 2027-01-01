import {
  expect,
  test,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test";
import { createAccount } from "./account";
import { suggestions, templateMenu, templateReply } from "./chat-controls";

const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
// Every spec shares the API's limit of 20 auth calls a minute.
let signedIn: BrowserContextOptions["storageState"];
test.beforeAll(async ({ playwright }) => {
  const request = await playwright.request.newContext({ baseURL: origin });
  await createAccount(
    request,
    `template-chat-${crypto.randomUUID()}@example.test`,
    "Qa7-local-template-chat-password",
  );
  signedIn = await request.storageState();
  await request.dispose();
});
test.use({ storageState: ({}, provide) => provide(signedIn) });

const replyBox = (page: Page) =>
  page.getByLabel("Reply message", { exact: true });
const sendTemplate = (page: Page) =>
  templateReply(page).getByRole("button", { name: /^(Send template|Sending)/ });
const chat = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(name) });
const sent = (page: Page, text: string) =>
  page.locator(".bubble").filter({ hasText: text });

/** A workspace with an approved template that has a name, a number and a link. */
async function setup(page: Page) {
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
  const { id } = await api("/workspaces", "POST", {
    name: `Template chat ${crypto.randomUUID().slice(0, 8)}`,
  });
  await page.addInitScript(
    (id) => localStorage.setItem("workspace", id),
    id as string,
  );
  const base = `/workspaces/${id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  const draft = await api(`${base}/template-drafts`, "POST", {
    name: "order_shipped",
    language: "en_US",
    parameter_format: "NAMED",
    category: "UTILITY",
    header: "",
    footer: "Asha Sarees",
    body: "Hi {{customer_name}}, your order *{{order_number}}* is on its way.",
    buttons: [
      {
        type: "URL",
        text: "Track",
        url: "https://shop.example.test/t/{{1}}",
        example: "A-1",
      },
    ],
    examples: { customer_name: "Sam", order_number: "SAMPLE-9" },
    purpose: "orders",
    revision: 0,
  });
  await api(`${base}/template-drafts/${draft.id}/submit`, "POST", {
    revision: draft.revision,
  });
  await api(`${base}/quick-replies`, "POST", {
    name: "order help",
    body: "Which order is it?",
    media_id: "",
  });
  for (const [index, name] of ["Priya Rao", "Rahul Das"].entries())
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name,
      phone: String(919876500001 + index),
      body: "Has my order been sent?",
    });
  await expect
    .poll(async () => (await api(`${base}/conversations`)).length)
    .toBe(2);
  return { api, base };
}

/** Makes every chat look older than the reply window. */
const expire = (page: Page) =>
  page.route(/\/conversations(\?|\/[\w-]{36}$)/, async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    const old = (row: object) => ({
      ...row,
      last_inbound: new Date(Date.now() - 50 * 3_600_000).toISOString(),
    });
    await route.fulfill({
      response,
      json: Array.isArray(json) ? json.map(old) : old(json),
    });
  });

async function chooseShipped(page: Page) {
  await page
    .getByRole("button", { name: "Message templates", exact: true })
    .click();
  await templateMenu(page)
    .getByRole("button", { name: "Order shipped" })
    .click();
}

test("a template is filled in where the reply goes", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await chat(page, "Priya Rao").click();
  await replyBox(page).fill("Half a reply");
  const trigger = page.getByRole("button", {
    name: "Message templates",
    exact: true,
  });
  // The button also closes the list.
  await trigger.click();
  const menu = templateMenu(page);
  await expect(menu.getByRole("region")).toHaveCount(2);
  await expect(
    menu.getByRole("region", { name: "Orders" }).getByRole("listitem"),
  ).toHaveText(["Order shipped"]);
  await trigger.click();
  await expect(menu).toHaveCount(0);
  await trigger.click();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await chooseShipped(page);
  const fill = templateReply(page);
  const number = fill.getByLabel("Order number");
  const link = fill.getByLabel("Track link ending");
  await expect(replyBox(page)).toBeHidden();
  await expect(fill.getByLabel("Customer name")).toHaveValue("Priya Rao");
  await expect(fill).not.toContainText("{{");
  await expect(fill).not.toContainText("SAMPLE-9");
  await expect(number).toBeFocused();
  await expect(sendTemplate(page)).toBeDisabled();
  await page.keyboard.type("A-42");
  await page.keyboard.press("Enter");
  await expect(link).toBeFocused();
  await expect(sendTemplate(page)).toBeDisabled();

  // Closing brings the reply back, and choosing it again brings the values back.
  await page.keyboard.press("Escape");
  await expect(replyBox(page)).toHaveValue("Half a reply");
  await expect(replyBox(page)).toBeFocused();
  await chooseShipped(page);
  await expect(number).toHaveValue("A-42");
  await expect(link).toBeFocused();

  // Nothing carries over to another customer.
  await chat(page, "Rahul Das").click();
  await expect(fill).toHaveCount(0);
  await expect(replyBox(page)).toHaveValue("");
  await chooseShipped(page);
  await expect(fill.getByLabel("Customer name")).toHaveValue("Rahul Das");
  await expect(number).toHaveValue("");
  await chat(page, "Priya Rao").click();
  await expect(number).toHaveValue("A-42");

  // Enter in the last gap moves to Send instead of sending.
  await link.fill("a 42");
  await link.press("Enter");
  await expect(sendTemplate(page)).toBeFocused();
  await expect(sent(page, "A-42")).toHaveCount(0);
  await page.keyboard.press("Enter");
  const message = sent(page, "Hi Priya Rao, your order A-42 is on its way.");
  await expect(message.getByText("read", { exact: true })).toBeVisible();
  await expect(message).toHaveCount(1);
  // Drawn as on the customer's phone, not as text in brackets.
  await expect(
    message.getByRole("list", { name: "Template buttons" }).getByText("Track"),
  ).toBeVisible();
  await expect(message).not.toContainText("[Track]");
  await expect(message.getByText("Asha Sarees", { exact: true })).toBeVisible();
  await expect(fill).toHaveCount(0);
  await expect(replyBox(page)).toHaveValue("Half a reply");
  await expect(replyBox(page)).toBeFocused();
});

test("a slash in an empty reply box also offers templates", async ({
  page,
}) => {
  await setup(page);
  await page.goto("/");
  await chat(page, "Priya Rao").click();
  const box = replyBox(page);
  await box.pressSequentially("/order");
  const list = page.getByRole("listbox", {
    name: "Quick replies and templates",
  });
  await expect(list.getByRole("option")).toHaveText([
    /\/order help/,
    "Order update English (US)",
    "Order update English (UK)",
    "Order shipped",
  ]);
  await page.keyboard.press("ArrowUp");
  await expect(
    list.getByRole("option", { name: "Order shipped" }),
  ).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  await expect(templateReply(page).getByLabel("Order number")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(box).toHaveValue("");

  // A template cannot be mixed with typed text.
  await box.fill("");
  await box.pressSequentially("Hello /order");
  const replies = page.getByRole("listbox", {
    name: "Quick replies",
    exact: true,
  });
  await expect(replies.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("Hello Which order is it?");
});

test("a template whose answer was lost is not sent twice", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await chat(page, "Priya Rao").click();
  await chooseShipped(page);
  const fill = templateReply(page);
  await fill.getByLabel("Order number").fill("A-42");
  await fill.getByLabel("Track link ending").fill("a-42");

  // Refused before it was stored: the values stay and it can be sent again.
  await page.route("**/messages", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await sendTemplate(page).click();
  await expect(fill.getByRole("alert")).toContainText("Relay did not answer.");
  await expect(fill.getByLabel("Order number")).toHaveValue("A-42");
  await page.unroute("**/messages");

  // Stored, but the answer is lost, and the chat does not show it yet.
  let hide = true;
  await page.route(/\/messages(\?|$)/, async (route) => {
    const response = await route.fetch();
    if (route.request().method() === "POST") return route.abort();
    const json = await response.json();
    await route.fulfill({
      response,
      json: hide
        ? json.filter((m: { direction: string }) => m.direction === "inbound")
        : json,
    });
  });
  await sendTemplate(page).click();
  await expect(fill.getByRole("alert")).toContainText("Relay did not answer.");
  hide = false;
  await fill.getByLabel("Order number").fill("A-43");
  await sendTemplate(page).click();
  await expect(fill.getByRole("alert")).toContainText("was sent after all");
  await expect(fill.getByLabel("Order number")).toHaveValue("A-43");
  await expect(sent(page, "A-42")).toHaveCount(1);
  await expect(sent(page, "A-43")).toHaveCount(0);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await sendTemplate(page).click();
  await expect(sent(page, "A-43")).toHaveCount(1);
  await expect(fill).toHaveCount(0);
});

test("a template that changed meanwhile sends nothing", async ({ page }) => {
  await setup(page);
  await page.goto("/");
  await chat(page, "Priya Rao").click();
  await chooseShipped(page);
  const fill = templateReply(page);
  await fill.getByLabel("Order number").fill("A-42");
  await fill.getByLabel("Track link ending").fill("a-42");
  await page.route("**/messages", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 409,
          contentType: "application/problem+json",
          body: JSON.stringify({
            detail: "Template changed or is no longer approved.",
          }),
        })
      : route.continue(),
  );
  await sendTemplate(page).click();
  await expect(templateMenu(page).getByRole("alert")).toContainText(
    "nothing was sent",
  );
  await expect(fill).toHaveCount(0);
});

test.describe("after 24 hours on a phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("the usual templates take the place of the reply box", async ({
    page,
  }) => {
    const { api, base } = await setup(page);
    const templates = await api(`${base}/templates`);
    const gb = templates.find(
      (t: { language: string }) => t.language === "en_GB",
    );
    const chats = await api(`${base}/conversations`);
    const rahul = chats.find((c: { name: string }) => c.name === "Rahul Das");
    await api(`${base}/conversations/${rahul.id}/messages`, "POST", {
      template: gb.name,
      language: gb.language,
      template_version: gb.version,
      template_values: ["Rahul", "R-1"],
      client_key: crypto.randomUUID(),
    });
    await expire(page);
    await page.goto("/");
    await chat(page, "Priya Rao").tap();
    const composer = page.locator(".message-composer");
    await expect(composer).toContainText("Priya Rao last wrote 2 days ago");
    await expect(replyBox(page)).toHaveCount(0);
    const picks = suggestions(page).getByRole("button");
    await expect(picks).toHaveCount(4);
    // Sent before, so it comes first.
    await expect(picks.first()).toHaveText("Order update English (UK)");
    await expect(picks.last()).toHaveText("See all");

    // Notes for the team stay available.
    await page.getByRole("button", { name: "Private note" }).tap();
    await expect(
      page.getByLabel("Private note", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Reply", exact: true }).tap();

    await picks.last().tap();
    await expect(templateMenu(page)).toBeVisible();
    await page.goBack();
    await expect(templateMenu(page)).toHaveCount(0);
    await picks.last().tap();
    await templateMenu(page)
      .getByRole("button", { name: "Order shipped" })
      .tap();
    const fill = templateReply(page);
    await expect(fill.getByLabel("Order number")).toBeFocused();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 700 });
      await expect(sendTemplate(page)).toBeInViewport({ ratio: 1 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBeTruthy();
      await page.screenshot({
        path: `test-results/template-reply-${width}.png`,
      });
    }
    // The device's Back closes the template and stays in the chat.
    await page.goBack();
    await expect(fill).toHaveCount(0);
    await expect(suggestions(page)).toBeVisible();

    await picks.last().tap();
    await templateMenu(page)
      .getByRole("button", { name: "Order shipped" })
      .tap();
    await fill.getByLabel("Order number").fill("A-42");
    await fill.getByLabel("Track link ending").fill("a-42");
    await sendTemplate(page).tap();
    await expect(sent(page, "your order A-42 is on its way")).toHaveCount(1);
    await expect(suggestions(page)).toBeVisible();
    // A refresh may still be on its way through the changed answers.
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
});
