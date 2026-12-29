import { createAccount } from "./account";
import {
  assignAgent,
  chooseMore,
  openAssignment,
  openChooser,
  openTool,
  suggestions,
  templateReply,
} from "./chat-controls";
import { openPage } from "./navigate";
import {
  test,
  expect,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from "@playwright/test";

const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
const password = "Qa7-local-responsive-test-password";
const newEmail = () => `responsive-${crypto.randomUUID()}@example.test`;

// Every spec shares the API's limit of 20 auth calls a minute, so the tests here
// share one account and each makes its own workspace.
const sharedEmail = newEmail();
let signedIn: BrowserContextOptions["storageState"];
test.beforeAll(async ({ playwright }) => {
  // Long enough to sit out one refusal for that limit.
  test.setTimeout(90_000);
  const request = await playwright.request.newContext({ baseURL: origin });
  await createAccount(request, sharedEmail, password);
  signedIn = await request.storageState();
  await request.dispose();
});
test.use({ storageState: ({}, provide) => provide(signedIn) });

/**
 * A signed-in owner with a new workspace, a simulated connection and one inbound
 * chat per name. Pass `ownAccount` to a test that signs out, which would end the
 * shared session.
 */
async function setup(
  page: Page,
  { ownAccount = false, names = ["Test Customer", "Another Customer"] } = {},
) {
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
  const email = ownAccount ? newEmail() : sharedEmail;
  if (ownAccount) {
    await page.context().clearCookies();
    await createAccount(page.request, email, password);
  }
  const name = `Responsive inbox ${crypto.randomUUID().slice(0, 8)}`;
  const workspace = await api("/workspaces", "POST", { name });
  await page.addInitScript(
    (id) => localStorage.setItem("workspace", id),
    workspace.id,
  );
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
  return { api, base, name, email };
}

async function openChat(page: Page, name = "Test Customer", expired = false) {
  await page.goto("/");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(
    expired
      ? suggestions(page)
      : page.getByLabel("Reply message", { exact: true }),
  ).toBeVisible();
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

  test("a chat opened sideways closes with its arrow", async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 844, height: 390 });
    await openChat(page);
    await expect(row(page)).toBeHidden();
    const back = page.getByRole("button", { name: "Back to conversations" });
    await expect.poll(() => depth(page)).toBe(1);
    await back.tap();
    await expect(row(page)).toBeVisible();
    await expect(rail(page)).toBeHidden();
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

/** Holds back every POST, or other method, to a path until released. */
async function hold(page: Page, path: string | RegExp, method = "POST") {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(path, async (route) => {
    if (route.request().method() === method) await released;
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
  await (await openChooser(page)).setFiles(png);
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
  await page.getByRole("link", { name: "Workspace settings" }).click();
  await expect(page.getByLabel("Shared inbox")).toHaveCount(0);
  await navigation.getByRole("link", { name: "Team Inbox" }).click();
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
  await page.unroute("**/messages");
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await expect(replyBox(page)).toHaveValue("");
});

test("a message still sending cannot be sent twice", async ({ page }) => {
  await setup(page);
  await openChat(page);
  let posts = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/messages"))
      posts++;
  });
  const release = await hold(page, "**/messages");
  await replyBox(page).fill("Only once");
  // Two submits in one tick, before anything can re-render.
  await replyBox(page).evaluate((box: HTMLTextAreaElement) => {
    box.form!.requestSubmit();
    box.form!.requestSubmit();
  });

  await page.getByRole("link", { name: "Workspace settings" }).click();
  await expect(page.getByLabel("Shared inbox")).toHaveCount(0);
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Team Inbox" })
    .click();
  await row(page).click();
  // Loading the history is another action, which must not end this one.
  await chooseMore(page, "Conversation history");
  await expect(page.getByRole("dialog")).toContainText("assigned");
  await page.keyboard.press("Escape");
  await expect(noteMode(page)).toBeDisabled();
  await expect(replyBox(page)).toHaveValue("Only once");
  const send = page.getByRole("button", { name: "Send reply", exact: true });
  await expect(send).toBeDisabled();
  await replyBox(page).press("Enter");

  const sent = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/messages"),
  );
  release();
  await sent;
  await expect(replyBox(page)).toHaveValue("");
  expect(posts).toBe(1);
  await replyBox(page).fill("A second message");
  await send.click();
  await expect(replyBox(page)).toHaveValue("");
  expect(posts).toBe(2);
});

test("text typed while a message sends is not sent with it", async ({
  page,
}) => {
  const { api, base } = await setup(page);
  await api(`${base}/quick-replies`, "POST", {
    name: "welcome",
    body: "Welcome to our shop",
    media_id: "",
  });
  await openChat(page);
  const bodies: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/messages"))
      bodies.push(request.postDataJSON().body);
  });
  const selection = () =>
    replyBox(page).evaluate((box: HTMLTextAreaElement) => [
      box.selectionStart,
      box.selectionEnd,
    ]);
  const release = await hold(page, "**/messages");
  await replyBox(page).fill("Hello");
  await replyBox(page).press("Enter");
  await page.keyboard.type("How are you");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
  release();
  await expect(replyBox(page)).toHaveValue("How are you");
  expect(await selection()).toEqual([8, 8]);
  await expect(replyBox(page)).toBeFocused();
  await expect(sendReply(page)).toBeEnabled();

  await page.unroute("**/messages");
  await replyBox(page).press("Enter");
  await expect(replyBox(page)).toHaveValue("");
  await expect(page.locator(".bubble-outbound")).toHaveCount(2);
  expect(bodies).toEqual(["Hello", "How are you"]);

  // The place of a quick reply being typed moves along.
  const releaseNext = await hold(page, "**/messages");
  await expect(noteMode(page)).toBeEnabled();
  await replyBox(page).fill("One moment");
  await replyBox(page).press("Enter");
  await page.keyboard.type(" /welc");
  await expect(page.getByRole("option", { name: /welcome/ })).toBeVisible();
  releaseNext();
  await expect(replyBox(page)).toHaveValue(" /welc");
  await page.keyboard.press("Enter");
  await expect(replyBox(page)).toHaveValue(" Welcome to our shop");
});

/**
 * Lets the server accept one reply but drops its answer. The chat cannot reload
 * until `reconnect`, so the page does not learn that the reply arrived.
 */
async function loseAnswer(page: Page) {
  const reload = /\/messages\?/;
  await page.route(reload, (route) => route.abort());
  let lost = false;
  await page.route("**/messages", async (route) => {
    if (route.request().method() !== "POST" || lost) return route.continue();
    lost = true;
    await route.fetch();
    await route.abort();
  });
  return { reconnect: () => page.unroute(reload) };
}

test("a reply whose answer was lost is not sent twice", async ({ page }) => {
  const { api, base } = await setup(page);
  await openChat(page);
  const chat = (await api(`${base}/conversations`)).find(
    (c: { name: string }) => c.name === "Test Customer",
  );
  const sent = async () =>
    (await api(`${base}/conversations/${chat.id}/messages`))
      .filter((m: { direction: string }) => m.direction === "outbound")
      .map((m: { body: string }) => m.body)
      .reverse();
  const noAnswer = page.getByText("Relay did not answer.");

  let { reconnect } = await loseAnswer(page);
  await replyBox(page).fill("Your order is ready");
  await sendReply(page).click();
  await expect(noAnswer).toBeVisible();
  await expect(replyBox(page)).toHaveValue("Your order is ready");
  expect(await sent()).toEqual(["Your order is ready"]);
  await sendReply(page).click();
  await expect(replyBox(page)).toHaveValue("");
  expect(await sent()).toEqual(["Your order is ready"]);
  await reconnect();
  await page.unroute("**/messages");

  // With more text added, sending waits until the page knows what arrived.
  ({ reconnect } = await loseAnswer(page));
  await replyBox(page).fill("Thanks");
  await sendReply(page).click();
  await expect(noAnswer).toBeVisible();
  await expect(sendReply(page)).toBeEnabled();
  await replyBox(page).press("End");
  await page.keyboard.type(" See you soon");
  await sendReply(page).click();
  await expect(sendReply(page)).toBeEnabled();
  await expect(replyBox(page)).toHaveValue("Thanks See you soon");
  expect(await sent()).toEqual(["Your order is ready", "Thanks"]);
  // The chat also reloads by itself. If that came first, the page would know
  // already, and the click would send what is left without a notice.
  const release = await hold(page, /\/messages\?limit/, "GET");
  await reconnect();
  await sendReply(page).click();
  release();
  await expect(
    page.getByText("Your earlier message was sent after all."),
  ).toBeVisible();
  await expect(replyBox(page)).toHaveValue(" See you soon");
  expect(await sent()).toEqual(["Your order is ready", "Thanks"]);
  await sendReply(page).click();
  await expect(replyBox(page)).toHaveValue("");
  // The server keeps the space that was typed.
  expect(await sent()).toEqual([
    "Your order is ready",
    "Thanks",
    " See you soon",
  ]);
});

test("a reply that arrived leaves the box when the chat reloads", async ({
  page,
}) => {
  const { api, base } = await setup(page);
  await openChat(page);
  const { reconnect } = await loseAnswer(page);
  await replyBox(page).fill("On its way");
  await sendReply(page).click();
  await expect(page.getByText("Relay did not answer.")).toBeVisible();
  await expect(replyBox(page)).toHaveValue("On its way");
  await reconnect();
  await api(`${base}/fake/inbound`, "POST", {
    id: crypto.randomUUID(),
    name: "Test Customer",
    phone: "919876541234",
    body: "Any news?",
  });
  await expect(replyBox(page)).toHaveValue("");
  await expect(page.locator(".bubble-outbound")).toHaveCount(1);
});

test("a stalled send gives up and frees the buttons", async ({ page }) => {
  await setup(page);
  await page.clock.install();
  await openChat(page);
  // Never answered.
  await page.route("**/messages", () => {});
  await replyBox(page).fill("Still there?");
  await sendReply(page).click();
  await expect(noteMode(page)).toBeDisabled();
  await page.clock.fastForward(31_000);
  await expect(page.getByText("Relay did not answer.")).toBeVisible();
  await expect(noteMode(page)).toBeEnabled();
  await expect(replyBox(page)).toHaveValue("Still there?");
  await page.unroute("**/messages");
  await sendReply(page).click();
  await expect(replyBox(page)).toHaveValue("");
  await expect(page.locator(".bubble-outbound")).toHaveCount(1);
});

test("retyping a message while it sends keeps what was typed", async ({
  page,
}) => {
  await setup(page);
  await openChat(page);
  const release = await hold(page, "**/messages");
  await replyBox(page).fill("k");
  await replyBox(page).press("Enter");
  // Typing over a selected "k" leaves the value the same for a moment.
  await replyBox(page).press("ControlOrMeta+a");
  await page.keyboard.type("ko");
  release();
  await expect(page.locator(".bubble-outbound")).toHaveCount(1);
  await expect(sendReply(page)).toBeEnabled();
  await expect(replyBox(page)).toHaveValue("ko");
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
  await (await openChooser(page)).setFiles(png);
  await row(page, "Another Customer").click();
  releaseUpload();
  await expect(row(page)).toContainText("Draft: Attachment");
  await expect(replyBox(page)).toHaveValue("Second chat draft");
  await expect(page.getByText("Attachment ready")).toHaveCount(0);
  await row(page).click();
  await expect(page.getByText("Attachment ready")).toBeVisible();

  // The upload can also finish while another page is showing.
  await page.getByRole("button", { name: "× Remove" }).click();
  await page.unroute("**/media");
  const releaseAway = await hold(page, "**/media");
  await (await openChooser(page)).setFiles(png);
  await page.getByRole("link", { name: "Workspace settings" }).click();
  await expect(page.getByLabel("Shared inbox")).toHaveCount(0);
  const uploaded = page.waitForResponse(
    (r) => r.request().method() === "POST" && r.url().endsWith("/media"),
  );
  releaseAway();
  await (await uploaded).finished();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Team Inbox" })
    .click();
  await expect(row(page)).toContainText("Draft: Attachment");
  await row(page).click();
  await expect(page.getByText("Attachment ready")).toBeVisible();
});

test("a file goes to the chat and mode its chooser was opened from", async ({
  page,
}) => {
  await setup(page);
  await openChat(page);
  const ready = page.getByText("Attachment ready");
  const choosers = {
    label: () => openChooser(page),
    keyboard: async () => {
      const chooser = page.waitForEvent("filechooser");
      await page.getByLabel("Attach file").press("Enter");
      return chooser;
    },
  };
  for (const open of Object.values(choosers)) {
    const abandoned = await open();
    await row(page, "Another Customer").click();
    await expect(replyBox(page)).toBeVisible();
    await abandoned.setFiles(png);
    await expect(row(page)).toContainText("Draft: Attachment");
    await expect(ready).toHaveCount(0);

    // Opening it again here leaves nothing behind for the first chat.
    await (await openChooser(page)).setFiles(png);
    await expect(ready).toBeVisible();
    await page.getByRole("button", { name: "× Remove" }).click();
    await row(page).click();
    await page.getByRole("button", { name: "× Remove" }).click();
    await expect(ready).toHaveCount(0);
  }

  const forNote = async () => {
    await noteMode(page).click();
    return openChooser(page);
  };
  const chooser = await forNote();
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await chooser.setFiles(png);
  await expect(page.getByLabel("Attach file")).toBeEnabled();
  await expect(ready).toHaveCount(0);
  await noteMode(page).click();
  await expect(ready).toBeVisible();
});

test("changing workspace clears drafts and drops late uploads", async ({
  page,
}) => {
  const { api, name: first } = await setup(page);
  const second = `Second ${first}`;
  await api("/workspaces", "POST", { name: second });
  await openChat(page);
  await replyBox(page).fill("Left behind");
  const release = await hold(page, "**/media");
  await (await openChooser(page)).setFiles(png);

  await page.getByRole("link", { name: "Workspace settings" }).click();
  for (const name of [second, first]) {
    await page.getByLabel("Switch workspace").click();
    await page.getByRole("option", { name, exact: true }).click();
    await expect(page.getByLabel("Switch workspace")).toContainText(name);
  }
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Team Inbox" })
    .click();
  await row(page).click();
  await expect(replyBox(page)).toHaveValue("");
  release();
  // The upload holds the shared busy flag until its result has been handled.
  await expect(page.getByLabel("Attach file")).toBeEnabled();
  await expect(replyBox(page)).toHaveValue("");
  await expect(page.getByText("Attachment ready")).toHaveCount(0);
});

test("signing out clears drafts", async ({ page }) => {
  const { email } = await setup(page, { ownAccount: true });
  await openChat(page);
  await replyBox(page).fill("Not for the next person");
  await row(page, "Another Customer").click();
  await expect(row(page)).toContainText("Draft:");

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  // Signed in again without a reload, which would clear memory by itself.
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(row(page)).not.toContainText("Draft:");
  await row(page).click();
  await expect(replyBox(page)).toHaveValue("");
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

    // It is about the list it appeared on, so another list drops it.
    await page.getByRole("tab", { name: /^All/ }).click();
    await expect(reason).toHaveCount(0);
    await row(page).click();
    await expect(reason).toBeVisible();
    await page.getByLabel("Filter assignment").click();
    await page.getByRole("option", { name: "Everyone" }).click();
    await expect(reason).toHaveCount(0);
    await row(page).click();
    await expect(reason).toBeVisible();

    await row(page, "Another Customer").click();
    await expect(replyBox(page)).toBeVisible();
    await expect(reason).toHaveCount(0);
  });

  test("a file chosen after the chat closed stays with that chat", async ({
    page,
  }) => {
    await setup(page);
    await openChat(page);
    const chooser = await openChooser(page);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(replyBox(page)).toHaveCount(0);
    await chooser.setFiles(png);
    await expect(row(page)).toContainText("Draft: Attachment");
    await row(page, "Another Customer").click();
    await expect(replyBox(page)).toBeVisible();
    await expect(page.getByText("Attachment ready")).toHaveCount(0);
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

const rail = (page: Page) =>
  page.getByRole("complementary", { name: "Business sidebar" });
const contactTrigger = (page: Page) =>
  page.getByRole("button", { name: "Contact details", exact: true });
const contactDialog = (page: Page) =>
  page.getByRole("dialog", { name: "Contact details", exact: true });
/** Narrow tablets offer contact details in the More menu alone. */
async function openContact(page: Page) {
  if (await contactTrigger(page).isVisible())
    return contactTrigger(page).click();
  await chooseMore(page, "Contact details");
}
/** Left, top, width and height in whole pixels. */
async function bounds(element: Locator) {
  const box = await element.boundingBox();
  return box && [box.x, box.y, box.width, box.height].map(Math.round);
}

test("a tablet shows list and chat together", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  await openChat(page);
  const list = page.locator(".thread-list");
  const heading = page.locator(".thread-header").getByRole("heading");
  for (const width of [768, 820, 1000]) {
    await page.setViewportSize({ width, height: 1180 });
    expect(await bounds(rail(page))).toEqual([0, 64, 64, 1116]);
    expect(await bounds(list)).toEqual([64, 64, 270, 1116]);
    // One row, as short windows have no height to spare for two.
    expect((await bounds(page.locator(".thread-header")))![3]).toBeLessThan(70);
    await expect(
      page.getByRole("button", { name: "Back to conversations" }),
    ).toHaveCount(0);
    for (const name of ["Another Customer", "Test Customer"]) {
      await row(page, name).click();
      await expect(heading).toHaveText(name);
      await expect(replyBox(page)).toBeVisible();
      await expect(row(page, name)).toBeVisible();
    }
    expect(await layers(page)).toBe(0);
  }

  // The rail shows icons alone, still named and with a tooltip.
  const contacts = rail(page).getByRole("link", { name: "Contacts" });
  await expect(contacts.getByText("Contacts")).toBeHidden();
  await contacts.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Contacts");
  await contacts.click();
  await expect(
    page.getByRole("heading", { name: "Contacts", level: 1 }),
  ).toBeVisible();
  expect(await bounds(rail(page))).toEqual([0, 64, 64, 1116]);
});

test("a tablet header names the customer and the action", async ({ page }) => {
  const { api, base } = await setup(page, {
    names: ["Maya Patel", "Another Customer"],
  });
  await page.setViewportSize({ width: 820, height: 900 });
  await openChat(page, "Maya Patel");
  const chats: { id: string; name: string }[] = await api(
    `${base}/conversations`,
  );
  const chat = chats.find((c) => c.name === "Maya Patel")!;
  await api(`${base}/conversations/${chat.id}`, "PATCH", { assigned_to: "" });
  const header = page.locator(".thread-header");
  await expect(
    header.getByRole("button", { name: "Manage assignment" }),
  ).toHaveText("Unassigned");
  await expect(header.getByLabel(/^Reply window: \d/)).toBeVisible();
  const name = header.getByRole("heading", { name: "Maya Patel" });
  const more = header.getByRole("button", {
    name: "More conversation actions",
  });
  const tooltip = page.getByRole("tooltip");
  for (const action of ["Resolve", "Reopen"]) {
    const button = header.getByRole("button", { name: action, exact: true });
    for (const width of [721, 744, 768, 820, 1000]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await name.evaluate((h) => h.scrollWidth <= h.clientWidth),
        `name beside ${action} at ${width}px`,
      ).toBe(true);
      const labelled = width >= 820;
      await expect(button.getByText(action)).toBeVisible({ visible: labelled });
      await button.hover();
      if (labelled) {
        // Longer than the tooltip delay.
        await page.waitForTimeout(500);
        await expect(tooltip).toHaveCount(0);
      } else await expect(tooltip).toHaveText(action);
      await page.mouse.move(300, 880);
      await expect(tooltip).toHaveCount(0);
      if (width < 768) {
        await openContact(page);
        await expect(contactDialog(page)).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(contactDialog(page)).toHaveCount(0);
        await expect(more).toBeFocused();
      }
    }
    if (action === "Resolve") await button.click();
  }

  // The button that opened the panel can be gone when it closes.
  await contactTrigger(page).click();
  await expect(contactDialog(page)).toBeVisible();
  await page.setViewportSize({ width: 744, height: 900 });
  await page.keyboard.press("Escape");
  await expect(contactDialog(page)).toHaveCount(0);
  await expect(more).toBeFocused();
});

test("contact details slide in from the right", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  await openChat(page);
  const dialog = contactDialog(page);
  for (const [width, height] of [
    [820, 1180],
    [1180, 820],
  ]) {
    await page.setViewportSize({ width, height });
    await contactTrigger(page).click();
    await expect
      .poll(() => bounds(dialog))
      .toEqual([width - 340, 0, 340, height]);
    await expect(dialog.getByText("Test Customer")).toBeVisible();
    // Focus stays inside, going round in both directions.
    for (const key of ["Tab", "Shift+Tab"])
      for (let press = 0; press < 8; press++) {
        await page.keyboard.press(key);
        await expect(dialog.locator(":focus")).toHaveCount(1);
      }
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(contactTrigger(page)).toBeFocused();

    await contactTrigger(page).click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(100, height / 2);
    await expect(dialog).toHaveCount(0);
    await expect(contactTrigger(page)).toBeFocused();
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await contactTrigger(page).click();
  await expect(dialog).toHaveCSS("transition-duration", "0s");
});

test("resizing with contact details open leaves one copy", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  await openChat(page);
  const dialog = contactDialog(page);
  const phone = page
    .getByRole("button", { name: /^Copy phone number/ })
    .filter({ visible: true });
  await contactTrigger(page).click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => bounds(dialog)).toEqual([0, 0, 390, 844]);
  await expect(phone).toHaveCount(1);
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect.poll(() => bounds(dialog)).toEqual([840, 0, 340, 820]);

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(0);
  await expect(phone).toHaveCount(1);
  await expect(contactTrigger(page)).toBeFocused();
  await row(page, "Another Customer").click();
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect(dialog).toHaveCount(0);
  expect(await layers(page)).toBe(0);

  // With the desktop column hidden, nothing takes over, so the dialog stays.
  await page.setViewportSize({ width: 1280, height: 900 });
  await contactTrigger(page).click();
  await expect(phone).toHaveCount(0);
  await page.setViewportSize({ width: 1180, height: 820 });
  await contactTrigger(page).click();
  await expect(dialog).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect.poll(async () => (await bounds(dialog))?.[0]).toBe(384);
  await expect(phone).toHaveCount(1);
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect.poll(() => bounds(dialog)).toEqual([840, 0, 340, 820]);
});

test("resizing keeps the chat, draft and focus", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 820, height: 1180 });
  await openChat(page);
  await replyBox(page).fill("Half written");
  const box = await replyBox(page).elementHandle();
  for (const width of [390, 1280, 820]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator("[data-screen]")).toHaveAttribute(
      "data-screen",
      { 390: "phone", 1280: "desktop", 820: "tablet" }[width]!,
    );
    await expect(replyBox(page)).toBeFocused();
    // The same element: a new one would close the phone's keyboard.
    expect(
      await box!.evaluate((element) => element === document.activeElement),
    ).toBe(true);
  }
  await page.keyboard.type(" reply");
  await expect(replyBox(page)).toHaveValue("Half written reply");
  await expect(page.locator(".thread-header").getByRole("heading")).toHaveText(
    "Test Customer",
  );
});

test("no sideways scrolling", async ({ page }) => {
  await setup(page, { names: [longName, "Another Customer"] });
  /** Parts of the page whose content is wider than they are. */
  const tooWide = () =>
    page.evaluate(() =>
      [
        document.documentElement,
        ...document.querySelectorAll(
          ".app-topbar, .list-toolbar, .conversation-row, .thread-header, .message-composer, .conversation-scroll, [role=dialog]",
        ),
      ]
        .filter((part) => part.scrollWidth > part.clientWidth)
        .map((part) => part.className || part.tagName),
    );
  await page.goto("/");
  for (const [width, height] of [
    ...[320, 390, 721, 768, 820, 1024, 1180, 1280, 1440].map((w) => [w, 900]),
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(row(page, longName)).toBeVisible();
    expect(await tooWide(), `list at ${width}px`).toEqual([]);
    await row(page, longName).click();
    await expect(replyBox(page)).toBeVisible();
    for (const name of ["Resolve", "More conversation actions"])
      await expect(
        page.getByRole("button", { name, exact: true }),
      ).toBeInViewport({ ratio: 1 });
    expect(await tooWide(), `chat at ${width}px`).toEqual([]);
    if (width < 1280) {
      await openContact(page);
      await expect(contactDialog(page)).toBeVisible();
      expect(await tooWide(), `contact at ${width}px`).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(contactDialog(page)).toHaveCount(0);
    }
    if (width <= 720)
      await page.getByRole("button", { name: "Back to conversations" }).click();
  }
});

/** The history entries that open sheets and dialogs have. */
const layers = (page: Page) =>
  page.evaluate(() => history.state?.relayDepth ?? 0);
/** How often Back closes something: an open chat or template, and any layers. */
const depth = (page: Page) =>
  page.evaluate(
    () =>
      (history.state?.relayDepth ?? 0) +
      (/^\/w\/[^/]+\/(inbox|templates)\/./.test(location.pathname) ? 1 : 0),
  );

async function openHistory(page: Page) {
  await chooseMore(page, "Conversation history");
  await expect(
    page.getByRole("dialog", { name: "Conversation history" }),
  ).toBeVisible();
}

test.describe("device Back", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Back closes the sheet, then the chat, then leaves", async ({
    page,
  }) => {
    await setup(page);
    await page.goto("about:blank");
    await openChat(page);
    await replyBox(page).fill("Still here");
    await openHistory(page);
    await expect.poll(() => depth(page)).toBe(2);
    expect(
      await page.evaluate(() =>
        Object.keys(history.state).filter((key) => !key.startsWith("__")),
      ),
    ).toEqual(["relayParent", "relayDepth"]);
    const pageLoads: string[] = [];
    page.on("request", (request) => {
      if (request.isNavigationRequest() || request.headers()["rsc"])
        pageLoads.push(request.url());
    });

    await page.goBack();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(replyBox(page)).toHaveValue("Still here");
    await expect(
      page.getByRole("button", { name: "More conversation actions" }),
    ).toBeFocused();

    await page.goBack();
    await expect(replyBox(page)).toHaveCount(0);
    await expect(row(page)).toContainText("Draft: Still here");
    expect(pageLoads).toEqual([]);

    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });

  test("Forward reopens a chat", async ({ page }) => {
    await setup(page);
    await openChat(page);
    await expect.poll(() => depth(page)).toBe(1);
    await page.goBack();
    await expect(row(page)).toBeVisible();
    await page.goForward();
    await expect(replyBox(page)).toBeVisible();
    await expect.poll(() => depth(page)).toBe(1);
  });

  test("the on-screen arrow leaves no extra Back step", async ({ page }) => {
    await setup(page);
    await page.goto("about:blank");
    await openChat(page);
    await expect.poll(() => depth(page)).toBe(1);
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(row(page)).toBeVisible();
    await expect.poll(() => depth(page)).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });

  test("a reload keeps the chat and one Back step", async ({ page }) => {
    await setup(page);
    await page.goto("about:blank");
    await openChat(page);
    await openHistory(page);
    await expect.poll(() => depth(page)).toBe(2);
    await page.reload();
    await expect(replyBox(page)).toBeVisible();
    // The sheet is gone, and its entry with it.
    await expect.poll(() => depth(page)).toBe(1);
    await page.goBack();
    await expect(row(page)).toBeVisible();
    await expect.poll(() => depth(page)).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });

  test("the arrow of a chat opened by its address leads to the list", async ({
    page,
  }) => {
    await setup(page);
    await openChat(page);
    await expect.poll(() => depth(page)).toBe(1);
    const address = page.url();
    await page.goto("about:blank");
    await page.goto(address);
    await expect(replyBox(page)).toBeVisible();
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await expect(row(page)).toBeVisible();
    await expect.poll(() => depth(page)).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });

  test("accepting an invitation leaves no invite link in history", async ({
    page,
  }) => {
    const { api, base, name } = await setup(page);
    // The history is under test, so the API's side of the invitation is faked.
    const joined: { id: string } = await api("/workspaces", "POST", {
      name: `Joined ${name}`,
    });
    await page.route("**/invitations/preview", (route) =>
      route.fulfill({
        json: { workspace: `Joined ${name}`, email: sharedEmail },
      }),
    );
    await page.route("**/invitations/accept", (route) =>
      route.fulfill({ json: { id: joined.id } }),
    );
    await page.goto("about:blank");
    await page.goto("/?invite=used-link");
    await row(page).click();
    await expect.poll(() => depth(page)).toBe(1);
    await page.getByRole("button", { name: "Accept invitation" }).click();
    await expect(replyBox(page)).toHaveCount(0);
    await expect.poll(() => depth(page)).toBe(0);
    const workspaces: { id: string; number: number }[] =
      await api("/workspaces");
    const inboxOf = (id: string) =>
      `${origin}/w/${workspaces.find((w) => w.id === id)!.number}/inbox`;
    await expect(page).toHaveURL(inboxOf(joined.id));
    // Back leads through the inbox from before, now without the used link.
    await page.goBack();
    await expect(replyBox(page)).toBeVisible();
    expect(page.url()).not.toContain("invite");
    await page.goBack();
    await expect(page).toHaveURL(inboxOf(base.split("/")[2]));
    await expect.poll(() => depth(page)).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });

  test("Back during a save keeps the dialog", async ({ page }) => {
    await setup(page);
    await openChat(page);
    await replyBox(page).fill("/");
    await page.getByRole("button", { name: "Create a quick response" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Create", exact: true }).click();
    await dialog.getByLabel("Name the Quick Response").fill("welcome");
    await dialog.getByLabel("Enter your Quick Response").fill("Welcome!");
    const release = await hold(page, "**/quick-replies");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Saving…" })).toBeVisible();
    for (const steps of [-1, -1]) {
      await expect.poll(() => depth(page)).toBe(2);
      await page.evaluate((delta) => {
        const landed = new Promise((resolve) =>
          window.addEventListener("popstate", resolve, { once: true }),
        );
        history.go(delta);
        return landed.then(() => {});
      }, steps);
      await expect.poll(() => depth(page)).toBe(2);
      await expect(dialog.getByLabel("Name the Quick Response")).toHaveValue(
        "welcome",
      );
    }
    release();
    await expect(dialog.getByText("welcome", { exact: true })).toBeVisible();
    await expect.poll(() => depth(page)).toBe(2);
    await page.evaluate(() => history.go(-2));
    await expect(row(page)).toContainText("Draft: /");
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => depth(page)).toBe(0);
  });

  /**
   * Opens a chat with a draft, then signs the account out in another tab. The
   * page's document takes a second to arrive, and `act` runs in the page while
   * its reload waits, because Playwright cannot act on a page that is reloading.
   */
  async function signOutElsewhere(
    page: Page,
    act: "close chat" | "Back",
    dialogOpen = false,
  ) {
    // Registered before the app's own listener, so it marks the moment the page
    // could know. The server may end the event stream earlier, which is normal.
    const marker = "session changed elsewhere";
    await page.addInitScript((marker) => {
      new BroadcastChannel("relay-session").onmessage = () =>
        console.log(marker);
    }, marker);
    await setup(page, { ownAccount: true });
    await openChat(page);
    await replyBox(page).fill("Private draft");
    await expect.poll(() => depth(page)).toBe(1);
    if (dialogOpen) {
      await openHistory(page);
      await expect.poll(() => depth(page)).toBe(2);
    }
    const other = await page.context().newPage();
    await other.goto("/");
    let requests: string[] = [];
    page.on("console", (message) => {
      if (message.text() === marker) requests = [];
    });
    let sent: string[] | undefined;
    await page.route(page.url(), async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      sent ??= [...requests];
      await route.continue().catch(() => {}); // Cancelled by a newer reload.
    });
    await page.evaluate((act) => {
      new BroadcastChannel("relay-session").onmessage = () => {
        setTimeout(() => {
          const fields = [...document.querySelectorAll("textarea, input")];
          sessionStorage.setItem(
            "waiting",
            JSON.stringify({
              text: document.body.innerText,
              fields: fields.length,
              dialogs: document.querySelectorAll('[role="dialog"]').length,
            }),
          );
          if (act === "Back") history.back();
          else
            document
              .querySelector<HTMLButtonElement>(
                '[aria-label="Back to conversations"]',
              )
              ?.click();
        }, 200);
      };
    }, act);
    await other.getByRole("button", { name: "Account menu" }).click();
    page.on("request", (request) => {
      if (request.url().includes("/api/")) requests.push(request.url());
    });
    await other.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page.getByLabel("Work email")).toBeVisible();
    return {
      sent,
      waiting: await page.evaluate(() =>
        JSON.parse(sessionStorage.getItem("waiting")!),
      ),
    };
  }

  test("closing a chat does not stop the reload after a sign-out elsewhere", async ({
    page,
  }) => {
    await signOutElsewhere(page, "close chat");
  });

  test("a sign-out elsewhere clears the screen before the reload ends", async ({
    page,
  }) => {
    const { sent, waiting } = await signOutElsewhere(page, "close chat", true);
    expect(waiting).toEqual({
      text: expect.stringMatching(/^Reloading…\s+Reload$/),
      fields: 0,
      dialogs: 0,
    });
    expect(sent).toEqual([]);
  });

  test("Back during the reload after a sign-out elsewhere still signs out", async ({
    page,
  }) => {
    await signOutElsewhere(page, "Back");
    await expect(row(page)).toHaveCount(0);
  });

  /**
   * Tells the page that the session changed, and drops the first `drops` of the
   * reloads that follow. Returns how many reloads the page has started.
   */
  async function changeSession(page: Page, drops: number) {
    let reloads = 0;
    await page.route(page.url(), (route) =>
      ++reloads > drops ? route.continue() : route.abort("aborted"),
    );
    await page.evaluate(() =>
      new BroadcastChannel("relay-session").postMessage("changed"),
    );
    await expect(page.getByText("Reloading…")).toBeVisible();
    return () => reloads;
  }

  test("a dropped reload after a session change gets one more try", async ({
    page,
  }) => {
    await setup(page);
    await openChat(page);
    const reloads = await changeSession(page, 1);
    await expect(replyBox(page)).toBeVisible();
    expect(reloads()).toBe(2);
  });

  test("further session messages start no further reloads", async ({
    page,
  }) => {
    await setup(page);
    await openChat(page);
    const reloads = await changeSession(page, 9);
    for (let message = 0; message < 3; message++) {
      await page.waitForTimeout(200);
      await page.evaluate(() =>
        new BroadcastChannel("relay-session").postMessage("changed"),
      );
    }
    // Longer than the wait between two tries.
    await page.waitForTimeout(3000);
    expect(reloads()).toBe(2);
  });

  test("a restored Reloading page reloads", async ({ page }) => {
    await setup(page);
    await openChat(page);
    const reloads = await changeSession(page, 2);
    await expect.poll(reloads).toBe(2);
    // Longer than the wait between two tries, so a loop would show here.
    await page.waitForTimeout(3000);
    expect(reloads()).toBe(2);
    // Playwright turns the back/forward cache off, so only the event is real.
    const show = (persisted: boolean) =>
      page.evaluate((persisted) => {
        window.dispatchEvent(
          new PageTransitionEvent("pageshow", { persisted }),
        );
      }, persisted);
    await show(false);
    await page.waitForTimeout(500);
    expect(reloads()).toBe(2);
    await show(true);
    await expect(replyBox(page)).toBeVisible();
    expect(reloads()).toBe(3);
  });

  test("Back closes a dialog on another page and keeps its scroll position", async ({
    page,
  }) => {
    await setup(page);
    await page.goto("/");
    await openPage(page, "Workspace settings");
    const opener = page.getByRole("button", { name: "New workspace" });
    await expect(opener).toBeVisible();
    // Short enough for the page itself to scroll.
    await page.setViewportSize({ width: 390, height: 600 });
    const scrollTop = () => page.evaluate(() => window.scrollY);
    await page.evaluate(() => window.scrollTo(0, 40));
    expect(await scrollTop()).toBe(40);
    for (const close of ["Back", "Escape"]) {
      await opener.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect.poll(() => depth(page)).toBe(1);
      if (close === "Back") await page.goBack();
      else await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect.poll(() => depth(page)).toBe(0);
      await expect(opener).toBeFocused();
      expect(await scrollTop()).toBe(40);
    }
  });

  test("crossing 720 px switches device Back on and off", async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 721, height: 800 });
    await openChat(page);
    await replyBox(page).fill("Keep me");
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Go offline" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    expect(await layers(page)).toBe(0);
    const entries = await page.evaluate(() => history.length);

    await page.setViewportSize({ width: 720, height: 800 });
    await expect.poll(() => depth(page)).toBe(2);
    await page.setViewportSize({ width: 721, height: 800 });
    await expect.poll(() => layers(page)).toBe(0);
    await expect(dialog).toBeVisible();

    await page.setViewportSize({ width: 720, height: 800 });
    await expect.poll(() => depth(page)).toBe(2);
    expect(await page.evaluate(() => history.length)).toBe(entries + 1);
    // The dialog is on top, although it comes before the chat in the page.
    await page.goBack();
    await expect(dialog).toHaveCount(0);
    await expect(replyBox(page)).toHaveValue("Keep me");
    await page.goBack();
    await expect(replyBox(page)).toHaveCount(0);
    await expect(row(page)).toContainText("Draft: Keep me");
  });
});

test("scrolling up wins over a message or image that arrives", async ({
  page,
}) => {
  // Lets a test change the page before the scroll event reports the reader.
  await page.addInitScript(() => {
    const held = window as unknown as { holdScroll: boolean };
    addEventListener(
      "scroll",
      (e) => held.holdScroll && e.stopImmediatePropagation(),
      true,
    );
  });
  const hold = (value: boolean) =>
    page.evaluate(
      (value) =>
        ((window as unknown as { holdScroll: boolean }).holdScroll = value),
      value,
    );
  const { api, base } = await openLongChat(page);
  const history = page.getByLabel("Message history");
  const fromLatest = () =>
    history.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop);
  const latest = page.getByRole("button", { name: "Jump to latest" });
  const reading = bubbles(page).nth(15);
  const top = async () => (await reading.boundingBox())!.y;
  const scrollUp = () => history.evaluate((e) => (e.scrollTop -= 120));

  await expect.poll(fromLatest).toBeLessThan(3);
  let start = await top();
  // An image that loads makes its message taller.
  await history.evaluate((e) => {
    const bubbles = e.querySelectorAll<HTMLElement>(".bubble");
    e.scrollTop -= 120;
    bubbles[bubbles.length - 1].style.minHeight = "300px";
  });
  await expect(latest).toBeVisible();
  expect((await top()) - start).toBeCloseTo(120, 0);

  await latest.click();
  await expect.poll(fromLatest).toBeLessThan(3);
  start = await top();
  await hold(true);
  await scrollUp();
  await api(`${base}/fake/inbound`, "POST", {
    id: crypto.randomUUID(),
    name: "Test Customer",
    phone: "919876541234",
    body: "One more thing",
  });
  await expect(bubbles(page)).toHaveCount(22);
  await hold(false);
  await expect(latest).toBeVisible();
  expect((await top()) - start).toBeCloseTo(120, 0);
});

const longName = "Venkatanarasimharajuvaripeta Traders";
const chatSheet = (page: Page, name: string) =>
  page.getByRole("dialog", { name, exact: true });
const moreButton = (page: Page) =>
  page.getByRole("button", { name: "More conversation actions", exact: true });
/** Controls inside an element that are smaller than 44 px either way. */
const smallControls = (element: Locator) =>
  element.locator("button:visible").evaluateAll((controls) =>
    controls
      .filter((control) => {
        const { width, height } = control.getBoundingClientRect();
        return width < 44 || height < 44;
      })
      .map((c) => c.getAttribute("aria-label") || c.textContent),
  );

for (const width of [320, 390])
  test.describe(`the phone chat header at ${width}px`, () => {
    test.use({
      viewport: { width, height: width === 320 ? 568 : 844 },
      hasTouch: true,
      isMobile: true,
    });

    test("the phone header stays on one row", async ({ page }) => {
      await setup(page, { names: [longName] });
      await openChat(page, longName);
      const header = page.locator(".thread-header");
      const buttons = (action: string) =>
        [
          "Back to conversations",
          "Contact details",
          action,
          "More conversation actions",
        ].map((name) => header.getByRole("button", { name, exact: true }));
      const check = async (action: string, left: string | RegExp) => {
        await expect(header.getByRole("button")).toHaveCount(4);
        for (const button of buttons(action))
          await expect(button).toBeInViewport({ ratio: 1 });
        expect(await smallControls(header)).toEqual([]);
        expect((await header.boundingBox())!.height).toBeLessThanOrEqual(64);
        await expect(header.getByText(action, { exact: true })).toBeVisible();
        const time = header.getByText(left);
        await expect(time).toBeVisible();
        expect(await time.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(
          true,
        );
        // Next to each other, not on top of each other.
        const edges = [];
        for (const button of buttons(action))
          edges.push((await button.boundingBox())!);
        for (const [i, box] of edges.slice(1).entries())
          expect(box.x).toBeGreaterThanOrEqual(edges[i].x + edges[i].width);
      };
      await check("Resolve", /^\d+[hm] left to reply$/);
      await header.getByRole("button", { name: "Resolve" }).tap();
      await check("Reopen", /^\d+[hm] left to reply$/);
      await header.getByRole("button", { name: "Reopen" }).tap();
      await check("Resolve", /^\d+[hm] left to reply$/);

      // The list and the open chat's own copy of it.
      await page.route(/\/conversations(\?|\/[\w-]{36}$)/, async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        const response = await route.fetch();
        const json = await response.json();
        const expire = (chat: object) => ({
          ...chat,
          last_inbound: "2020-01-01T00:00:00Z",
        });
        await route.fulfill({
          response,
          json: Array.isArray(json) ? json.map(expire) : expire(json),
        });
      });
      await openChat(page, longName, true);
      await check("Resolve", "Reply window closed");
      await header.getByRole("button", { name: "Resolve" }).tap();
      await check("Reopen", "Reply window closed");
      await page.unrouteAll({ behavior: "ignoreErrors" });
    });

    test("chat actions work from sheets", async ({ page }) => {
      await setup(page, { names: [longName] });
      await page.goto("about:blank");
      await openChat(page, longName);
      await expect.poll(() => depth(page)).toBe(1);
      const entries = await page.evaluate(() => history.length);
      const more = moreButton(page);
      const actions = chatSheet(page, "Chat actions");
      const { width, height } = page.viewportSize()!;

      const name = page
        .locator(".thread-header")
        .getByRole("heading", { name: longName });
      const box = (await name.boundingBox())!;
      await page.touchscreen.tap(box.x + 20, box.y + box.height / 2);
      await expect
        .poll(() => bounds(contactDialog(page)))
        .toEqual([0, 0, width, height]);
      await expect(contactDialog(page).getByText(longName)).toBeVisible();
      await page.goBack();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(contactTrigger(page)).toBeFocused();

      await more.tap();
      await expect(actions.getByRole("button")).toHaveText([
        "Assigned to You",
        "Contact details",
        "Conversation history",
        "Close",
      ]);
      await expect(actions).toBeInViewport({ ratio: 1 });
      expect(await smallControls(actions)).toEqual([]);
      await actions.getByRole("button", { name: "Close" }).tap();
      await expect(actions).toHaveCount(0);
      await expect(more).toBeFocused();

      await assignAgent(page, "Unassigned");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(more).toBeFocused();
      await expect(
        page
          .getByLabel("Message history")
          .getByText(/^Conversation unassigned from/),
      ).toBeVisible();
      await more.tap();
      await expect(
        actions.getByRole("button", { name: /^Assigned to/ }),
      ).toHaveText("Assigned to Unassigned");
      await page.keyboard.press("Escape");
      await expect(actions).toHaveCount(0);

      for (const [item, title] of [
        ["Assigned to", "Assign chat"],
        ["Contact details", "Contact details"],
        ["Conversation history", "Conversation history"],
      ] as const) {
        const sheet = chatSheet(page, title);
        await chooseMore(page, item);
        await expect(sheet).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(1);
        await expect(sheet.locator(":focus")).toHaveCount(1);
        if (item === "Assigned to") {
          await expect(sheet).toBeInViewport({ ratio: 1 });
          expect(await smallControls(sheet)).toEqual([]);
        }
        // The sheet took over More's own entry.
        await expect.poll(() => depth(page)).toBe(2);
        expect(await page.evaluate(() => history.length)).toBe(entries + 1);
        await page.goBack();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(more).toBeFocused();
        await expect(replyBox(page)).toBeVisible();
        await expect.poll(() => depth(page)).toBe(1);
      }
      await page.goBack();
      await expect(replyBox(page)).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL("about:blank");
    });
  });

const addButton = (page: Page) =>
  page.getByRole("button", { name: "Add to message", exact: true });
const composer = (page: Page) => page.locator(".message-composer");
const sendReply = (page: Page) =>
  page.getByRole("button", { name: "Send reply", exact: true });
const noteMode = (page: Page) =>
  page.getByRole("button", { name: "Private note", exact: true });
const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `Line ${i + 1}`).join("\n");
const bubbles = (page: Page) =>
  page.getByLabel("Message history").locator(".bubble");
/** Fills the chat until it scrolls, and opens it. */
async function openLongChat(page: Page) {
  const { api, base } = await setup(page, { names: ["Test Customer"] });
  const phone = "919876541234";
  for (let i = 0; i < 20; i++)
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name: "Test Customer",
      phone,
      body: `Message ${i}\nIs my order ready?`,
    });
  await openChat(page);
  await expect(bubbles(page)).toHaveCount(21);
  return { api, base };
}
/** Everything that has to stay in reach above a keyboard. */
async function expectReady(page: Page) {
  await expect(sendReply(page)).toBeInViewport({ ratio: 1 });
  await expect(replyBox(page)).toBeInViewport({ ratio: 1 });
  await expect(bubbles(page).last()).toBeInViewport({ ratio: 1 });
  const latest = (await bubbles(page).last().boundingBox())!;
  const bar = (await composer(page).boundingBox())!;
  expect(latest.y + latest.height).toBeLessThanOrEqual(bar.y);
}

for (const [width, height] of [
  [320, 568],
  [390, 844],
])
  test.describe(`the phone composer at ${width}px`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    for (const sizing of ["content", "fixed"])
      test(`the phone composer is compact with ${sizing} sizing`, async ({
        page,
      }) => {
        // Browsers without field-sizing need the height set for them.
        if (sizing === "fixed")
          await page.addInitScript(() => {
            const supports = CSS.supports.bind(CSS);
            CSS.supports = (...query: [string, string?]) =>
              !query[0].includes("field-sizing") &&
              supports(...(query as [string, string]));
            addEventListener("DOMContentLoaded", () => {
              const style = document.createElement("style");
              style.textContent = "textarea{field-sizing:fixed!important}";
              document.head.append(style);
            });
          });
        await openLongChat(page);
        const box = composer(page);
        const height = async (part: Locator) =>
          (await part.boundingBox())!.height;
        expect(await height(box)).toBeLessThanOrEqual(120);
        for (const button of [
          page.getByRole("button", { name: "Reply", exact: true }),
          noteMode(page),
          addButton(page),
          sendReply(page),
        ])
          await expect(button).toBeInViewport({ ratio: 1 });
        await expect(box.getByRole("button")).toHaveCount(4);
        expect(await smallControls(box)).toEqual([]);
        expect(await height(replyBox(page))).toBe(44);

        await replyBox(page).fill(lines(6));
        await expect.poll(() => height(replyBox(page))).toBeGreaterThan(120);
        expect(await height(replyBox(page))).toBeLessThanOrEqual(168);
        await expectReady(page);
        await replyBox(page).fill(lines(30));
        await expect.poll(() => height(replyBox(page))).toBe(160);
        expect(
          await replyBox(page).evaluate((e) => e.scrollHeight > e.clientHeight),
        ).toBe(true);
        await expectReady(page);
        await replyBox(page).fill("");
        await expect.poll(() => height(replyBox(page))).toBe(44);
        await expectReady(page);

        // A long line wraps differently after the screen turns.
        await replyBox(page).fill("word ".repeat(22).trim());
        const upright = await height(replyBox(page));
        await page.setViewportSize({ width: 844, height: 390 });
        await expect.poll(() => height(replyBox(page))).toBeLessThan(upright);
      });

    test("a private note does not look like a reply", async ({ page }) => {
      await setup(page);
      await openChat(page);
      const look = () =>
        composer(page).evaluate((bar) => [
          getComputedStyle(bar).backgroundColor,
          getComputedStyle(bar.querySelector('[type="submit"]')!)
            .backgroundColor,
        ]);
      const reply = await look();
      await noteMode(page).tap();
      // The colours fade in.
      await expect.poll(async () => (await look())[1]).toBe("rgb(138, 97, 0)");
      const note = await look();
      expect(note[0]).not.toBe(reply[0]);
      expect(note[1]).not.toBe(reply[1]);
      await expect(sendReply(page)).toHaveCount(0);
      await noteBox(page).fill("For the team");
      await expect(
        composer(page).getByText("Only your team can see this"),
      ).toBeInViewport({ ratio: 1 });
      const send = page.getByRole("button", { name: "Add note", exact: true });
      await expect(send).toBeInViewport({ ratio: 1 });
      expect(await smallControls(composer(page))).toEqual([]);
      expect((await composer(page).boundingBox())!.height).toBeLessThanOrEqual(
        120,
      );
      await send.tap();
      await expect(bubbles(page).last()).toContainText("For the team");
      await expect(bubbles(page).last()).toHaveClass(/bubble-note/);
    });

    test("the add sheet reaches every tool", async ({ page }) => {
      const { api, base } = await setup(page);
      await api(`${base}/quick-replies`, "POST", {
        name: "welcome",
        body: "Welcome to our shop",
        media_id: "",
      });
      await page.goto("about:blank");
      await openChat(page);
      await expect.poll(() => depth(page)).toBe(1);
      const entries = await page.evaluate(() => history.length);
      const sheet = chatSheet(page, "Add to message");
      const onlyDialog = async (dialog: Locator) => {
        await expect(dialog).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(1);
        await expect.poll(() => depth(page)).toBe(2);
        expect(await page.evaluate(() => history.length)).toBe(entries + 1);
      };
      const back = async () => {
        await page.goBack();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect.poll(() => depth(page)).toBe(1);
      };

      await addButton(page).tap();
      await expect(sheet.getByRole("button")).toHaveText([
        "Attach file",
        "Message templates",
        "Quick replies",
        "Add emoji",
        "Close",
      ]);
      await expect(sheet).toBeInViewport({ ratio: 1 });
      expect(await smallControls(sheet)).toEqual([]);
      await onlyDialog(sheet);
      await back();
      await expect(addButton(page)).toBeFocused();

      // Attaching and emoji stay in the note. The other two are for customers.
      await noteMode(page).tap();
      await (await openChooser(page)).setFiles(png);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(addButton(page)).toBeFocused();
      await expect(composer(page).getByText("Attachment ready")).toBeVisible();
      await expect(noteBox(page)).toBeVisible();
      expect(await smallControls(composer(page))).toEqual([]);

      const picker = chatSheet(page, "Add emoji");
      await noteBox(page).fill("Hello team");
      await noteBox(page).evaluate((box: HTMLTextAreaElement) =>
        box.setSelectionRange(5, 5),
      );
      await openTool(page, "Add emoji");
      await onlyDialog(picker);
      await expect(picker.getByPlaceholder("Search emoji")).toBeVisible();
      // Focus on the search field would open the keyboard over the emoji.
      await expect(picker.getByPlaceholder("Search emoji")).not.toBeFocused();
      await expect(picker).toBeInViewport({ ratio: 1 });
      const tones = picker.getByRole("button", { name: /^Skin tone/ });
      const size = async (button: Locator) => (await bounds(button))!.slice(2);
      await expect(tones).toHaveCount(1);
      expect(await size(tones)).toEqual([44, 44]);
      await tones.tap();
      await expect(tones).toHaveCount(6);
      for (const tone of await tones.all()) {
        await expect(tone).toBeInViewport({ ratio: 1 });
        expect(await size(tone)).toEqual([44, 44]);
      }
      await tones.nth(3).tap();
      await expect(tones).toHaveCount(1);
      await expect(tones).toHaveAccessibleName("Skin tone MEDIUM");
      await back();
      await expect(addButton(page)).toBeFocused();
      await openTool(page, "Add emoji");
      await picker.getByPlaceholder("Search emoji").fill("thumbs up");
      await picker.locator('[data-epr-category="search"] button').first().tap();
      await expect(picker).toHaveCount(0);
      await expect(noteBox(page)).toHaveValue("Hello👍 team");
      await expect(noteBox(page)).toBeFocused();
      await page.keyboard.type("!");
      await expect(noteBox(page)).toHaveValue("Hello👍! team");

      await openTool(page, "Message templates");
      await onlyDialog(chatSheet(page, "Choose a template"));
      await expect(replyBox(page)).toHaveCount(1);
      await back();
      await expect(addButton(page)).toBeFocused();

      await noteMode(page).tap();
      await openTool(page, "Quick replies");
      const library = page.getByRole("dialog", {
        name: "Use a Quick Response",
      });
      await onlyDialog(library);
      await library.getByRole("button", { name: "Use welcome" }).tap();
      await expect(library).toHaveCount(0);
      await expect(replyBox(page)).toHaveValue("Welcome to our shop");
      await expect.poll(() => depth(page)).toBe(1);

      await page.goBack();
      await expect(replyBox(page)).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL("about:blank");
    });

    test("warnings stay visible", async ({ page }) => {
      const { api, base } = await setup(page);
      const above = async (warning: Locator) => {
        await expect(warning).toBeInViewport({ ratio: 1 });
        const box = (await warning.boundingBox())!;
        expect(box.y + box.height).toBeLessThanOrEqual(
          (await replyBox(page).boundingBox())!.y,
        );
        expect(
          await warning.evaluate((e) =>
            parseFloat(getComputedStyle(e).fontSize),
          ),
        ).toBeGreaterThanOrEqual(12);
        await expect(sendReply(page)).toBeInViewport({ ratio: 1 });
        await expect(sendReply(page)).toBeDisabled();
        expect(await smallControls(composer(page))).toEqual([]);
      };
      await openChat(page);
      await replyBox(page).fill("Please check [uncertain]");
      await sendReply(page).tap();
      await expect(page.getByText("Delivery uncertain")).toBeVisible();
      await replyBox(page).fill("One more thing");
      const uncertain = composer(page).getByText(/^Resolve the earlier/);
      await above(uncertain);
      // Above a small phone's keyboard too.
      await page.setViewportSize({ width, height: 320 });
      await above(uncertain);
      await page.setViewportSize({ width, height });

      await page.route(/\/conversations(\?|\/[\w-]{36}$)/, async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        const response = await route.fetch();
        const json = await response.json();
        const expire = (chat: object) => ({
          ...chat,
          last_inbound: "2020-01-01T00:00:00Z",
        });
        await route.fulfill({
          response,
          json: Array.isArray(json) ? json.map(expire) : expire(json),
        });
      });
      await openChat(page, "Test Customer", true);
      const explained = composer(page).getByText("After 24 hours WhatsApp");
      await expect(explained).toBeInViewport({ ratio: 1 });
      await expect(replyBox(page)).toHaveCount(0);
      expect(await smallControls(composer(page))).toEqual([]);
      const choose = page.getByRole("button", { name: "See all" });
      await expect(choose).toBeInViewport({ ratio: 1 });
      await choose.tap();
      await expect(chatSheet(page, "Choose a template")).toBeVisible();
      await page.goBack();
      await expect(choose).toBeFocused();
      await page.unrouteAll({ behavior: "ignoreErrors" });

      // The connection is unknown until this answers.
      await page.route("**/connection", () => {});
      await openChat(page);
      await replyBox(page).fill("Anyone there?");
      await above(composer(page).getByText("WhatsApp is disconnected"));
      await page.unrouteAll({ behavior: "ignoreErrors" });
      expect(await api(`${base}/conversations`)).toHaveLength(2);
    });
  });

test.describe("with a keyboard on screen", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("a shorter page keeps Send and the latest message visible", async ({
    page,
  }) => {
    await openLongChat(page);
    await replyBox(page).tap();
    for (const height of [480, 844, 320, 844]) {
      await page.setViewportSize({ width: 390, height });
      await expectReady(page);
      await expect(replyBox(page)).toBeFocused();
    }
    // Someone reading earlier messages keeps their place.
    const history = page.getByLabel("Message history");
    await history.evaluate((e) => (e.scrollTop = 200));
    await expect(
      page.getByRole("button", { name: "Jump to latest" }),
    ).toBeVisible();
    const reading = bubbles(page).nth(6);
    const top = (await reading.boundingBox())!.y;
    for (const height of [480, 844]) {
      await page.setViewportSize({ width: 390, height });
      await expect(sendReply(page)).toBeInViewport({ ratio: 1 });
      expect((await reading.boundingBox())!.y).toBeCloseTo(top, 0);
    }
  });

  test("a phone held sideways uses the phone layout", async ({ page }) => {
    await openLongChat(page);
    await replyBox(page).fill("Half written");
    const box = await replyBox(page).elementHandle();
    for (const [width, height] of [
      [844, 390],
      [844, 200],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(page.locator(".workspace-shell")).toHaveAttribute(
        "data-screen",
        "phone",
      );
      await expect(row(page)).toBeHidden();
      await expect(rail(page)).toHaveCount(0);
      await expect(addButton(page)).toBeInViewport({ ratio: 1 });
      await expect(sendReply(page)).toBeInViewport({ ratio: 1 });
      expect(await box!.evaluate((e) => e === document.activeElement)).toBe(
        true,
      );
      await expect(replyBox(page)).toHaveValue("Half written");
    }
    // A long text leaves Send on screen even there.
    await replyBox(page).fill(lines(30));
    await page.setViewportSize({ width: 844, height: 200 });
    await expect(sendReply(page)).toBeInViewport({ ratio: 1 });
  });
});

/**
 * Replaces the visual viewport with one that `show` controls, as emulation has no
 * keyboard that covers the page.
 */
async function fakeKeyboard(page: Page) {
  await page.addInitScript(() => {
    const view = Object.assign(new EventTarget(), {
      height: 0,
      offsetTop: 0,
      scale: 1,
    });
    Object.defineProperty(view, "height", {
      get: () => (view as { shown?: number }).shown ?? innerHeight,
    });
    Object.defineProperty(window, "visualViewport", { value: view });
  });
  return (shown?: number, offsetTop = 0, scale = 1, event = "resize") =>
    page.evaluate(
      ({ event, ...change }) => {
        Object.assign(window.visualViewport!, change);
        window.visualViewport!.dispatchEvent(new Event(event));
      },
      { shown, offsetTop, scale, event },
    );
}

for (const [width, height, keyboard] of [
  [390, 844, 336],
  [844, 390, 190],
  [820, 1180, 400],
  [1180, 820, 420],
])
  test.describe(`a keyboard over the page at ${width}px`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("the chat fits the part that shows", async ({ page }) => {
      const show = await fakeKeyboard(page);
      await openLongChat(page);
      const shell = page.locator(".workspace-shell");
      const screen = await shell.getAttribute("data-screen");
      const rest = height - keyboard;
      await replyBox(page).tap();
      const box = await replyBox(page).elementHandle();
      const variables = () =>
        page.evaluate(() =>
          ["--viewport-height", "--viewport-top"].map((name) =>
            document.documentElement.style.getPropertyValue(name),
          ),
        );
      const bottom = async (part: Locator) => {
        const { y, height } = (await part.boundingBox())!;
        return Math.round(y + height);
      };
      expect(await bounds(shell)).toEqual([0, 0, width, height]);

      await show(rest);
      await expect.poll(() => bounds(shell)).toEqual([0, 0, width, rest]);
      expect(await bottom(composer(page))).toBe(rest);
      await expectReady(page);
      // The browser may also move the page to show the text box.
      await show(rest, 40, 1, "scroll");
      await expect.poll(() => bounds(shell)).toEqual([0, 40, width, rest]);
      expect(await bottom(composer(page))).toBe(rest + 40);
      expect(await box!.evaluate((e) => e === document.activeElement)).toBe(
        true,
      );
      await expect(shell).toHaveAttribute("data-screen", screen!);

      // Zooming in shows less of the page without a keyboard.
      await show(rest / 2, 90, 2);
      expect(await variables()).toEqual([`${rest}px`, "40px"]);

      // Turning the screen while zoomed makes the last size wrong.
      await page.setViewportSize({ width: height, height: width });
      await expect.poll(variables).toEqual(["", ""]);
      await expect(sendReply(page)).toBeInViewport({ ratio: 1 });
      await page.setViewportSize({ width, height });
      await expect(shell).toHaveAttribute("data-screen", screen!);

      // Dialogs with a text field keep clear of the keyboard as well.
      await show(rest);
      await openTool(page, "Message templates");
      const picker = chatSheet(page, "Choose a template");
      await expect(picker).toBeVisible();
      await expect.poll(() => bottom(picker)).toBeLessThanOrEqual(rest);
      expect((await picker.boundingBox())!.y).toBeGreaterThanOrEqual(0);
      await page.keyboard.press("Escape");
      await expect(picker).toHaveCount(0);
      if (screen === "phone") {
        await addButton(page).tap();
        await expect
          .poll(() => bottom(chatSheet(page, "Add to message")))
          .toBe(rest);
        await page.goBack();
        await expect(page.getByRole("dialog")).toHaveCount(0);
      }

      await show();
      await expect.poll(() => bounds(shell)).toEqual([0, 0, width, height]);
      await expectReady(page);
      if (screen !== "phone") return;
      await page.getByRole("button", { name: "Back to conversations" }).tap();
      await expect(row(page)).toBeVisible();
      expect(await variables()).toEqual(["", ""]);
      await show(rest);
      expect(await variables()).toEqual(["", ""]);
    });
  });

for (const [width, height] of [
  [390, 844],
  [768, 1024],
  [820, 1180],
  [1180, 820],
])
  test.describe(`touch sizes at ${width}px`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("text fields and list text are readable", async ({ page }) => {
      const { api, base } = await setup(page);
      await api(`${base}/quick-replies`, "POST", {
        name: "welcome",
        body: "Welcome to our shop",
        media_id: "",
      });
      for (const chat of await api(`${base}/conversations`))
        await api(`${base}/conversations/${chat.id}`, "PATCH", {
          tags: ["vip"],
        });
      /** Text in an element, or its fields, that is smaller than `least`. */
      const smallText = (part: Locator, least: number, fields = false) =>
        part.evaluate(
          (root, { least, fields }) =>
            [
              // Hidden ones only carry the value of a menu.
              ...root.querySelectorAll(
                fields ? "input:not([aria-hidden]), textarea" : "*",
              ),
            ]
              .filter(
                (e) =>
                  e.checkVisibility() &&
                  (fields
                    ? !["checkbox", "file", "hidden"].includes(
                        (e as HTMLInputElement).type,
                      )
                    : [...e.childNodes].some(
                        (n) => n.nodeType === 3 && n.textContent!.trim(),
                      )) &&
                  parseFloat(getComputedStyle(e).fontSize) < least,
              )
              .map((e) => e.className || e.tagName),
          { least, fields },
        );
      const check = async (part: Locator) => {
        await expect(part).toBeVisible();
        // While a sheet slides in, sizes come out a fraction too small.
        await part.evaluate((e) =>
          Promise.allSettled(e.getAnimations().map((a) => a.finished)),
        );
        expect.soft(await smallControls(part)).toEqual([]);
        expect.soft(await smallText(part, 16, true)).toEqual([]);
      };
      await page.goto("/");
      const list = page.locator(".thread-list");
      await expect(row(page)).toBeVisible();
      await check(list);
      expect(await smallText(list, 12)).toEqual([]);
      // A tab's label and count must not run into the next tab. The selected
      // tab's count is a badge that hangs over its corner.
      for (const tab of await list.getByRole("tab", { selected: false }).all())
        expect(
          await tab.evaluate((e) => {
            const text = document.createRange();
            text.selectNodeContents(e);
            const [inner, outer] = [text, e].map((part) =>
              part.getBoundingClientRect(),
            );
            return Math.min(inner.left - outer.left, outer.right - inner.right);
          }),
        ).toBeGreaterThanOrEqual(4);

      await row(page).tap();
      await expect(bubbles(page)).toHaveCount(1);
      await check(page.locator(".thread-detail"));
      const dialog = page.getByRole("dialog");
      const close = async () => {
        await page.keyboard.press("Escape");
        await expect(dialog).toHaveCount(0);
      };
      await openContact(page);
      await dialog.getByRole("button", { name: "+ Add tag" }).tap();
      await expect(dialog.getByLabel("Add tag", { exact: true })).toBeVisible();
      await check(dialog);
      await close();
      await openAssignment(page);
      await check(dialog);
      await close();
      await chooseMore(page, "Conversation history");
      await check(dialog);
      await close();
      await openTool(page, "Message templates");
      await expect(dialog.getByRole("listitem").first()).toBeVisible();
      await check(dialog);
      await dialog
        .getByRole("button", { name: /^Order update/ })
        .first()
        .tap();
      await expect(dialog).toHaveCount(0);
      await check(templateReply(page));
      await page.keyboard.press("Escape");
      await expect(templateReply(page)).toHaveCount(0);
      await openTool(page, "Quick replies");
      await expect(
        dialog.getByRole("button", { name: "Use welcome" }),
      ).toBeVisible();
      await check(dialog);
      await dialog.getByRole("button", { name: "Create" }).tap();
      await check(dialog);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      if (width > 720) {
        await moreButton(page).tap();
        const items = page.getByRole("menuitem");
        await expect(items).toHaveCount(2);
        for (const item of await items.all())
          expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await page.keyboard.press("Escape");
        await expect(items).toHaveCount(0);
      }
      await openTool(page, "Add emoji");
      const search = page.getByPlaceholder("Search emoji");
      await expect(search).toBeVisible();
      expect(
        await search.evaluate((e) => parseFloat(getComputedStyle(e).fontSize)),
      ).toBeGreaterThanOrEqual(16);
      // Nine groups share a row, so only their height can reach 44 px.
      for (const button of await page
        .locator(".epr-tone:visible, .epr-cat-btn")
        .all())
        expect((await bounds(button))![3]).toBe(44);
      const emoji = (await page
        .locator("[data-epr-category] button")
        .first()
        .boundingBox())!;
      expect(emoji.width).toBeGreaterThanOrEqual(44);
      expect(emoji.height).toBeGreaterThanOrEqual(44);
    });
  });

test("a mouse keeps the compact sizes on a wide screen", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openChat(page);
  for (const name of ["Quick replies", "Message templates", "Add emoji"])
    expect(
      (await bounds(page.getByRole("button", { name, exact: true })))!.slice(2),
    ).toEqual([32, 32]);
  expect((await bounds(noteMode(page)))![3]).toBe(28);
});

for (const [width, height] of [
  [390, 844],
  [820, 1180],
  [1280, 800],
])
  test.describe(`keyboard alone at ${width}px`, () => {
    test.use({ viewport: { width, height } });

    test("a reply, a note and an assignment keep the focus", async ({
      page,
    }) => {
      await setup(page);
      await page.goto("/");
      const phone = width <= 720;
      const back = page.getByRole("button", { name: "Back to conversations" });
      const press = async (button: Locator, key = "Enter") => {
        // An action that is still running disables most buttons.
        await expect(button).toBeEnabled();
        await button.focus();
        await page.keyboard.press(key);
      };
      await press(row(page));
      await expect(phone ? back : row(page)).toBeFocused();

      await replyBox(page).focus();
      await page.keyboard.type("Typed reply");
      await press(sendReply(page));
      await expect(bubbles(page).last()).toContainText("Typed reply");
      await expect(replyBox(page)).toHaveValue("");
      await expect(replyBox(page)).toBeFocused();

      await press(noteMode(page), "Space");
      await expect(noteMode(page)).toBeFocused();
      await page.keyboard.press("Tab");
      await page.keyboard.type("Typed note");
      await press(page.locator(".message-composer button[type=submit]"));
      await expect(page.locator(".bubble-note")).toContainText("Typed note");
      await expect(noteBox(page)).toBeFocused();

      const opener = phone
        ? moreButton(page)
        : page.getByRole("button", { name: "Manage assignment" });
      await press(opener);
      if (phone)
        await press(
          page.getByRole("dialog").getByRole("button", { name: /^Assigned/ }),
        );
      const agent = page.getByRole("combobox", { name: "Assign agent" });
      await press(agent);
      await expect(page.getByRole("option", { name: "You" })).toBeFocused();
      await page.keyboard.press("Home");
      await page.keyboard.press("Enter");
      await expect(agent).toHaveText("Unassigned");
      await expect(agent).toBeFocused();
      const auto = page.getByRole("button", { name: "Auto assign" });
      await press(auto);
      await expect(agent).toHaveText("You");
      await expect(auto).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(opener).toBeFocused();

      await press(page.getByRole("button", { name: "Resolve", exact: true }));
      await expect(
        page.getByRole("button", { name: "Reopen", exact: true }),
      ).toBeFocused();
      if (!phone) return;
      // Resolving took the chat out of the open ones.
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("button", { name: "Resolve", exact: true }),
      ).toBeFocused();
      await press(back);
      await expect(row(page)).toBeFocused();
    });
  });

test("an assignment that is saving cannot be changed", async ({ page }) => {
  await setup(page);
  await openChat(page);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let saves = 0;
  await page.route("**/conversations/*", async (route) => {
    const body = route.request().postDataJSON();
    if (body && "assigned_to" in body) {
      saves++;
      await released;
    }
    await route.continue();
  });
  const agent = page.getByRole("combobox", { name: "Assign agent" });
  // Base UI may also keep the other menu ready, hidden.
  const saving = page
    .getByText("Saving…", { exact: true })
    .filter({ visible: true });
  await openAssignment(page);
  await agent.press("Enter");
  await expect(saving).toHaveCount(0);
  await page.getByRole("option", { name: "Unassigned" }).click();
  await expect.poll(() => saves).toBe(1);
  await page.keyboard.press("Escape");

  // Another action that ends first must not end the saving.
  await chooseMore(page, "Conversation history");
  await expect(page.getByRole("dialog")).toContainText("assigned");
  await page.keyboard.press("Escape");
  await openAssignment(page);
  await agent.press("Enter");
  await expect(saving).toBeVisible();
  await expect(page.locator(":focus")).toHaveCount(1);
  await page.getByRole("option", { name: "Unassigned" }).click({ force: true });
  await page.keyboard.press("Escape");
  await expect(agent).toBeFocused();
  release();
  await expect(agent).toHaveText("Unassigned");
  await agent.press("Enter");
  await expect(page.getByRole("option", { name: "You" })).toBeVisible();
  await expect(saving).toHaveCount(0);
  expect(saves).toBe(1);
});

test("a finished action leaves someone who moved on alone", async ({
  page,
}) => {
  await setup(page);
  await openChat(page);
  const words = page.locator(".bubble-inbound").getByText("Hello support");
  const selected = () => page.evaluate(() => String(getSelection()).trim());
  const release = await hold(page, "**/messages");
  await replyBox(page).fill("On its way");
  await replyBox(page).press("Enter");
  await words.dblclick();
  const word = await selected();
  expect(word).not.toBe("");
  release();
  await expect(replyBox(page)).toHaveValue("");
  await expect(noteMode(page)).toBeEnabled();
  expect(await selected()).toBe(word);
  await expect(page.locator("body")).toBeFocused();

  let resolved = () => {};
  const saved = new Promise<void>((resolve) => (resolved = resolve));
  await page.route("**/conversations/*", async (route) => {
    if (route.request().postDataJSON()?.status) await saved;
    await route.continue();
  });
  await page
    .getByRole("button", { name: "Resolve", exact: true })
    .press("Enter");
  await expect(noteMode(page)).toBeDisabled();
  await words.dblclick();
  resolved();
  await expect(
    page.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeEnabled();
  expect(await selected()).toBe(word);
  await expect(page.locator("body")).toBeFocused();
});

test("focus has a place when the closed chat has left the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { api, base } = await setup(page);
  const heading = page.getByRole("heading", { name: "Team Inbox" });
  const back = page.getByRole("button", { name: "Back to conversations" });
  await page.goto("/");
  await row(page).press("Enter");
  await page
    .getByRole("button", { name: "Resolve", exact: true })
    .press("Enter");
  await expect(
    page.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeEnabled();
  await back.press("Enter");
  await expect(row(page)).toHaveCount(0);
  await expect(heading).toBeFocused();

  // Its row can also go a moment after the list appears.
  await row(page, "Another Customer").press("Enter");
  await back.press("Enter");
  await expect(row(page, "Another Customer")).toBeFocused();
  const [open] = await api(`${base}/conversations?status=open`);
  await api(`${base}/conversations/${open.id}`, "PATCH", { status: "closed" });
  await expect(row(page, "Another Customer")).toHaveCount(0);
  await expect(heading).toBeFocused();
});

test("forced colours show what is selected and where Send is", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await setup(page);
  await openChat(page);
  const style = (part: Locator, name: string) =>
    part.evaluate(
      (e, name) => getComputedStyle(e).getPropertyValue(name),
      name,
    );
  for (const part of [
    page.locator(".composer-mode [aria-pressed=true]"),
    page.locator(".nav-item.active"),
  ])
    expect(await style(part, "outline-style")).toBe("solid");
  expect(await style(row(page), "border-left-width")).toBe("4px");
  expect(await style(sendReply(page), "border-top-width")).toBe("1px");
  // Transparent borders, which widen the emoji buttons, would be painted.
  await page.setViewportSize({ width: 820, height: 1180 });
  await openTool(page, "Add emoji");
  for (const part of [
    page.locator(".epr-tone:visible"),
    page.locator(".epr-cat-btn").first(),
  ])
    expect(await style(part, "border-top-color")).toBe("rgba(0, 0, 0, 0)");
});

test.describe("inside a phone sheet", () => {
  test.use({
    viewport: { width: 320, height: 568 },
    hasTouch: true,
    isMobile: true,
  });

  test("a long teammate email leaves its label on one line", async ({
    page,
  }) => {
    await setup(page);
    const id = crypto.randomUUID();
    const email = `${"venkatanarasimharajuvaripeta".repeat(2)}@example.test`;
    await page.route(/\/members$/, async (route) => {
      const response = await route.fetch();
      const members: object[] = await response.json();
      const teammate = { ...members[0], id, email, name: "", role: "agent" };
      await route.fulfill({ response, json: [...members, teammate] });
    });
    await page.route(/\/conversations\/[\w-]{36}$/, async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const response = await route.fetch();
      const chat = await response.json();
      await route.fulfill({ response, json: { ...chat, assigned_to: id } });
    });
    await openChat(page);
    await moreButton(page).tap();
    const item = chatSheet(page, "Chat actions").getByRole("button", {
      name: `Assigned to ${email}`,
    });
    await expect(item).toBeVisible();
    const { lines, value, over } = await item.evaluate((button) => {
      const label = document.createRange();
      label.selectNode(
        [...button.childNodes].find((node) => node.nodeType === 3)!,
      );
      const value = button.querySelector(".more-sheet-value")!;
      return {
        lines: label.getClientRects().length,
        value: value.scrollWidth > value.clientWidth,
        over: button.scrollWidth > button.clientWidth,
      };
    });
    expect({ lines, value, over }).toEqual({
      lines: 1,
      value: true,
      over: false,
    });
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("history shows that it is loading or has failed", async ({ page }) => {
    await setup(page);
    await openChat(page);
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    let fail = true;
    await page.route(/\/audit$/, async (route) => {
      if (!fail) return route.continue();
      await waiting;
      await route.fulfill({ status: 503, json: { detail: "History is down" } });
    });
    await chooseMore(page, "Conversation history");
    const sheet = chatSheet(page, "Conversation history");
    await expect(sheet.getByRole("status")).toHaveText("Loading history…");
    answer();
    await expect(sheet.getByRole("alert")).toHaveText("History is down");
    await expect(sheet.getByRole("status")).toHaveCount(0);
    fail = false;
    await sheet.getByRole("button", { name: "Retry" }).tap();
    await expect(sheet.locator("time").first()).toBeVisible();
    await expect(sheet.getByRole("alert")).toHaveCount(0);
  });

  test("contact details say why a tag stayed", async ({ page }) => {
    const { api, base } = await setup(page);
    for (const chat of await api(`${base}/conversations`))
      await api(`${base}/conversations/${chat.id}`, "PATCH", {
        tags: ["wholesale"],
      });
    await openChat(page);
    await page.route(/\/conversations\/[\w-]{36}$/, (route) =>
      route.request().postDataJSON()?.tags
        ? route.fulfill({ status: 503, json: { detail: "Tags are down" } })
        : route.continue(),
    );
    await contactTrigger(page).tap();
    const tag = contactDialog(page).getByRole("button", {
      name: "Remove tag wholesale",
    });
    await tag.tap();
    await expect(contactDialog(page).getByRole("alert")).toHaveText(
      "Tags are down",
    );
    await expect(tag).toBeVisible();
    // It belongs to that attempt, not to the next visit.
    await page.goBack();
    await expect(contactDialog(page)).toHaveCount(0);
    await contactTrigger(page).tap();
    await expect(tag).toBeVisible();
    await expect(contactDialog(page).getByRole("alert")).toHaveCount(0);
  });

  test("losing access closes the Assign sheet too", async ({ page }) => {
    const { api, base } = await setup(page);
    await page.goto("about:blank");
    await openChat(page);
    await chooseMore(page, "Assigned to");
    await expect(chatSheet(page, "Assign chat")).toBeVisible();
    await expect.poll(() => depth(page)).toBe(2);
    await page.route(/\/conversations\/[\w-]{36}$/, (route) =>
      route.fulfill({ status: 404, json: { detail: "Not found" } }),
    );
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name: "Test Customer",
      phone: "919876541234",
      body: "Still there?",
    });
    await expect(page.getByText("no longer available to you")).toBeVisible();
    await expect(row(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator('[data-slot="dialog-overlay"]')).toHaveCount(0);
    await expect.poll(() => depth(page)).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });
});

test("turning the screen swaps the header and keeps contact details", async ({
  page,
}) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openChat(page);
  const manage = page.getByRole("button", { name: "Manage assignment" });
  // Wider screens have a menu and a popover instead of these sheets.
  for (const item of ["", "Assigned to"] as const) {
    if (item) await chooseMore(page, item);
    else await moreButton(page).click();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await page.setViewportSize({ width: 820, height: 1180 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(manage).toBeVisible();
    await expect(moreButton(page)).toBeFocused();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(manage).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  // So do the composer's tools.
  for (const emoji of [false, true]) {
    if (emoji) await openTool(page, "Add emoji");
    else await addButton(page).click();
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await page.setViewportSize({ width: 820, height: 1180 });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Add emoji", exact: true }),
    ).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(addButton(page)).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await chooseMore(page, "Contact details");
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect
    .poll(() => bounds(contactDialog(page)))
    .toEqual([480, 0, 340, 1180]);
  await page.keyboard.press("Escape");
  await expect(contactDialog(page)).toHaveCount(0);
  await expect(moreButton(page)).toBeFocused();
});

const bar = (page: Page) =>
  page.getByRole("navigation", { name: "Main navigation" });
const barButton = (page: Page, name: string) =>
  bar(page).getByRole(name === "More" ? "button" : "link", {
    name,
    exact: true,
  });
const moreSheet = (page: Page) =>
  page.getByRole("dialog", { name: "More", exact: true });
const pageTitle = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 1 });

test.describe("phone navigation", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("phone navigation reaches every page", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    await expect(bar(page).locator("a, button")).toHaveText([
      /Inbox$/,
      "Contacts",
      "Automations",
      "More",
    ]);
    await expect(rail(page)).toHaveCount(0);
    // Both customers are waiting, and the count is not only a picture.
    await expect(barButton(page, "Team Inbox")).toHaveAccessibleDescription(
      "2 unread messages",
    );
    for (const button of await bar(page).locator("a, button").all()) {
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
    const current = bar(page).locator('[aria-current="page"]');
    for (const [name, title] of [
      ["Contacts", "Contacts"],
      ["Automations", "WhatsApp templates"],
      ["Team Inbox", "Team Inbox"],
    ]) {
      await barButton(page, name).click();
      await expect(pageTitle(page, title)).toBeVisible();
      await expect(barButton(page, name)).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(current).toHaveCount(1);
    }
    for (const [name, title] of [
      ["Campaigns", "Campaigns"],
      ["Reports", "Team performance"],
      ["Workspace settings", "Settings"],
    ]) {
      await barButton(page, "More").click();
      await expect(moreSheet(page).locator("a, button")).toHaveText([
        "Campaigns",
        "Reports",
        "Settings",
        "Close",
      ]);
      const link = moreSheet(page).getByRole("link", { name, exact: true });
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await link.click();
      await expect(moreSheet(page)).toHaveCount(0);
      await expect(pageTitle(page, title)).toBeVisible();
      await expect(barButton(page, "More")).toHaveAttribute(
        "aria-current",
        "page",
      );
      await expect(current).toHaveCount(1);
      await barButton(page, "More").click();
      await expect(
        moreSheet(page).getByRole("link", { name, exact: true }),
      ).toHaveAttribute("aria-current", "page");
      await page.keyboard.press("Escape");
      await expect(moreSheet(page)).toHaveCount(0);
    }
  });

  test("agents do not see Reports", async ({ page }) => {
    await setup(page);
    // A real agent needs another account, and this is about the menu alone.
    await page.route("**/api/v1/workspaces", async (route) => {
      const response = await route.fetch();
      const workspaces: object[] = await response.json();
      await route.fulfill({
        response,
        json: workspaces.map((w) => ({ ...w, role: "agent" })),
      });
    });
    await page.goto("/");
    await openPage(page, "Automations");
    await expect(pageTitle(page, "Automations")).toBeVisible();
    await expect(barButton(page, "Automations")).toHaveAttribute(
      "aria-current",
      "page",
    );
    await barButton(page, "More").click();
    await expect(moreSheet(page).locator("a, button")).toHaveText([
      "Campaigns",
      "Settings",
      "Close",
    ]);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });

  test("the More sheet leaves no extra Back step", async ({ page }) => {
    await setup(page);
    await page.goto("about:blank");
    await page.goto("/");
    const more = barButton(page, "More");
    for (const close of ["Back", "Escape", "outside", "Close"]) {
      await more.click();
      await expect(moreSheet(page)).toBeVisible();
      await expect.poll(() => depth(page)).toBe(1);
      if (close === "Back") await page.goBack();
      else if (close === "Escape") await page.keyboard.press("Escape");
      else if (close === "outside") await page.mouse.click(195, 100);
      else await moreSheet(page).getByRole("button", { name: close }).click();
      await expect(moreSheet(page)).toHaveCount(0);
      await expect.poll(() => depth(page)).toBe(0);
      await expect(more).toBeFocused();
    }
    await openPage(page, "Campaigns");
    await expect(moreSheet(page)).toHaveCount(0);
    await expect(pageTitle(page, "Campaigns")).toBeVisible();
    await expect.poll(() => depth(page)).toBe(0);
    // One Back returns to the inbox, past the entry that the sheet had.
    await page.goBack();
    await expect(pageTitle(page, "Team Inbox")).toBeVisible();
    await expect.poll(() => depth(page)).toBe(0);
    await page.goBack();
    await expect(page).toHaveURL("about:blank");
  });

  test("the bars hide while a chat is open", async ({ page }) => {
    const { api, base } = await setup(page);
    await openChat(page);
    const topBar = page.getByRole("banner");
    const back = page.getByRole("button", { name: "Back to conversations" });
    for (const leave of [() => back.click(), () => page.goBack()]) {
      await expect(topBar).toBeHidden();
      await expect(bar(page)).toBeHidden();
      // The chat takes the whole screen.
      expect(await bounds(page.locator(".thread-detail"))).toEqual([
        0, 0, 390, 844,
      ]);
      await expect.poll(() => depth(page)).toBe(1);
      await leave();
      await expect(topBar).toBeVisible();
      await expect(bar(page)).toBeInViewport({ ratio: 1 });
      await row(page).click();
    }
    // The bars also return when the inbox closes the chat itself.
    await expect(bar(page)).toBeHidden();
    await page.route("**/conversations/*", (route) =>
      route.fulfill({ status: 404, json: { detail: "Not found" } }),
    );
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name: "Test Customer",
      phone: "919876541234",
      body: "Anyone there?",
    });
    await expect(page.getByText("no longer available")).toBeVisible();
    await expect(bar(page)).toBeVisible();
  });

  test("the last control on a page clears the bottom bar", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    await openPage(page, "Workspace settings");
    await expect(pageTitle(page, "Settings")).toBeVisible();
    for (const [width, height] of [
      [390, 500],
      [320, 500],
    ]) {
      await page.setViewportSize({ width, height });
      const last = page.locator("main button:visible").last();
      await page.evaluate(() =>
        window.scrollTo(0, document.documentElement.scrollHeight),
      );
      expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      const clear = async () => {
        const box = (await last.boundingBox())!;
        return box.y + box.height <= (await bar(page).boundingBox())!.y;
      };
      expect(await clear()).toBe(true);
      await expect(bar(page)).toBeInViewport({ ratio: 1 });
      // Focus on the bar itself leaves the page where it is.
      await page.evaluate(() => window.scrollTo(0, 20));
      await barButton(page, "Contacts").focus();
      expect(await page.evaluate(() => window.scrollY)).toBe(20);
      // Focus must not rest on a control that the bar covers either.
      await last.evaluate((control) => {
        control.blur();
        window.scrollBy(
          0,
          control.getBoundingClientRect().bottom - innerHeight,
        );
      });
      expect(await clear()).toBe(false);
      await last.focus();
      await expect.poll(clear).toBe(true);
    }
  });

  test("a page opens at its top", async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 390, height: 500 });
    await page.goto("/");
    const scrollTop = () => page.evaluate(() => window.scrollY);
    for (const [name, title] of [
      ["Contacts", "Contacts"],
      ["Campaigns", "Campaigns"],
    ]) {
      await openPage(page, "Workspace settings");
      await expect(pageTitle(page, "Settings")).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 200));
      expect(await scrollTop()).toBe(200);
      await openPage(page, name);
      await expect(pageTitle(page, title)).toBeVisible();
      await expect.poll(() => depth(page)).toBe(0);
      // The page can scroll, so only the reset explains the top.
      expect(
        await page.evaluate(
          () => document.documentElement.scrollHeight - innerHeight,
        ),
      ).toBeGreaterThan(50);
      expect(await scrollTop()).toBe(0);
    }
    // Looking at More and going back leaves the page where it was.
    await page.evaluate(() => window.scrollTo(0, 50));
    await barButton(page, "More").click();
    await expect.poll(() => depth(page)).toBe(1);
    await page.goBack();
    await expect(moreSheet(page)).toHaveCount(0);
    expect(await scrollTop()).toBe(50);
  });

  test("Back goes through a new template one question at a time", async ({
    page,
  }) => {
    await setup(page);
    await page.setViewportSize({ width: 390, height: 440 });
    await page.goto("/");
    await openPage(page, "Automations");
    await page.getByRole("button", { name: "New template" }).click();
    const start = page.getByRole("dialog", { name: "New template" });
    // The last moment is far down, but its message is shown from the top.
    await start.getByRole("button", { name: "Order feedback" }).click();
    await expect(start.getByLabel("Message preview")).toBeInViewport({
      ratio: 1,
    });
    await start.getByLabel("Order number").check();
    await start
      .getByRole("button", { name: "Next: check the wording" })
      .click();
    const editor = page.getByRole("dialog", { name: "Your template" });
    const message = editor.getByRole("textbox", { name: "Message" });
    await expect(message).toBeInViewport({ ratio: 1 });
    await expect.poll(() => depth(page)).toBe(2);

    // Changes are not lost without asking.
    await message.press("ControlOrMeta+End");
    await page.keyboard.type(" Thanks.");
    await page.goBack();
    const discard = page.getByRole("dialog", { name: "Discard your changes?" });
    await expect(discard).toBeVisible();
    await expect.poll(() => depth(page)).toBe(3);
    await page.goBack();
    await expect(discard).toHaveCount(0);
    await expect(message).toContainText("Thanks.");
    await expect.poll(() => depth(page)).toBe(2);
    await page.goBack();
    await discard.getByRole("button", { name: "Discard" }).click();

    await expect(start.getByLabel("Order number")).toBeChecked();
    await expect.poll(() => depth(page)).toBe(2);
    await page.goBack();
    await expect(
      start.getByRole("heading", { name: "When will you send this?" }),
    ).toBeVisible();
    await expect.poll(() => depth(page)).toBe(1);
    await page.goBack();
    await expect(start).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "New template" }),
    ).toBeVisible();
  });

  test("the bar's labels fit above a keyboard", async ({ page }) => {
    await setup(page);
    await page.goto("/");
    await expect(barButton(page, "Team Inbox")).toHaveAccessibleDescription(
      "2 unread messages",
    );
    for (const [width, height] of [
      [320, 400],
      [360, 400],
      [499, 400],
      [500, 400],
      [700, 400],
    ]) {
      await page.setViewportSize({ width, height });
      const buttons = await bar(page)
        .locator("a, button")
        .evaluateAll((elements) =>
          elements.map((element) => {
            const button = element.getBoundingClientRect();
            const text = document.createRange();
            text.selectNodeContents(element);
            const parts = [
              text.getBoundingClientRect(),
              ...[...element.querySelectorAll("*")].map((part) =>
                part.getBoundingClientRect(),
              ),
            ];
            return {
              name: element.textContent,
              width: button.width,
              height: button.height,
              // How far the furthest part crosses an edge of its button.
              over: Math.max(
                ...parts.flatMap((part) => [
                  button.left - part.left,
                  part.right - button.right,
                  button.top - part.top,
                  part.bottom - button.bottom,
                ]),
              ),
            };
          }),
        );
      expect(buttons).toHaveLength(4);
      for (const button of buttons) {
        const label = `${button.name} at ${width}px`;
        expect.soft(button.over, label).toBeLessThanOrEqual(0);
        expect.soft(button.width, label).toBeGreaterThanOrEqual(44);
        expect.soft(button.height, label).toBeGreaterThanOrEqual(44);
      }
    }
  });

  test("the first chat after setup opens once", async ({ page }) => {
    const { api, base } = await setup(page, { names: ["Test Customer"] });
    await api(base, "PATCH", {
      business: "Support",
      timezone: "UTC",
      team_done: false,
    });
    await page.goto("/");
    await openPage(page, "Workspace settings");
    await page.getByRole("button", { name: "Continue setup" }).click();
    await page.getByRole("button", { name: "Open first conversation" }).click();
    const banner = page.getByRole("complementary", {
      name: "First conversation setup",
    });
    await expect(replyBox(page)).toBeVisible();
    await expect(banner).toBeVisible();
    await page.getByRole("button", { name: "Back to conversations" }).click();
    await openPage(page, "Contacts");
    await expect(pageTitle(page, "Contacts")).toBeVisible();
    await openPage(page, "Team Inbox");
    await expect(row(page)).toBeVisible();
    await expect(bar(page)).toBeVisible();
    await expect(replyBox(page)).toBeHidden();
    // The chat keeps its banner when it is opened from the list.
    await row(page).click();
    await expect(replyBox(page)).toBeVisible();
    await expect(banner).toBeVisible();
  });

  test("closing a chat returns to the same place in the list", async ({
    page,
  }) => {
    const names = Array.from({ length: 10 }, (_, i) => `Customer ${i}`);
    await setup(page, { names });
    await page.setViewportSize({ width: 390, height: 600 });
    await page.goto("/");
    await expect(page.locator(".conversation-row").nth(9)).toBeAttached();
    const list = page.locator(".thread-list .conversation-scroll");
    const back = page.getByRole("button", { name: "Back to conversations" });
    for (const leave of [() => back.click(), () => page.goBack()]) {
      await list.evaluate((element) => (element.scrollTop = 300));
      await page.locator(".conversation-row").nth(4).click();
      await expect.poll(() => depth(page)).toBe(1);
      await leave();
      await expect(list).toBeVisible();
      await expect.poll(() => depth(page)).toBe(0);
      expect(await list.evaluate((element) => element.scrollTop)).toBe(300);
    }
  });

  test("setup can be left on a phone", async ({ page }) => {
    const { api, base } = await setup(page, { names: [] });
    await api(base, "PATCH", { team_done: false });
    await page.goto("/");
    await openPage(page, "Workspace settings");
    await page.getByRole("button", { name: "Continue setup" }).click();
    const setupPage = page.getByRole("region", { name: "Inbox setup" });
    await expect(setupPage).toBeVisible();
    await openPage(page, "Team Inbox");
    await expect(setupPage).toHaveCount(0);
    await expect(pageTitle(page, "Team Inbox")).toBeVisible();
  });
});

test.describe("on a touch tablet", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("the keyboard does not hide the chat list", async ({
    page,
    context,
  }) => {
    await setup(page);
    // setViewportSize would shrink the screen too, unlike a keyboard.
    const device = await context.newCDPSession(page);
    const windowHeight = (height: number) =>
      device.send("Emulation.setDeviceMetricsOverride", {
        width: 960,
        height,
        screenWidth: 960,
        screenHeight: 600,
        deviceScaleFactor: 1,
        mobile: true,
      });
    await windowHeight(600);
    await openChat(page);
    const search = page.getByLabel("Search conversations", { exact: true });
    await search.tap();
    await windowHeight(320);
    await expect.poll(() => page.evaluate(() => innerHeight)).toBe(320);
    await expect(page.locator(".workspace-shell")).toHaveAttribute(
      "data-screen",
      "tablet",
    );
    await expect(search).toBeVisible();
    await expect(search).toBeFocused();
    await expect(replyBox(page)).toBeVisible();
  });
});

for (const [width, height] of [
  [390, 844],
  [820, 1180],
  [1180, 820],
])
  test.describe(`touch at ${width}px`, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true });

    test("the account button takes a 44 px touch", async ({ page }) => {
      await setup(page);
      await page.goto("/");
      const button = page.getByRole("button", { name: "Account menu" });
      const avatar = page.getByRole("img", { name: /^Signed in as/ });
      const box = (await avatar.boundingBox())!;
      expect([box.width, box.height]).toEqual([34, 34]);
      // Chromium moves a near miss to the closest button, so ask the page itself.
      const hits = await button.evaluate((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return [
          [-21, 0],
          [21, 0],
          [0, -21],
          [0, 21],
        ].map(([dx, dy]) =>
          element.contains(
            document.elementFromPoint(x + width / 2 + dx, y + height / 2 + dy),
          ),
        );
      });
      expect(hits).toEqual([true, true, true, true]);
    });
  });

test.describe("around a notch", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("controls stay out of the notch and home indicator", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await setup(page);
    await page.goto("/");
    const insets = { left: 59, right: 59, bottom: 21 };
    const device = await context.newCDPSession(page);
    await device.send("Emulation.setSafeAreaInsetsOverride", { insets });
    /** Visible controls that reach into the unsafe edges of the screen. */
    const unsafe = () =>
      page.evaluate(
        ({ left, right, bottom }) =>
          [...document.querySelectorAll("button, input, textarea, a")]
            .filter((control) => {
              const box = control.getBoundingClientRect();
              return (
                control.checkVisibility() &&
                box.width > 1 &&
                !control.closest(".conversation-scroll") &&
                (box.left < left ||
                  box.right > innerWidth - right ||
                  (box.top < innerHeight && box.bottom > innerHeight - bottom))
              );
            })
            .map((c) => c.getAttribute("aria-label") || c.textContent),
        insets,
      );
    await expect(barButton(page, "More")).toBeVisible();
    await expect.poll(unsafe).toEqual([]);
    await barButton(page, "More").tap();
    await expect(moreSheet(page)).toBeInViewport({ ratio: 1 });
    await expect.poll(unsafe).toEqual([]);
    await page.goBack();
    await expect(moreSheet(page)).toHaveCount(0);
    await row(page).tap();
    await expect(replyBox(page)).toBeVisible();
    await expect.poll(unsafe).toEqual([]);
    for (const item of [
      "",
      "Assigned to",
      "Contact details",
      "Conversation history",
    ] as const) {
      if (item) await chooseMore(page, item);
      else await moreButton(page).tap();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toHaveCount(1);
      await expect(sheet).toBeInViewport({ ratio: 1 });
      await expect.poll(unsafe).toEqual([]);
      if (item !== "Contact details")
        expect(await smallControls(sheet)).toEqual([]);
      await page.goBack();
      await expect(sheet).toHaveCount(0);
    }
  });
});
