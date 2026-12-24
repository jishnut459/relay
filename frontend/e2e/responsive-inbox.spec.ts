import { createAccount } from "./account";
import { test, expect, type Page } from "@playwright/test";

/** A signed-in owner with a simulated connection and one inbound chat per name. */
async function setup(
  page: Page,
  names = ["Test Customer", "Another Customer"],
) {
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
  await createAccount(
    page.request,
    `responsive-${crypto.randomUUID()}@example.test`,
    "Qa7-local-responsive-test-password",
  );
  const workspace = await api("/workspaces", "POST", {
    name: "Responsive inbox",
  });
  const base = `/workspaces/${workspace.id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  for (const [index, name] of names.entries())
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name,
      phone: String(919876541234 + index),
      body: "Hello support",
    });
  await expect
    .poll(async () => (await api(`${base}/conversations`)).length)
    .toBe(names.length);
  return { api, base };
}

async function openChat(page: Page, name = "Test Customer") {
  await page.goto("/");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByLabel("Reply message", { exact: true })).toBeVisible();
}

test.describe("on a touch phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("Return adds a line on a touch keyboard", async ({ page }) => {
    const { api, base } = await setup(page);
    await api(`${base}/quick-replies`, "POST", {
      name: "welcome",
      body: "Welcome to our shop",
      media_id: "",
    });
    await openChat(page);
    let posts = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/messages"))
        posts++;
    });
    const reply = page.getByLabel("Reply message", { exact: true });
    await reply.fill("First");
    await reply.press("Enter");
    await reply.pressSequentially("second");
    await expect(reply).toHaveValue("First\nsecond");
    expect(posts).toBe(0);
    await expect(reply).toHaveAttribute("enterkeyhint", "enter");
    await page.getByRole("button", { name: "Send reply", exact: true }).tap();
    await expect(reply).toHaveValue("");
    expect(posts).toBe(1);

    // Return still picks a highlighted quick reply.
    await reply.pressSequentially("/welc");
    await expect(page.getByRole("option", { name: /welcome/ })).toBeVisible();
    await reply.press("Enter");
    await expect(reply).toHaveValue("Welcome to our shop");

    // With nothing to pick, Return is a new line like anywhere else.
    await reply.fill("");
    await reply.pressSequentially("/nothing");
    await expect(page.getByText("No quick replies match")).toBeVisible();
    await reply.press("Enter");
    await expect(reply).toHaveValue("/nothing\n");
    expect(posts).toBe(1);
  });
});

const replyBox = (page: Page) =>
  page.getByLabel("Reply message", { exact: true });
const noteBox = (page: Page) =>
  page.getByLabel("Private note", { exact: true });
const row = (page: Page, name = "Test Customer") =>
  page.getByRole("button", { name: new RegExp(name) });
const png = {
  name: "receipt.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64",
  ),
};

/** Holds back every POST to a path until released. */
async function hold(page: Page, path: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(path, async (route) => {
    if (route.request().method() === "POST") await released;
    await route.continue();
  });
  return release;
}

test("a draft survives leaving a chat and visiting another page", async ({
  page,
}) => {
  await setup(page);
  await openChat(page);
  await replyBox(page).fill("Unsent reply text");
  await page.getByLabel("Attach file").setInputFiles(png);
  await expect(page.getByText("Attachment ready")).toBeVisible();
  await page.getByRole("button", { name: "Private note", exact: true }).click();
  await noteBox(page).fill("Unsent note text");
  // The open chat keeps its normal preview.
  await expect(row(page)).not.toContainText("Draft:");

  await row(page, "Another Customer").click();
  await expect(replyBox(page)).toHaveValue("");
  await expect(row(page)).toContainText("Draft: Unsent reply text");
  await expect(row(page, "Another Customer")).not.toContainText("Draft:");

  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await page.getByRole("button", { name: "Workspace settings" }).click();
  await expect(page.getByLabel("Shared inbox")).toHaveCount(0);
  await navigation.getByRole("button", { name: "Team Inbox" }).click();
  await row(page).click();
  await expect(noteBox(page)).toHaveValue("Unsent note text");
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(replyBox(page)).toHaveValue("Unsent reply text");
  await expect(page.getByText("Attachment ready")).toBeVisible();

  const saved = () =>
    page.evaluate(() =>
      JSON.stringify([
        { ...localStorage },
        { ...sessionStorage },
        history.state,
        location.href,
      ]),
    );
  expect(await saved()).not.toContain("Unsent");
  await page.reload();
  await expect(row(page)).not.toContainText("Draft:");
  await row(page).click();
  await expect(replyBox(page)).toHaveValue("");
  await expect(page.getByText("Attachment ready")).toHaveCount(0);
  expect(await saved()).not.toContain("Unsent");
});

test("a failed send keeps the draft", async ({ page }) => {
  await setup(page);
  await openChat(page);
  await page.route("**/messages", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 503, json: { detail: "Send unavailable" } })
      : route.continue(),
  );
  await replyBox(page).fill("Please keep this");
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await expect(page.getByText("Send unavailable")).toBeVisible();
  await row(page, "Another Customer").click();
  await expect(replyBox(page)).toHaveValue("");
  await row(page).click();
  await expect(replyBox(page)).toHaveValue("Please keep this");
});

test("late results return to their own chat", async ({ page }) => {
  await setup(page);
  await openChat(page);

  const releaseSend = await hold(page, "**/messages");
  await replyBox(page).fill("Sent from the first chat");
  const sent = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/messages"),
  );
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await row(page, "Another Customer").click();
  await replyBox(page).fill("Second chat draft");
  releaseSend();
  await sent;
  await expect(row(page)).not.toContainText("Draft:");
  await expect(replyBox(page)).toHaveValue("Second chat draft");
  await row(page).click();
  await expect(replyBox(page)).toHaveValue("");

  const releaseUpload = await hold(page, "**/media");
  await page.getByLabel("Attach file").setInputFiles(png);
  await row(page, "Another Customer").click();
  releaseUpload();
  await expect(row(page)).toContainText("Draft: Attachment");
  await expect(replyBox(page)).toHaveValue("Second chat draft");
  await expect(page.getByText("Attachment ready")).toHaveCount(0);
  await row(page).click();
  await expect(page.getByText("Attachment ready")).toBeVisible();
});

test.describe("one pane at a time", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("losing access returns to the list with a reason", async ({ page }) => {
    const { api, base } = await setup(page);
    await openChat(page);
    const conversations: { id: string; name: string }[] = await api(
      `${base}/conversations`,
    );
    const lost = conversations.find((c) => c.name === "Test Customer")!;
    await page.route(`**/conversations/${lost.id}`, (route) =>
      route.fulfill({ status: 404, json: { detail: "Not found" } }),
    );
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name: "Test Customer",
      phone: "919876541234",
      body: "Still there?",
    });
    const reason = page.getByRole("status").filter({
      hasText: "This chat is no longer available to you.",
    });
    await expect(reason).toBeVisible();
    await expect(row(page)).toBeVisible();
    await expect(replyBox(page)).toHaveCount(0);
    await row(page, "Another Customer").click();
    await expect(replyBox(page)).toBeVisible();
    await expect(reason).toHaveCount(0);
  });

  test("a load error shows above the list", async ({ page }) => {
    await setup(page);
    await page.route("**/conversations?*", (route) =>
      route.fulfill({ status: 503, json: { detail: "Inbox unavailable" } }),
    );
    await page.goto("/");
    await expect(
      page.getByRole("alert").filter({ hasText: "Inbox unavailable" }),
    ).toBeVisible();
  });
});
