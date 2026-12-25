import { createAccount } from "./account";
import { openPage } from "./navigate";
import { createHmac, randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";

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

  async function openLibrary() {
    await page.getByRole("button", { name: "Reports", exact: true }).waitFor();
    await page
      .getByRole("button", { name: "Automations", exact: true })
      .click();
    await page.getByRole("tab", { name: "Templates" }).click();
    await expect(page.getByText("Simulated review and delivery")).toBeVisible();
  }
  await page.goto("/");
  await openLibrary();
  await page.getByRole("button", { name: "New template" }).click();
  await page.getByRole("button", { name: /^Start from blank/ }).click();
  const editor = page.getByRole("dialog", { name: /WhatsApp template/ });
  await editor.getByLabel("Template name").fill("unfinished_delivery_draft");
  await expect(editor.getByLabel("Purpose")).toContainText("Other");
  await editor.getByLabel("Purpose").click();
  await page.getByRole("option", { name: "Orders" }).click();
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Template draft saved.")).toBeVisible();
  await page.reload();
  await openLibrary();
  await page
    .getByRole("searchbox", { name: "Search template library" })
    .fill("unfinished");
  const unfinished = page
    .getByRole("listitem")
    .filter({ hasText: "unfinished_delivery_draft" });
  await unfinished.getByRole("button", { name: "Edit draft" }).click();
  await expect(editor.getByLabel("Message body")).toHaveValue("");
  await expect(editor.getByLabel("Purpose")).toContainText("Orders");
  await editor.getByRole("button", { name: "Back" }).click();

  // A promotion is built with buttons, checked, then abandoned on purpose.
  await page.getByRole("button", { name: "New template" }).click();
  const offer = page.getByRole("listitem").filter({ hasText: "Weekend offer" });
  // The starting point already looks like the message the customer gets.
  await expect(
    offer.getByLabel("Message preview").locator("mark").first(),
  ).toHaveText("Sam Rivera");
  await offer.getByRole("button", { name: "Weekend offer" }).click();
  const phone = page.getByRole("dialog", { name: "Weekend offer" });
  await expect(phone.getByLabel("Message preview")).toContainText("Sam Rivera");
  await page.keyboard.press("Escape");
  await page
    .getByRole("listitem")
    .filter({ hasText: "Weekend offer" })
    .getByRole("button", { name: "Use this" })
    .click();
  const submit = editor.getByRole("button", {
    name: "Submit for simulated review",
  });
  await expect(editor.getByLabel("Purpose")).toContainText("Offers");
  await editor.getByRole("button", { name: "Add quick reply" }).click();
  await editor.getByLabel("Button 1 label").fill("Book now");
  await editor.getByRole("button", { name: "Add website" }).click();
  await editor.getByLabel("Button 2 label").fill("See offer");
  await editor
    .getByLabel("Button 2 link", { exact: true })
    .fill("https://example.test/o/{{1}}");
  const preview = editor.getByLabel("Message preview");
  await expect(preview).toContainText("Book now");
  await expect(preview).toContainText("See offer");
  await expect(submit).toBeDisabled();
  await expect(
    editor.getByText("Give the link variable a sample value."),
  ).toBeVisible();
  await editor.getByLabel("Button 2 link example").fill("spring");
  await expect(submit).toBeEnabled();
  await editor.getByRole("button", { name: "Back" }).click();
  await page.getByRole("button", { name: "Discard" }).click();

  await page.getByRole("button", { name: "New template" }).click();
  await page
    .getByRole("listitem")
    .filter({ hasText: "Appointment reminder" })
    .getByRole("button", { name: "Use this" })
    .click();
  await editor
    .getByLabel("Template name")
    .fill("simulate_rejection_appointment");
  await editor.getByLabel("Category").click();
  await page.getByRole("option", { name: "Marketing" }).click();
  await editor.getByLabel("Header (optional)").fill("Visit {{topic}}");
  await editor.getByLabel("Fictional example for header Topic").fill("Dental");
  await editor.getByRole("button", { name: "Add quick reply" }).click();
  await editor.getByLabel("Button 1 label").fill("Confirm");
  await editor.getByRole("button", { name: "Add website" }).click();
  await editor.getByLabel("Button 2 label").fill("Directions");
  await editor
    .getByLabel("Button 2 link", { exact: true })
    .fill("https://example.test/d/{{1}}");
  await editor.getByLabel("Button 2 link example").fill("main");
  await editor
    .getByRole("button", { name: "Submit for simulated review" })
    .click();
  const rejected = page
    .getByRole("listitem")
    .filter({ hasText: "simulate_rejection_appointment" });
  await expect(
    rejected.getByText("Simulated rejection for review practice."),
  ).toBeVisible();
  await rejected.getByRole("button", { name: "Duplicate" }).click();
  await expect(editor.getByLabel("Template name")).toHaveValue(
    "simulate_rejection_appointment_v2",
  );
  await expect(
    editor.getByLabel("Fictional example for Customer name"),
  ).toHaveValue("Sam Rivera");
  await expect(editor.getByLabel("Category")).toContainText("Marketing");
  await expect(editor.getByLabel("Header (optional)")).toHaveValue(
    "Visit {{topic}}",
  );
  await expect(editor.getByLabel("Button 2 label")).toHaveValue("Directions");
  await editor.getByLabel("Template name").fill("confirmed_appointment_prompt");
  await editor.getByLabel("Footer (optional)").fill("Relay clinic");
  await editor
    .getByRole("button", { name: "Submit for simulated review" })
    .click();
  const approved = page
    .getByRole("listitem")
    .filter({ hasText: "confirmed_appointment_prompt" });
  await expect(approved.getByText("Approved", { exact: true })).toBeVisible();
  const bubble = approved.getByLabel("Message preview");
  await expect(bubble).toContainText("Relay clinic");
  await expect(bubble).toContainText("Directions");
  await expect(bubble.locator("mark").first()).toHaveText("Sam Rivera");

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
    await agent
      .getByLabel("Reply message")
      .fill("My unfinished free-form reply");
    await agent.getByRole("button", { name: "Choose a template" }).click();
    const picker = agent.getByRole("dialog", { name: "Choose a template" });
    const search = picker.getByRole("searchbox", {
      name: "Search approved templates",
    });
    await search.fill("order update");
    await expect(
      picker.getByRole("button", { name: /order_update.*en_US/ }),
    ).toBeVisible();
    await expect(
      picker.getByRole("button", { name: /order_update.*en_GB/ }),
    ).toBeVisible();
    await search.fill("need to reschedule");
    await expect(
      picker.getByRole("button", { name: /confirmed_appointment_prompt/ }),
    ).toBeVisible();
    await search.press("ArrowDown");
    await agent.keyboard.press("Enter");
    await expect(
      picker.getByRole("heading", { name: "confirmed_appointment_prompt" }),
    ).toBeFocused();
    const send = picker.getByRole("button", { name: "Send template" });
    await expect(send).toBeDisabled();
    await picker.getByLabel("Header: Topic").fill("Cleaning");
    await picker.getByLabel("Directions link ending").fill("north wing");
    await picker.getByRole("button", { name: "Use contact name" }).click();
    await expect(picker.getByLabel("Customer name")).toHaveValue("Priya Rao");
    await picker.getByLabel("Customer name").fill("Priya");
    await picker.getByLabel("Appointment date").fill("Friday at noon");
    await expect(picker.getByLabel("Message preview")).toContainText(
      "Hi Priya, this is a reminder about your appointment on Friday at noon.",
    );
    await expect(picker.getByLabel("Message preview")).toContainText(
      "Relay clinic",
    );
    await expect(picker.getByText("Sam Rivera")).toHaveCount(0);
    await agent.keyboard.press("Escape");
    await expect(agent.getByLabel("Reply message")).toHaveValue(
      "My unfinished free-form reply",
    );
    await agent.setViewportSize({ width: 390, height: 700 });
    await agent.getByRole("button", { name: "Choose a template" }).click();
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
    await expect(message).toContainText("[Directions]");
    await expect(
      agent.getByRole("button", { name: "Send reply", exact: true }),
    ).toBeDisabled();
    await webhook("Confirm", now(), true);
    await expect(
      agent.locator(".bubble-inbound").filter({ hasText: /Confirm/ }),
    ).toBeVisible();
    await webhook("Thanks for confirming", now());
    await expect(
      agent.getByRole("button", { name: "Send reply", exact: true }),
    ).toBeEnabled();
    await expect(agent.getByLabel("Reply message")).toHaveValue(
      "My unfinished free-form reply",
    );
  } finally {
    await agentContext.close();
  }
});

test("template cards show the whole message and open in full", async ({
  page,
}) => {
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
  const credentials = {
    email: `template-cards-${Date.now()}@example.test`,
    password: "Qa7-whatsapp-template-test-password",
  };
  await createAccount(page.request, credentials.email, credentials.password);
  const { id } = await api("/workspaces", "POST", { name: "Cards" });
  const base = `/workspaces/${id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  const long = "x".repeat(200);
  for (const [name, body, footer] of [
    ["", "", ""],
    [long, "long ".repeat(800), "Footer only in dialog"],
  ])
    await api(`${base}/template-drafts`, "POST", {
      name,
      body,
      footer,
      language: "en_US",
      parameter_format: "NAMED",
      examples: {},
      revision: 0,
    });

  async function openLibrary() {
    await openPage(page, "Automations");
    await page.getByRole("tab", { name: "Templates" }).click();
  }
  const cards = page
    .getByRole("list", { name: "Template library" })
    .getByRole("listitem");
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await openLibrary();
    await expect(cards.filter({ hasText: "Untitled draft" })).toHaveCount(1);
    // Only the very long message is cut short.
    await expect(
      cards.filter({ hasText: long }).getByText("See full message"),
    ).toBeVisible();
    await expect(cards.getByText("See full message")).toHaveCount(1);
    // Cards in one row line up.
    const boxes = await cards.evaluateAll((els) =>
      els.map((el) => {
        const { top, height } = el.getBoundingClientRect();
        return [Math.round(top), Math.round(height)];
      }),
    );
    expect(new Set(boxes.map(String)).size).toBe(
      new Set(boxes.map(([top]) => top)).size,
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBeTruthy();
  }
  await cards
    .filter({ hasText: long })
    .getByRole("button", { name: "Edit draft" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Edit WhatsApp template draft" }),
  ).toBeVisible();
  // The builder is still open at phone width: nothing may spill off screen.
  const builder = page.getByRole("dialog", {
    name: "Edit WhatsApp template draft",
  });
  for (const control of [
    builder.getByRole("button", { name: "Back" }),
    builder.getByRole("button", { name: "Save draft" }),
    builder.getByLabel("Template name"),
    builder.getByLabel("Message body"),
    builder.getByLabel("Message preview"),
  ]) {
    await expect
      .poll(async () => {
        const box = (await control.boundingBox())!;
        return box.x >= 0 && box.x + box.width <= 320;
      })
      .toBeTruthy();
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: long }).click();
  await expect(page.getByRole("dialog")).toContainText("Footer only in dialog");
  await page.keyboard.press("Escape");
  // On a phone a closing dialog also leaves the browser history. Reloading
  // before that lands would cancel the reload.
  await expect
    .poll(() => page.evaluate(() => history.state?.relayDepth ?? 0))
    .toBe(0);

  // A button the inbox cannot send must not break the page.
  await page.route("**/template-library", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        connected: true,
        simulated: true,
        entries: [
          {
            id: "1",
            name: "flow_from_manager",
            language: "en_US",
            header: "",
            body: "Open the form.",
            footer: "",
            buttons: [{ type: "FLOW", text: "Fill in" }],
            status: "APPROVED",
            category: "UTILITY",
            unsupported: "This template has a part the inbox cannot send yet.",
            editable: false,
            can_retry: false,
          },
        ],
      }),
    }),
  );
  await page.reload();
  await openLibrary();
  await page.getByRole("button", { name: "flow_from_manager" }).click();
  await expect(page.getByRole("dialog")).toContainText("Fill in");
  await page.keyboard.press("Escape");
  // On a phone, closing also steps back in history, which would stop a reload.
  await expect
    .poll(() => page.evaluate(() => history.state?.relayDepth ?? 0))
    .toBe(0);
  await page.unroute("**/template-library");

  await page.route("**/template-library", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ detail: "Library unavailable" }),
    }),
  );
  await page.reload();
  await openLibrary();
  await expect(page.getByText("Library unavailable")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "New template" }),
  ).toBeVisible();
  await expect(page.getByRole("tab", { name: "Quick replies" })).toBeVisible();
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

  await page.goto("/");
  await page.getByRole("button", { name: "Automations", exact: true }).click();
  await page.getByRole("tab", { name: "Templates" }).click();
  await page.getByRole("button", { name: "New template" }).click();
  await page.getByRole("button", { name: /^Start from blank/ }).click();
  const editor = page.getByRole("dialog", { name: /WhatsApp template/ });
  await editor.getByLabel("Template name").fill("Menu Card");
  await expect(editor.getByLabel("Template name")).toHaveValue("menu_card");
  await editor.getByLabel("Message body").fill("Our *menu* is attached.");
  await editor.getByLabel("Header type").click();
  await page.getByRole("option", { name: "Image" }).click();
  const submit = editor.getByRole("button", {
    name: "Submit for simulated review",
  });
  await expect(submit).toBeDisabled();
  await editor.getByLabel("Sample file").setInputFiles(file);
  await expect(editor.getByText("Sample uploaded.")).toBeVisible();
  await expect(editor.getByRole("img", { name: "Header image" })).toBeVisible();
  await submit.click();
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "menu_card" })
      .getByText("Approved", { exact: true }),
  ).toBeVisible();
  // A picture and a short message fit on the card in full.
  const menu = page.getByRole("listitem").filter({ hasText: "menu_card" });
  await expect(menu.getByRole("img", { name: "Header image" })).toBeVisible();
  await expect(menu.getByText("See full message")).toHaveCount(0);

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
  await page.getByRole("button", { name: "Choose a template" }).click();
  const picker = page.getByRole("dialog", { name: "Choose a template" });
  await picker.getByRole("button", { name: /menu_card/ }).click();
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
  await expect(message.getByRole("link", { name: "Attachment" })).toBeVisible();
  await expect(message.getByRole("img", { name: "Attachment" })).toBeVisible();
  await expect(message.locator("strong")).toHaveText("menu");

  // The approved template is copied, then deleted.
  await page.getByRole("button", { name: "Automations", exact: true }).click();
  await page.getByRole("tab", { name: "Templates" }).click();
  const card = page.getByRole("listitem").filter({ hasText: "menu_card" });
  await card.getByRole("button", { name: "Duplicate" }).click();
  await expect(editor.getByLabel("Template name")).toHaveValue("menu_card_v2");
  await expect(editor.getByLabel("Message body")).toHaveValue(
    "Our *menu* is attached.",
  );
  await editor.getByRole("button", { name: "Back" }).click();
  await expect(card.locator("strong")).toHaveText("menu");
  await card.getByRole("button", { name: "Delete" }).click();
  const confirm = page.getByRole("dialog", { name: "Delete template?" });
  await expect(confirm).toContainText("menu_card");
  await expect(confirm).toContainText("English (US)");
  await expect(confirm).toContainText("30 days");
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(card).toHaveCount(1);
  await card.getByRole("button", { name: "Delete" }).click();
  await confirm.getByRole("button", { name: "Delete template" }).click();
  await expect(page.getByText("Template deleted.")).toBeVisible();
  await expect(card).toHaveCount(0);
  const builtin = page.getByRole("listitem").filter({ hasText: "hello_world" });
  await expect(
    builtin.getByRole("button", { name: "Duplicate" }),
  ).toBeVisible();
  await expect(builtin.getByRole("button", { name: "Delete" })).toHaveCount(0);
});
