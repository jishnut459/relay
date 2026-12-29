import { expect, test, type Page } from "@playwright/test";
import { createAccount, mailTo } from "./account";
import { openPage } from "./navigate";

const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
const password = "Qa7-local-screen-urls-password";
const email = `urls-${crypto.randomUUID()}@example.test`;

async function post(page: Page, path: string, data: unknown, method = "POST") {
  const response = await page.request.fetch(`/api/v1${path}`, {
    method,
    data,
    headers: { Origin: origin, "X-CSRF": "1" },
  });
  expect(response.ok(), `${method} ${path}`).toBeTruthy();
  const text = await response.text();
  return text ? JSON.parse(text) : undefined;
}
type Numbered = { id: string; number: number };
async function newWorkspace(page: Page, name: string): Promise<Numbered> {
  const { id } = await post(page, "/workspaces", { name });
  await post(page, `/workspaces/${id}/connection`, { mode: "fake" }, "PUT");
  const list: Numbered[] = await (
    await page.request.get("/api/v1/workspaces")
  ).json();
  return list.find((workspace) => workspace.id === id)!;
}
const title = (page: Page, name: string) =>
  page.getByRole("heading", { name, exact: true, level: 1 });
async function signIn(page: Page) {
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

// One account and one sign-up for the whole file: the API limits auth calls.
test.describe.configure({ mode: "serial" });
let page: Page;
let first: Numbered;
let second: Numbered;
const at = (screen: string, { number } = first) =>
  `${origin}/w/${number}/${screen}`;
test.beforeAll(async ({ browser }) => {
  test.setTimeout(90_000);
  page = await browser.newPage({ baseURL: origin });
  await createAccount(page.request, email, password);
  first = await newWorkspace(page, "First shop");
  second = await newWorkspace(page, "Second shop");
});
test.afterAll(() => page.close());

test("every screen has an address that survives a reload", async () => {
  for (const [screen, name] of [
    ["inbox", "Team Inbox"],
    ["campaigns", "Campaigns"],
    ["contacts", "Contacts"],
    ["templates", "WhatsApp templates"],
    ["quick-replies", "Quick replies"],
    ["reports", "Team performance"],
    ["users", "User Management"],
    ["settings/team", "Settings"],
  ]) {
    await page.goto(at(screen));
    await expect(title(page, name)).toBeVisible();
    await page.reload();
    await expect(title(page, name)).toBeVisible();
    await expect(page).toHaveURL(at(screen));
  }
  await page.goto(at("setup"));
  await expect(page.getByRole("heading").first()).toBeVisible();
  await expect(page).toHaveURL(at("setup"));
});

test("short and wrong addresses lead to a real screen", async () => {
  for (const [from, to] of [
    ["", "inbox"],
    ["settings", "settings/business"],
    ["settings/nothing", "settings/business"],
  ]) {
    await page.goto(at(from));
    await expect(page).toHaveURL(at(to));
    await expect(
      title(page, to === "inbox" ? "Team Inbox" : "Settings"),
    ).toBeVisible();
  }
  await page.goto("/");
  await expect(page).toHaveURL(at("inbox"));
});

test("Back and Forward move between screens", async () => {
  await page.goto("about:blank");
  await page.goto("/");
  await expect(title(page, "Team Inbox")).toBeVisible();
  await openPage(page, "Reports");
  await expect(page).toHaveURL(at("reports"));
  await openPage(page, "Automations");
  await expect(page).toHaveURL(at("templates"));
  await page.goBack();
  await expect(title(page, "Team performance")).toBeVisible();
  await page.goBack();
  await expect(title(page, "Team Inbox")).toBeVisible();
  await page.goForward();
  await expect(title(page, "Team performance")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(at("inbox"));
  await page.goBack();
  await expect(page).toHaveURL("about:blank");
});

test("a menu choice right after a reload is kept", async () => {
  await page.route("**/api/v1/workspaces", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await route.continue();
  });
  await page.goto(at("contacts"));
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await expect(title(page, "Team performance")).toBeVisible();
  await expect(page).toHaveURL(at("reports"));
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a screen opens in a new tab", async () => {
  await page.goto(at("inbox"));
  const opened = page.context().waitForEvent("page");
  await page
    .getByRole("link", { name: "Reports", exact: true })
    .click({ modifiers: ["ControlOrMeta"] });
  const tab = await opened;
  await expect(title(tab, "Team performance")).toBeVisible();
  await expect(page).toHaveURL(at("inbox"));
  await tab.close();
});

test("unsaved settings survive a change of section", async () => {
  await page.goto(at("settings/business"));
  const name = page.getByLabel("Business profile", { exact: true });
  await name.fill("Not saved yet");
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await sections.getByRole("link", { name: "WhatsApp", exact: true }).click();
  await expect(page).toHaveURL(at("settings/whatsapp"));
  await expect(name).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(at("settings/business"));
  await expect(name).toHaveValue("Not saved yet");
});

/** A chat from this customer. */
async function newChat(name: string, phone: string): Promise<Numbered> {
  const base = `/workspaces/${first.id}`;
  await post(page, `${base}/fake/inbound`, {
    id: crypto.randomUUID(),
    name,
    phone,
    body: `Hello from ${name}`,
  });
  let found: Numbered | undefined;
  await expect
    .poll(async () => {
      const chats: (Numbered & { name: string })[] = await (
        await page.request.get(`/api/v1${base}/conversations`)
      ).json();
      return (found = chats.find((chat) => chat.name === name))?.id;
    })
    .toBeTruthy();
  return found!;
}
const messages = (name: string) =>
  page.locator(".bubble", { hasText: `Hello from ${name}` });

test("each chat has an address", async () => {
  const { number: asha } = await newChat("Asha", "919800000001");
  const chat = await newChat("Ravi", "919800000002");
  const ravi = chat.number;
  expect([asha, ravi]).toEqual([1, 2]);
  await page.goto(at("inbox"));
  const requests: string[] = [];
  const listen = (request: { url(): string }) => requests.push(request.url());
  await page.getByRole("button", { name: /Asha/ }).click();
  await expect(page).toHaveURL(at(`inbox/${asha}`));
  await expect(messages("Asha")).toBeVisible();
  page.on("request", listen);
  await page.getByRole("button", { name: /Ravi/ }).click();
  await expect(messages("Ravi")).toBeVisible();
  page.off("request", listen);
  // Opening a chat asks the API alone, not the server for a page.
  expect(requests.filter((url) => url.includes(`/inbox/${ravi}`))).toEqual([]);
  await page.goBack();
  await expect(messages("Asha")).toBeVisible();
  await page.goForward();
  await expect(messages("Ravi")).toBeVisible();
  await page.reload();
  await expect(messages("Ravi")).toBeVisible();
  await expect(page).toHaveURL(at(`inbox/${ravi}`));
  // The chat returns after a visit to another screen.
  await openPage(page, "Contacts");
  await expect(title(page, "Contacts")).toBeVisible();
  await page.goBack();
  await expect(messages("Ravi")).toBeVisible();
});

test("addresses with long ids lead to the short ones", async () => {
  const chat = await newChat("Ravi", "919800000002");
  await page.goto("about:blank");
  await page.goto(`${origin}/w/${first.id}/inbox/${chat.id}`);
  await expect(messages("Ravi").first()).toBeVisible();
  await expect(page).toHaveURL(at(`inbox/${chat.number}`));
  await page.goBack();
  await expect(page).toHaveURL("about:blank");
  await page.goto(`${origin}/w/${first.id}/settings/team?from=email`);
  await expect(title(page, "Settings")).toBeVisible();
  await expect(page).toHaveURL(`${at("settings/team")}?from=email`);
});

test("a chat that cannot be opened leads to the list", async () => {
  for (const id of [crypto.randomUUID(), "nothing", "counts", "999"]) {
    await page.goto(at(`inbox/${id}`));
    await expect(page.getByText("no longer available")).toBeVisible();
    await expect(page).toHaveURL(at("inbox"));
  }
  // A chat of one workspace does not open in another.
  const meera = await newChat("Meera", "919800000003");
  await page.goto(at(`inbox/${meera.number}`, second));
  await expect(page.getByText("no longer available")).toBeVisible();
  await expect(messages("Meera")).toHaveCount(0);
});

test("templates, their editor and a new one have addresses", async () => {
  const draft = async (name: string): Promise<string> =>
    (
      await post(page, `/workspaces/${first.id}/template-drafts`, {
        name,
        language: "en_US",
        category: "UTILITY",
        body: `The ${name} message.`,
        footer: "",
        header: "",
        buttons: [],
        parameter_format: "named",
        examples: {},
      })
    ).id;
  const one = await draft("first_draft");
  const two = await draft("second_draft");
  const shown = page.getByLabel("Message preview");
  await page.goto(at(`templates/${one}`));
  await expect(shown).toContainText("first_draft");
  await page.goto(at(`templates/${two}`));
  await expect(shown).toContainText("second_draft");

  const editor = page.getByRole("dialog", { name: "Edit template" });
  const message = editor.getByRole("textbox", { name: "Body", exact: true });
  await page.goto("about:blank");
  await page.goto(at(`templates/${one}/edit`));
  await expect(message).toHaveValue(/first_draft/);

  // On a computer, too, Back asks before changes are lost.
  await message.press("ControlOrMeta+End");
  await page.keyboard.type(" Thanks.");
  await expect
    .poll(() => page.evaluate(() => history.state?.relayDepth))
    .toBe(1);
  await page.goBack();
  const discard = page.getByRole("dialog", { name: "Discard your changes?" });
  await expect(discard).toBeVisible();
  await discard.getByRole("button", { name: "Keep editing" }).click();
  await expect(message).toHaveValue(/Thanks\./);
  await page.goBack();
  await discard.getByRole("button", { name: "Discard" }).click();
  await expect(editor).toHaveCount(0);
  await expect(page).toHaveURL(at("templates"));
  await page.goBack();
  await expect(page).toHaveURL("about:blank");

  await page.goto(at("templates"));
  await page.getByRole("button", { name: "Create template" }).click();
  await expect(page).toHaveURL(at("templates/new"));
  const start = page.getByRole("dialog", { name: "Create template" });
  await expect(start).toBeVisible();
  await page.reload();
  await expect(start).toBeVisible();
  await page.goBack();
  await expect(start).toHaveCount(0);
  await expect(page).toHaveURL(at("templates"));

  for (const path of ["templates/nothing", "templates/nothing/edit"]) {
    await page.goto(at(path));
    await expect(page.getByText("no longer available")).toBeVisible();
    await expect(page).toHaveURL(at("templates"));
  }
});

test("switching workspaces keeps the screen", async () => {
  await page.goto(at("settings/team"));
  await page.getByRole("combobox", { name: "Switch workspace" }).click();
  await page.getByRole("option", { name: "Second shop" }).click();
  await expect(page).toHaveURL(at("settings/team", second));
  await expect(page.getByText("Second shop workspace")).toBeVisible();
  await page.goBack();
  await expect(page.getByText("First shop workspace")).toBeVisible();
});

test("another workspace's address opens nothing", async () => {
  // The page before may still be asking for its own workspace.
  await page.goto("about:blank");
  const requests: string[] = [];
  const listen = (request: { url(): string }) => requests.push(request.url());
  page.on("request", listen);
  // Workspace numbers have six digits.
  const foreign = { id: "", number: 99999 };
  await page.goto(at("reports", foreign));
  await expect(title(page, "This workspace is not available")).toBeVisible();
  await expect(page).toHaveURL(at("reports", foreign));
  page.off("request", listen);
  expect(requests.filter((url) => url.includes("/workspaces/"))).toEqual([]);
  await page.getByRole("link", { name: "Go to Team Inbox" }).click();
  await expect(title(page, "Team Inbox")).toBeVisible();
  await expect(page).toHaveURL(at("inbox"));
});

test("agents cannot open manager screens by address", async () => {
  await page.route("**/api/v1/workspaces", async (route) => {
    const response = await route.fetch();
    const workspaces: object[] = await response.json();
    await route.fulfill({
      response,
      json: workspaces.map((w) => ({ ...w, role: "agent" })),
    });
  });
  for (const screen of ["reports", "users", "setup"]) {
    await page.goto(at(screen));
    await expect(
      title(page, "Only owners and admins can open this page"),
    ).toBeVisible();
  }
  for (const screen of ["templates", "quick-replies"]) {
    await page.goto(at(screen));
    await expect(page.getByText("Automations are coming soon")).toBeVisible();
  }
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a new workspace opens its setup", async () => {
  await page.goto(at("settings/business"));
  await page.getByRole("button", { name: "New workspace" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Workspace name").fill("Third shop");
  await dialog.getByRole("button", { name: "Create workspace" }).click();
  await expect(page).toHaveURL(/\/w\/[^/]+\/setup$/);
  expect(page.url()).not.toContain(String(first.number));
  await expect(dialog).toHaveCount(0);
});

test("signing in returns to the address, and signing out leaves it", async () => {
  await page.goto(at("reports"));
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByLabel("Work email")).toBeVisible();
  await expect(page).toHaveURL(`${origin}/`);
  await page.goto(at("settings/team"));
  await signIn(page);
  await expect(title(page, "Settings")).toBeVisible();
  await expect(page).toHaveURL(at("settings/team"));
});

test("email links still open their forms", async () => {
  // Signed in, a link for another account waits until sign-out.
  await page.goto("/?verify=not-a-real-link");
  await expect(
    page.getByText("Sign out to finish creating the other account."),
  ).toBeVisible();
  await openPage(page, "Contacts");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(`${origin}/?verify=not-a-real-link`);
  await expect(page.getByLabel("Confirm password")).toBeVisible();

  await page.goto("/?reset=not-a-real-link");
  await expect(
    page.getByRole("button", { name: /password/i }).first(),
  ).toBeVisible();
  await expect(page.getByLabel("Work email")).toHaveCount(0);
  await page.goto("/?forgot");
  await expect(page.getByLabel("Work email")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await page.goto("/?invite=not-a-real-link");
  await expect(page.getByLabel("Work email")).toBeVisible();
  expect((await mailTo(page.request, email)).Text).toContain("/?verify=");
});

test.describe("on a phone", () => {
  test("a page chosen from More opens and Back returns", async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(at("contacts"));
    await signIn(page);
    await expect(title(page, "Contacts")).toBeVisible();
    for (let round = 0; round < 3; round++) {
      await openPage(page, "Reports");
      await expect(page).toHaveURL(at("reports"));
      await page.goBack();
      await expect(title(page, "Contacts")).toBeVisible();
      await expect(page).toHaveURL(at("contacts"));
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  });
});
