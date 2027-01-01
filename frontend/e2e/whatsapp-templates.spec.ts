import { createAccount } from "./account";
import { suggestions, templateMenu, templateReply } from "./chat-controls";
import { openPage } from "./navigate";
import { createHmac, randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";

const library = (page: Page) =>
  page.getByRole("region", { name: "Template library" });
const named = (page: Page, name: string) =>
  library(page).getByRole("button", { name, exact: true });
const row = (page: Page, name: string) =>
  library(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name, exact: true }) });
const customerPhone = (page: Page) =>
  page.getByRole("complementary", { name: "Customer's phone" });

async function choose(page: Page, name: string, action: string) {
  await library(page)
    .getByRole("button", { name: `More for ${name}` })
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

const messageBox = (editor: Locator) =>
  editor.getByRole("textbox", { name: "Body", exact: true });
const nameBox = (editor: Locator) =>
  editor.getByRole("textbox", { name: "Template name" });
const sample = (editor: Locator, field: string, part = "body") =>
  editor.getByLabel(`Sample for {{${field}}} in the ${part}`);

async function addButton(
  page: Page,
  text: string,
  website?: { link: string; ending?: string },
) {
  await page.getByRole("button", { name: "Add button" }).click();
  const button = page.getByRole("group", { name: /^Button \d+$/ }).last();
  if (website) {
    await button.getByLabel("Type of button").click();
    await page.getByRole("option", { name: "Visit website" }).click();
    await button.getByLabel("Website link").fill(website.link);
    await button.getByLabel(/^The end of the link changes/).check();
    if (website.ending)
      await button.getByLabel("Sample of the ending").fill(website.ending);
  }
  await button.getByLabel("Button text").fill(text);
  return button;
}

test("owner reviews drafts and an agent sends an approved template after expiry", async ({
  page,
  browser,
  request,
}) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const headers = { Origin: origin, "X-CSRF": "1" };
  const stamp = Date.now();
  const password = "Qa7-whatsapp-template-test-password";
  const ownerEmail = `template-owner-${stamp}@example.test`;
  const agentEmail = `template-agent-${stamp}@example.test`;
  async function api(
    client: APIRequestContext,
    path: string,
    method = "GET",
    data?: unknown,
    expected?: number,
  ) {
    const response = await client.fetch(`/api/v1${path}`, {
      method,
      data,
      headers,
    });
    if (expected) expect(response.status()).toBe(expected);
    else
      expect(
        response.ok(),
        `${method} ${path}: ${await response.text()}`,
      ).toBeTruthy();
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  }
  await createAccount(page.request, ownerEmail, password);
  const { id } = await api(page.request, "/workspaces", "POST", {
    name: "Template acceptance",
  });
  const base = `/workspaces/${id}`;
  await api(page.request, base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(page.request, `${base}/connection`, "PUT", { mode: "fake" });

  async function openPractice() {
    await page.getByRole("link", { name: "Reports", exact: true }).waitFor();
    await page.getByRole("link", { name: "Automations", exact: true }).click();
    await page.getByRole("tab", { name: "Templates" }).click();
    await expect(page.getByText("Simulated review and delivery")).toBeVisible();
  }
  await page.goto("/");
  await openPractice();
  await page.getByRole("button", { name: "Create template" }).click();
  await page.getByRole("button", { name: /^Start from blank/ }).click();
  // A saved draft is edited; anything else is still being created.
  const editor = page.getByRole("dialog", {
    name: /^(Create|Edit) template$/,
  });
  await expect(editor).toHaveAccessibleName("Create template");
  await nameBox(editor).fill("Unfinished delivery draft");
  await expect(nameBox(editor)).toHaveValue("unfinished_delivery_draft");
  await expect(editor.getByLabel("Group")).toContainText("Other");
  await editor.getByLabel("Group").click();
  await page.getByRole("option", { name: "Orders" }).click();
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Template draft saved.")).toBeVisible();
  await page.reload();
  await openPractice();
  await page
    .getByRole("searchbox", { name: "Search templates" })
    .fill("unfinished");
  await row(page, "Unfinished delivery draft")
    .getByRole("button", { name: /^Edit/ })
    .click();
  await expect(editor).toHaveAccessibleName("Edit template");
  await expect(messageBox(editor)).toHaveValue("");
  await expect(editor.getByLabel("Group")).toContainText("Orders");
  await editor.getByRole("button", { name: "Back" }).click();

  // A promotion is built with buttons, checked, then abandoned on purpose.
  await page.getByRole("button", { name: "Create template" }).click();
  const start = page.getByRole("dialog", { name: "Create template" });
  const offer = start.getByRole("button", { name: "Special offer" });
  await offer.click();
  // The message already looks like the one the customer gets.
  const preview = start.getByLabel("Message preview");
  await expect(preview.locator("mark").first()).toHaveText("Priya");
  await expect(preview).toContainText("until Sunday");
  await start.getByRole("button", { name: "Use this template" }).click();
  const submit = editor.getByRole("button", {
    name: "Submit for simulated review",
  });
  await expect(submit).toBeEnabled();
  await expect(editor.getByLabel("Group")).toContainText("Offers");
  await editor.getByLabel("Media sample").click();
  await page.getByRole("option", { name: "None" }).click();
  await editor.getByRole("button", { name: "Remove button 1" }).click();
  await addButton(page, "Book now");
  const see = await addButton(page, "See offer", {
    link: "https://example.test/o/",
  });
  // Nothing is reported before Submit, and then right where it is.
  await expect(editor.getByText("Add a sample of the ending.")).toHaveCount(0);
  await submit.click();
  await expect(see.getByText("Add a sample of the ending.")).toBeVisible();
  await expect(see.getByLabel("Sample of the ending")).toBeFocused();
  await expect(
    editor.getByRole("button", { name: "1 thing to fix" }),
  ).toBeVisible();
  await see.getByLabel("Sample of the ending").fill("spring");
  await expect(editor.getByText(/to fix$/)).toHaveCount(0);
  await editor.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Discard" }).click();
  // Back returns to the list, at the template chosen before.
  await expect(offer).toHaveAttribute("aria-pressed", "true");
  await expect(offer).toBeFocused();
  await start.getByRole("button", { name: "Appointment reminder" }).click();
  await start.getByRole("button", { name: "Use this template" }).click();
  await editor.getByRole("button", { name: "Remove button 2" }).click();
  await editor.getByRole("button", { name: "Remove button 1" }).click();
  await nameBox(editor).fill("simulate_rejection_appointment");
  await editor.getByLabel("Category").click();
  await page.getByRole("option", { name: "Marketing" }).click();
  const title = editor.getByRole("textbox", { name: "Header", exact: true });
  await title.fill("Visit {{topic}}");
  await sample(editor, "topic", "header").fill("Dental");
  await addButton(page, "Confirm");
  await addButton(page, "Directions", {
    link: "https://example.test/d/",
    ending: "main",
  });
  await submit.click();
  const rejected = row(page, "Simulate rejection appointment");
  await expect(rejected.getByText("Rejected", { exact: true })).toBeVisible();
  // The template just submitted is the one on the phone.
  await expect(customerPhone(page)).toContainText(
    "Meta rejected this. Simulated rejection for review practice.",
  );
  await rejected.getByRole("button", { name: /^Fix/ }).click();
  await expect(
    editor.getByText(
      "Meta rejected the original: Simulated rejection for review practice.",
    ),
  ).toBeVisible();
  await expect(editor.getByLabel("Group")).toContainText("Appointments");
  await expect(nameBox(editor)).toHaveValue(
    "simulate_rejection_appointment_v2",
  );
  await expect(sample(editor, "customer_name")).toHaveValue("Priya");
  await expect(editor.getByLabel("Category")).toContainText("Marketing");
  await expect(title).toHaveValue("Visit {{topic}}");
  await expect(sample(editor, "topic", "header")).toHaveValue("Dental");
  await expect(
    editor.getByRole("group", { name: "Button 2" }).getByLabel("Button text"),
  ).toHaveValue("Directions");
  await nameBox(editor).fill("confirmed_appointment_prompt");
  await editor.getByRole("textbox", { name: "Footer" }).fill("Relay clinic");
  await submit.click();
  await expect(named(page, "Confirmed appointment prompt")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(customerPhone(page)).toContainText(
    "Approved. Your team can send it from any chat.",
  );
  await expect(rejected).toHaveCount(1);
  const bubble = customerPhone(page).getByLabel("Message preview");
  await expect(bubble).toContainText("Relay clinic");
  await expect(bubble).toContainText("Directions");
  await expect(bubble.locator("mark").nth(0)).toHaveText("Priya");

  await api(page.request, `${base}/invitations`, "POST", {
    email: agentEmail,
    role: "agent",
    // The run may happen outside the default working hours.
    work_hours: null,
  });
  const mailpit = process.env.MAILPIT_URL || "http://localhost:8025";
  const listing = await (
    await request.get(`${mailpit}/api/v1/messages`)
  ).json();
  const email = listing.messages.find((entry: { To: { Address: string }[] }) =>
    entry.To.some(({ Address }) => Address === agentEmail),
  );
  expect(email).toBeTruthy();
  const mail = await (
    await request.get(`${mailpit}/api/v1/message/${email.ID}`)
  ).json();
  const token = /invite=([A-Za-z0-9_-]+)/.exec(mail.Text)?.[1];
  expect(token).toBeTruthy();
  const agentContext = await browser.newContext({ baseURL: origin });
  try {
    const agent = await agentContext.newPage();
    await createAccount(agent.request, agentEmail, password);
    await api(agent.request, "/invitations/accept", "POST", { token });
    await api(agent.request, `${base}/template-library`, "GET", undefined, 403);

    // Deliver a signed, synthetic inbound event through the local simulator
    // webhook with an old timestamp so both the browser and server see expiry.
    const connection = await api(page.request, `${base}/connection`);
    const phone = "919800002123";
    const webhook = async (body: string, timestamp: number, button = false) => {
      const data = JSON.stringify({
        object: "whatsapp_business_account",
        entry: [
          {
            changes: [
              {
                value: {
                  metadata: { phone_number_id: connection.phone_id },
                  contacts: [{ profile: { name: "Priya Rao" } }],
                  messages: [
                    {
                      id: `fake.template.${randomUUID()}`,
                      from: phone,
                      type: button ? "button" : "text",
                      timestamp: String(timestamp),
                      ...(button
                        ? { button: { text: body, payload: body } }
                        : { text: { body } }),
                    },
                  ],
                },
              },
            ],
          },
        ],
      });
      const signature = createHmac("sha256", "local-webhook-test-secret")
        .update(data)
        .digest("hex");
      const apiOrigin = process.env.E2E_API_URL || "http://localhost:8080";
      const response = await request.post(`${apiOrigin}/webhooks/meta`, {
        data,
        headers: {
          "Content-Type": "application/json",
          "X-Hub-Signature-256": `sha256=${signature}`,
        },
      });
      expect(response.ok()).toBeTruthy();
    };
    const now = () => Math.floor(Date.now() / 1000);
    await webhook("Please confirm my appointment", now() - 25 * 3600);
    await expect
      .poll(
        async () => (await api(agent.request, `${base}/conversations`)).length,
      )
      .toBe(1);
    const [conversation] = await api(agent.request, `${base}/conversations`);
    await api(
      agent.request,
      `${base}/conversations/${conversation.id}/messages`,
      "POST",
      {
        body: "Free-form message outside the window",
        client_key: randomUUID(),
      },
      409,
    );

    await agent.goto("/");
    await agent.getByRole("button", { name: /Priya Rao/ }).click();
    await expect(suggestions(agent).getByRole("button")).toHaveCount(4);
    await agent.getByRole("button", { name: "See all" }).click();
    const menu = templateMenu(agent);
    const search = menu.getByRole("searchbox", {
      name: "Search approved templates",
    });
    await expect(search).toBeFocused();
    await search.fill("order update");
    await expect(menu.getByRole("listitem")).toHaveText([
      "Order update English (US)",
      "Order update English (UK)",
    ]);
    await search.fill("need to change it");
    await expect(menu.getByRole("listitem")).toHaveText([
      "Confirmed appointment prompt",
    ]);
    await search.press("ArrowDown");
    await agent.keyboard.press("Enter");
    const picker = templateReply(agent);
    // The first empty gap, after the ones that filled themselves in.
    await expect(picker.getByLabel("Header: Topic")).toBeFocused();
    const send = picker.getByRole("button", { name: "Send template" });
    await expect(send).toBeDisabled();
    await picker.getByLabel("Header: Topic").fill("Cleaning");
    await picker.getByLabel("Directions link ending").fill("north wing");
    await expect(picker.getByLabel("Customer name")).toHaveValue("Priya Rao");
    await picker.getByLabel("Customer name").fill("Priya");
    await picker.getByLabel("Appointment date").fill("Friday at noon");
    await expect(picker).toContainText("this is a reminder about your");
    await expect(picker).toContainText("Relay clinic");
    await expect(picker.getByText("Tuesday at 10 am")).toHaveCount(0);
    await agent.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    await agent.setViewportSize({ width: 390, height: 700 });
    await agent.getByRole("button", { name: "See all" }).click();
    await menu
      .getByRole("button", { name: "Confirmed appointment prompt" })
      .click();
    await expect(picker.getByLabel("Appointment date")).toHaveValue(
      "Friday at noon",
    );
    await expect(picker.getByText("Simulated delivery")).toBeVisible();
    await expect(send).toBeInViewport();
    await send.click();
    const message = agent
      .locator(".bubble")
      .filter({ hasText: "Friday at noon" });
    await expect(message.getByText("read", { exact: true })).toBeVisible();
    await expect(message).toContainText("Visit Cleaning");
    await expect(
      message
        .getByRole("list", { name: "Template buttons" })
        .getByText("Directions"),
    ).toBeVisible();
    await expect(suggestions(agent)).toBeVisible();
    await webhook("Confirm", now(), true);
    await expect(
      agent.locator(".bubble-inbound").filter({ hasText: /Confirm/ }),
    ).toBeVisible();
    // The customer wrote, so the reply box is back.
    await agent.getByLabel("Reply message").fill("See you on Friday");
    await expect(
      agent.getByRole("button", { name: "Send reply", exact: true }),
    ).toBeEnabled();
  } finally {
    await agentContext.close();
  }
});

async function templateWorkspace(page: Page, label: string) {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  async function api(path: string, method: string, data: unknown) {
    const response = await page.request.fetch(`/api/v1${path}`, {
      method,
      data,
      headers: { Origin: origin, "X-CSRF": "1" },
    });
    expect(response.ok(), `${method} ${path}`).toBeTruthy();
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  }
  await createAccount(
    page.request,
    `${label}-${Date.now()}@example.test`,
    "Qa7-whatsapp-template-test-password",
  );
  const { id } = await api("/workspaces", "POST", { name: "Names" });
  const base = `/workspaces/${id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  const draft = (definition: Record<string, unknown>) =>
    api(`${base}/template-drafts`, "POST", {
      language: "en_US",
      parameter_format: "NAMED",
      footer: "",
      examples: {},
      revision: 0,
      ...definition,
    });
  return { api, base, draft };
}

async function openLibrary(page: Page) {
  await page.goto("/");
  await openPage(page, "Automations");
  await page.getByRole("tab", { name: "Templates" }).click();
}

const providerEntry = (overrides: Record<string, unknown>) => ({
  header: "",
  header_parameter: "",
  footer: "",
  buttons: [],
  parameters: [],
  parameter_format: "NAMED",
  status: "APPROVED",
  category: "UTILITY",
  editable: false,
  can_retry: false,
  deletable: true,
  ...overrides,
});

async function mockLibrary(page: Page, entries: unknown[]) {
  await page.route("**/template-library", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ connected: true, simulated: true, entries }),
    }),
  );
}

test("template names sit beside one phone", async ({ page }) => {
  const { api, base, draft } = await templateWorkspace(page, "template-names");
  const shipped = await draft({
    name: "order_shipped",
    body: "Dear {{customer_name}}, order {{order_number}} is on its way.",
    examples: { customer_name: "Sam Rivera", order_number: "ORD-1042" },
    purpose: "orders",
  });
  await draft({ name: "", body: "" });
  await openLibrary(page);

  const names = library(page);
  const phone = customerPhone(page);
  const message = phone.getByLabel("Message preview");
  await expect(names.getByRole("heading")).toHaveText(["Orders", "Other"]);
  await expect(
    names.getByRole("list", { name: "Other" }).getByRole("button", {
      name: "Hello world",
      exact: true,
    }),
  ).toBeVisible();
  await expect(named(page, "Untitled draft")).toBeVisible();

  // The first name on screen starts on the phone.
  await expect(named(page, "Order shipped")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(message).toContainText("Dear Sam Rivera, order ORD-1042");
  await expect(phone.getByRole("textbox")).toHaveCount(0);
  await expect(
    phone.getByRole("button", { name: /Duplicate|Delete|Send/ }),
  ).toHaveCount(0);

  // One name covers every language of a template.
  await named(page, "Order update").click();
  await expect(named(page, "Order update")).toHaveCount(1);
  await expect(named(page, "Order update")).toBeFocused();
  await expect(message).toContainText("Hi");
  await phone.getByRole("button", { name: "English (UK)" }).click();
  await expect(message).toContainText("Hello");

  // Filters count names, and the phone follows what is on screen.
  const status = page.getByRole("group", { name: "Status" });
  await expect(status.getByRole("button")).toHaveText([
    "All4",
    "Approved2",
    "Rejected0",
    "In review0",
    "Drafts2",
  ]);
  await status.getByRole("button", { name: /^Drafts/ }).click();
  await expect(named(page, "Order update")).toHaveCount(0);
  await expect(message).toContainText("Dear");
  await status.getByRole("button", { name: /^All/ }).click();
  await expect(message).toContainText("Hello");
  const search = page.getByRole("searchbox", { name: "Search templates" });
  await search.fill("contacting our business");
  await expect(phone.getByRole("heading")).toHaveText("Hello world");
  await search.fill("nothing like this");
  await expect(
    page.getByText("No templates match. Clear the search or choose All."),
  ).toBeVisible();
  await expect(phone).toHaveCount(0);
  await search.fill("");

  // A refresh keeps the template, even once a draft has become a submission.
  await named(page, "Order shipped").click();
  await api(`${base}/template-drafts/${shipped.id}/submit`, "POST", {
    revision: shipped.revision,
  });
  await named(page, "Order update").click();
  await named(page, "Order shipped").click();
  await page.getByRole("button", { name: /^Refresh/ }).click();
  await expect(phone).toContainText("Approved.");
  await expect(phone.getByRole("heading")).toHaveText("Order shipped");
  await expect(names.getByRole("heading").first()).toHaveText("Orders");
});

test("each language keeps its own status and actions", async ({ page }) => {
  await templateWorkspace(page, "template-languages");
  const deleted: string[] = [];
  await page.route("**/template-library/*", (route) => {
    deleted.push(new URL(route.request().url()).pathname.split("/").pop()!);
    return route.fulfill({ status: 204 });
  });
  await mockLibrary(page, [
    providerEntry({ id: "en", name: "sale", language: "en_US", body: "Sale." }),
    providerEntry({
      id: "hi",
      name: "sale",
      language: "hi",
      body: "सेल।",
      status: "REJECTED",
      rejection: "INVALID_FORMAT",
    }),
    providerEntry({
      id: "retry",
      name: "waiting",
      language: "en_US",
      body: "Waiting.",
      status: "SUBMISSION_UNCONFIRMED",
      notice: "Meta did not return a matching template.",
      can_retry: true,
    }),
    ...[
      ["en_US", "Welcome."],
      ["hi", "स्वागत है।"],
    ].map(([language, body]) =>
      providerEntry({
        id: `welcome-${language}`,
        draft_id: `welcome-${language}`,
        revision: 1,
        name: "welcome",
        language,
        body,
        status: "DRAFT",
        editable: true,
      }),
    ),
    // A button the inbox cannot send must not break the page.
    providerEntry({
      id: "flow",
      name: "flow_from_manager",
      language: "en_US",
      body: "Open the form.",
      buttons: [{ type: "FLOW", text: "Fill in" }],
      unsupported: "This template has a part the inbox cannot send yet.",
      deletable: false,
    }),
  ]);
  await openLibrary(page);
  const phone = customerPhone(page);
  await expect(row(page, "Sale").getByText("Rejected · Hindi")).toBeVisible();
  await phone.getByRole("button", { name: "English (US)" }).click();
  await expect(phone).toContainText("Approved.");

  // A filter shows the language it found, and the others stay one tap away.
  const status = page.getByRole("group", { name: "Status" });
  await status.getByRole("button", { name: /^Rejected/ }).click();
  await expect(phone).toContainText("सेल।");
  await phone.getByRole("button", { name: "English (US)" }).click();
  await expect(phone).toContainText("Approved.");
  await status.getByRole("button", { name: /^All/ }).click();

  // Both act on Hindi although the phone shows English.
  await row(page, "Sale").getByRole("button", { name: /^Fix/ }).click();
  const editor = page.getByRole("dialog", {
    name: /^(Create|Edit) template$/,
  });
  await expect(messageBox(editor)).toHaveValue("सेल।");
  await expect(nameBox(editor)).toHaveValue("sale_v2");
  await expect(editor).toContainText("Invalid format");
  await editor.getByRole("button", { name: "Back" }).click();
  await choose(page, "Sale", "Delete Hindi");
  const confirm = page.getByRole("dialog", { name: "Delete template?" });
  await expect(confirm).toContainText("Hindi");
  await confirm.getByRole("button", { name: "Delete template" }).click();
  await expect(page.getByText("Template deleted.")).toBeVisible();
  expect(deleted).toEqual(["hi"]);

  await expect(
    row(page, "Waiting").getByRole("button", { name: /^Check and retry/ }),
  ).toBeVisible();

  // Every language can be opened, not only the one the row's button is for.
  await row(page, "Welcome")
    .getByRole("button", { name: "Edit Welcome English (US)" })
    .click();
  await expect(messageBox(editor)).toHaveValue("Welcome.");
  await editor.getByRole("button", { name: "Back" }).click();
  await choose(page, "Welcome", "Edit Hindi");
  await expect(messageBox(editor)).toHaveValue("स्वागत है।");
  await editor.getByRole("button", { name: "Back" }).click();
  await named(page, "Flow from manager").click();
  await expect(phone).toContainText("Fill in");
  await expect(phone).toContainText("the inbox cannot send yet");
  await expect(
    library(page).getByRole("button", { name: "More for Flow from manager" }),
  ).toHaveCount(0);

  await page.unroute("**/template-library");
  await page.route("**/template-library", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ detail: "Library unavailable" }),
    }),
  );
  await openLibrary(page);
  await expect(page.getByText("Library unavailable")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Create template" }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Quick replies" })).toBeVisible();
});

test("submitting says so, and refreshing clears the result", async ({
  page,
}) => {
  await templateWorkspace(page, "template-progress");
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/template-drafts/*/submit", async (route) => {
    await held;
    await route.continue();
  });
  await openLibrary(page);
  await page.getByRole("button", { name: "Create template" }).click();
  await page.getByRole("button", { name: "Start from blank" }).click();
  const editor = page.getByRole("dialog", { name: "Create template" });
  await nameBox(editor).fill("slow_submit");
  await messageBox(editor).fill("Your request is resolved.");
  await editor
    .getByRole("button", { name: "Submit for simulated review" })
    .click();
  await expect(
    editor.getByRole("button", { name: "Submitting…" }),
  ).toBeDisabled();
  await expect(
    editor.getByRole("button", { name: "Save draft" }),
  ).toBeDisabled();
  release();

  const result = page.getByText("Submitted for simulated review.");
  await expect(result).toBeVisible();
  await page.getByRole("button", { name: "Refresh simulated catalog" }).click();
  await expect(result).toHaveCount(0);
  await expect(named(page, "Slow submit")).toBeVisible();
});

test("a template slides up over the list on a phone", async ({ page }) => {
  await templateWorkspace(page, "template-phone");
  const long = "x".repeat(200);
  const deleted: string[] = [];
  await page.route("**/template-library/*", (route) => {
    deleted.push(new URL(route.request().url()).pathname.split("/").pop()!);
    return route.fulfill({ status: 204 });
  });
  await mockLibrary(page, [
    providerEntry({
      id: "en",
      name: "sale",
      language: "en_US",
      body: "Hi {{customer_name}}, come to our sale.",
      examples: { customer_name: "Asha" },
      purpose: "offers",
    }),
    providerEntry({
      id: "hi",
      name: "sale",
      language: "hi",
      body: "{{customer_name}}, सेल।",
      status: "REJECTED",
    }),
    providerEntry({
      id: "long",
      name: long,
      language: "en_US",
      body: "long ".repeat(800),
      status: "DRAFT",
      editable: true,
      draft_id: "long",
      // Check and retry is the widest first action.
      can_retry: true,
    }),
  ]);
  await page.setViewportSize({ width: 390, height: 844 });
  await openLibrary(page);
  const phone = customerPhone(page);
  await expect(named(page, "Sale")).toBeVisible();
  await expect(phone).toHaveCount(0);
  await expect(library(page).getByRole("button")).toHaveCount(2);

  // Closing search clears it, so no hidden filter stays on.
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  const toggle = page.getByRole("button", { name: "Search templates" });
  await toggle.click();
  await expect(page.getByRole("searchbox")).toBeFocused();
  await page.getByRole("searchbox").fill("sale");
  await expect(library(page).getByRole("button")).toHaveCount(1);
  await toggle.click();
  await expect(library(page).getByRole("button")).toHaveCount(2);
  const filters = page.getByRole("group", { name: "Status" });
  await expect(filters.getByRole("button")).toHaveText([
    "All2",
    "Rejected1",
    "In review0",
    "Drafts1",
  ]);
  const tops = await filters
    .getByRole("button")
    .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
  await expect(filters.getByRole("button").last()).toBeInViewport({ ratio: 1 });

  const sheet = page.getByRole("dialog", { name: "Sale" });
  await named(page, "Sale").click();
  await expect(sheet.getByLabel("Message preview")).toContainText("सेल।");
  await expect(sheet.getByRole("button", { name: "Fix" })).toBeVisible();
  await expect(sheet.getByRole("group", { name: "Message" })).toBeFocused();
  await sheet.getByRole("button", { name: "English (US)" }).click();
  await expect(sheet.getByRole("button", { name: "Fix" })).toHaveCount(0);
  await expect(sheet.getByLabel("Message preview")).toContainText("Hi Asha,");

  // The device's Back closes the message and stays on the page.
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(named(page, "Sale")).toBeFocused();

  // Turning or widening the screen closes it and keeps the template.
  await named(page, "Sale").click();
  await sheet.getByRole("button", { name: "English (US)" }).click();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(phone.getByLabel("Message preview")).toContainText("Hi Asha,");
  await expect
    .poll(() => page.evaluate(() => history.state?.relayDepth ?? 0))
    .toBe(0);
  // Approved is not a filter on phones, so it must not stay on unseen.
  await filters.getByRole("button", { name: /^Approved/ }).click();
  await expect(named(page, "X" + long.slice(1))).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(named(page, "X" + long.slice(1))).toBeVisible();
  await expect(filters.getByRole("button", { name: /^All/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // A very long name and message never push anything off screen.
  for (const width of [390, 768, 820, 1024, 1280, 1440, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(phone).toHaveCount(width > 720 ? 1 : 0);
    if (width > 720) await named(page, "X" + long.slice(1)).click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      `${width}px`,
    ).toBeTruthy();
  }
  await named(page, "X" + long.slice(1)).click();
  const longSheet = page.getByRole("dialog");
  for (const name of ["Check and retry", "Duplicate", "Delete"])
    await expect(longSheet.getByRole("button", { name })).toBeInViewport({
      ratio: 1,
    });
  await longSheet.getByRole("button", { name: "Delete" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete template?" });
  await expect(confirm).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await confirm.getByRole("button", { name: "Delete template" }).click();
  await expect(page.getByText("Template deleted.")).toBeVisible();
  expect(deleted).toEqual(["long"]);
});

test("an image header template is uploaded, approved and sent with a file", async ({
  page,
  request,
}) => {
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
    `template-media-${Date.now()}@example.test`,
    "Qa7-whatsapp-template-test-password",
  );
  const { id } = await api("/workspaces", "POST", { name: "Media headers" });
  const base = `/workspaces/${id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  const file = {
    name: "menu.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    ),
  };

  await openLibrary(page);
  await page.getByRole("button", { name: "Create template" }).click();
  await page.getByRole("button", { name: /^Start from blank/ }).click();
  const editor = page.getByRole("dialog", { name: "Create template" });
  await nameBox(editor).fill("Menu Card");
  await expect(nameBox(editor)).toHaveValue("menu_card");
  await messageBox(editor).fill("Our *menu* is attached.");
  await editor.getByLabel("Media sample").click();
  await page.getByRole("option", { name: "Image" }).click();
  const submit = editor.getByRole("button", {
    name: "Submit for simulated review",
  });
  await submit.click();
  await expect(editor.getByText("Choose a sample file.")).toBeVisible();
  await editor.getByLabel("Sample file").setInputFiles(file);
  await expect(editor.getByRole("img", { name: "Header image" })).toBeVisible();
  await submit.click();
  const phone = customerPhone(page);
  await expect(phone.getByRole("heading", { name: "Menu card" })).toBeVisible();
  await expect(phone).toContainText("Approved.");
  await expect(phone.getByRole("img", { name: "Header image" })).toBeVisible();

  const connection = await api(`${base}/connection`);
  const data = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: connection.phone_id },
              contacts: [{ profile: { name: "Mira Shah" } }],
              messages: [
                {
                  id: `fake.media.${randomUUID()}`,
                  from: "919800002124",
                  type: "text",
                  // Outside the reply window, so the inbox offers a template.
                  timestamp: String(Math.floor(Date.now() / 1000) - 25 * 3600),
                  text: { body: "Menu please" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const signature = createHmac("sha256", "local-webhook-test-secret")
    .update(data)
    .digest("hex");
  const delivered = await request.post(
    `${process.env.E2E_API_URL || "http://localhost:8080"}/webhooks/meta`,
    {
      data,
      headers: {
        "Content-Type": "application/json",
        "X-Hub-Signature-256": `sha256=${signature}`,
      },
    },
  );
  expect(delivered.ok()).toBeTruthy();
  await expect
    .poll(async () => (await api(`${base}/conversations`)).length)
    .toBe(1);

  await page.goto("/");
  await page.getByRole("button", { name: /Mira Shah/ }).click();
  await page.getByRole("button", { name: "See all" }).click();
  await templateMenu(page).getByRole("button", { name: "Menu card" }).click();
  const picker = templateReply(page);
  const send = picker.getByRole("button", { name: "Send template" });
  await expect(send).toBeDisabled();
  await picker.getByLabel("Header file").setInputFiles(file);
  await expect(picker.getByText("File attached.")).toBeVisible();
  await picker.getByRole("button", { name: "Use the sample file" }).click();
  await expect(picker.getByText("Using the sample file.")).toBeVisible();
  await send.click();
  const message = page
    .locator(".bubble")
    .filter({ hasText: "Our menu is attached." });
  await expect(message.getByText("read", { exact: true })).toBeVisible();
  await expect(
    message.getByRole("button", { name: "Open image" }),
  ).toBeVisible();
  await expect(message.getByRole("img", { name: "Attachment" })).toBeVisible();
  await expect(message.locator("strong")).toHaveText("menu");

  // The approved template is copied, then deleted.
  await openLibrary(page);
  // Its menu is small, with one action per line and an icon on each.
  await library(page)
    .getByRole("button", { name: "More for Menu card" })
    .click();
  const actions = page.getByRole("menuitem");
  await expect(actions).toHaveText(["Duplicate", "Delete"]);
  await expect(actions.locator("svg")).toHaveCount(2);
  const [first, second] = await Promise.all(
    [0, 1].map((i) => actions.nth(i).boundingBox()),
  );
  expect(second!.y).toBeGreaterThanOrEqual(first!.y + first!.height);
  expect(second!.x).toBe(first!.x);
  expect((await page.getByRole("menu").boundingBox())!.width).toBeLessThan(240);
  await page.keyboard.press("Escape");
  await choose(page, "Menu card", "Duplicate");
  await expect(nameBox(editor)).toHaveValue("menu_card_v2");
  await expect(messageBox(editor)).toHaveValue("Our *menu* is attached.");
  await editor.getByRole("button", { name: "Back" }).click();
  await named(page, "Menu card").click();
  await expect(phone.locator("strong")).toHaveText("menu");
  await choose(page, "Menu card", "Delete");
  const confirm = page.getByRole("dialog", { name: "Delete template?" });
  await expect(confirm).toContainText("menu_card");
  await expect(confirm).toContainText("English (US)");
  await expect(confirm).toContainText("30 days");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(named(page, "Menu card")).toHaveCount(1);
  await choose(page, "Menu card", "Delete");
  await confirm.getByRole("button", { name: "Delete template" }).click();
  await expect(page.getByText("Template deleted.")).toBeVisible();
  await expect(named(page, "Menu card")).toHaveCount(0);
  await expect(phone.getByLabel("Message preview")).not.toContainText("menu");
  await library(page)
    .getByRole("button", { name: "More for Hello world" })
    .click();
  await expect(page.getByRole("menuitem")).toHaveText(["Duplicate"]);
});

test("a location template is saved with a usual place and sent with it", async ({
  page,
  request,
}) => {
  const { base } = await templateWorkspace(page, "template-location");
  const connection = await (
    await page.request.get(`/api/v1${base}/connection`)
  ).json();
  const data = JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        changes: [
          {
            value: {
              metadata: { phone_number_id: connection.phone_id },
              contacts: [{ profile: { name: "Mira Shah" } }],
              messages: [
                {
                  id: `fake.location.${randomUUID()}`,
                  from: "919800002125",
                  type: "text",
                  timestamp: String(Math.floor(Date.now() / 1000)),
                  text: { body: "Is it ready?" },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  const signature = createHmac("sha256", "local-webhook-test-secret")
    .update(data)
    .digest("hex");
  const delivered = await request.post(
    `${process.env.E2E_API_URL || "http://localhost:8080"}/webhooks/meta`,
    {
      data,
      headers: {
        "Content-Type": "application/json",
        "X-Hub-Signature-256": `sha256=${signature}`,
      },
    },
  );
  expect(delivered.ok()).toBeTruthy();

  await openLibrary(page);
  await page.getByRole("button", { name: "Create template" }).click();
  await page.getByRole("button", { name: "Start from blank" }).click();
  const editor = page.getByRole("dialog", { name: "Create template" });
  await nameBox(editor).fill("pickup_place");
  await messageBox(editor).fill("Hi {{1}}, your order is ready to collect.");
  await sample(editor, "1").fill("Priya");
  await editor.getByLabel("Media sample").click();
  await page.getByRole("option", { name: "Location" }).click();
  await expect(
    editor.getByRole("textbox", { name: "Header", exact: true }),
  ).toHaveCount(0);
  await editor.getByLabel("Place name").fill("Relay Bakes");
  await editor.getByLabel("Address").fill("MG Road, Kochi");
  await editor.getByLabel("Map position").fill("Kochi");
  await expect(editor.getByLabel("Message preview")).toContainText(
    "MG Road, Kochi",
  );
  await page.screenshot({
    path: "test-results/location-editor.png",
  });
  await editor
    .getByRole("button", { name: "Submit for simulated review" })
    .click();
  await expect(editor.getByLabel("Map position")).toBeFocused();
  await editor.getByLabel("Map position").fill("9.9312, 76.2673");
  await editor
    .getByRole("button", { name: "Submit for simulated review" })
    .click();
  await expect(customerPhone(page)).toContainText("Approved.");
  await expect(customerPhone(page)).toContainText("Relay Bakes");

  await page.goto("/");
  await page.getByRole("button", { name: /Mira Shah/ }).click();
  await page.getByRole("button", { name: "Message templates" }).click();
  await templateMenu(page)
    .getByRole("button", { name: "Pickup place" })
    .click();
  const picker = templateReply(page);
  // Only what the template cannot know is left, with its sample as a hint.
  const first = picker.getByLabel("Template value 1");
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute("placeholder", "e.g. Priya");
  await first.fill("Mira");
  await expect(picker.getByLabel("Address")).toHaveValue("MG Road, Kochi");
  const send = picker.getByRole("button", { name: "Send template" });
  await picker.getByLabel("Map position").fill("here");
  await expect(picker.getByRole("alert")).toContainText("map position");
  await expect(send).toBeDisabled();
  await picker.getByLabel("Map position").fill("9.93, 76.26");
  await picker.getByLabel("Place name").fill("Relay Bakes North");
  await page.screenshot({ path: "test-results/location-reply.png" });
  await send.click();
  const message = page
    .locator(".bubble")
    .filter({ hasText: "Hi Mira, your order is ready to collect." });
  await expect(message.getByText("read", { exact: true })).toBeVisible();
  await expect(message).toContainText("Relay Bakes North");
});
