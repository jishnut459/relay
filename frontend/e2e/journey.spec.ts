import { test, expect, type Page } from "@playwright/test";
const password = "correct-horse-battery-staple";
async function signup(page: Page, email: string) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "New to Relay? Create an account" })
    .click();
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByText("Make room for great support", { exact: true }),
  ).toBeVisible();
}
test("onboarding, bot handover and two-agent support", async ({
  page,
  browser,
  request,
}) => {
  const stamp = Date.now(),
    ownerEmail = `owner-${stamp}@example.test`,
    agentEmail = `agent-${stamp}@example.test`;
  await page.goto("/");
  await expect(page.getByLabel("Work email")).toBeVisible();
  await page.screenshot({
    path: "test-results/sign-in-desktop.png",
    fullPage: true,
    animations: "disabled",
  });
  await signup(page, ownerEmail);
  await page
    .getByRole("textbox", { name: "Workspace name" })
    .fill("Acme Support");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Your workspace", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Business profile")
    .fill("Thoughtful support for Acme customers");
  await page.getByRole("button", { name: "Save business profile" }).click();
  await expect(page.getByRole("status")).toHaveText("Business profile saved");
  await page
    .getByRole("button", { name: "Connect simulated WhatsApp" })
    .click();
  await expect(page.getByText("Your simulated number is ready")).toBeVisible();
  await page
    .getByText("Prepare a real WhatsApp connection", { exact: true })
    .click();
  await expect(
    page.getByRole("region", { name: "Meta connection readiness" }),
  ).toContainText("Local demo mode");
  await expect(
    page.getByRole("region", { name: "Meta connection readiness" }),
  ).toContainText("Real credentials are disabled");
  await expect(page.getByLabel("System user access token")).toHaveCount(0);
  await page.screenshot({
    path: "test-results/meta-readiness.png",
    fullPage: true,
    animations: "disabled",
  });
  await page
    .getByText("Prepare a real WhatsApp connection", { exact: true })
    .click();
  // Invite a teammate and accept the single-use link from local email capture.
  await page.getByRole("textbox", { name: "Teammate email" }).fill(agentEmail);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("status")).toContainText("Invitation sent");
  await page.screenshot({
    path: "test-results/workspace-desktop.png",
    fullPage: true,
    animations: "disabled",
  });
  const mailResponse = await request.get(
    `${process.env.MAILPIT_URL || "http://localhost:8025"}/api/v1/messages`,
  );
  expect(mailResponse.ok()).toBeTruthy();
  const mailList = await mailResponse.json();
  const found = mailList.messages.find((m: { To: { Address: string }[] }) =>
    m.To.some((t) => t.Address === agentEmail),
  );
  expect(found).toBeTruthy();
  const mail = await (
    await request.get(
      `${process.env.MAILPIT_URL || "http://localhost:8025"}/api/v1/message/${found.ID}`,
    )
  ).json();
  const token = /invite=([A-Za-z0-9_-]+)/.exec(mail.Text)?.[1];
  expect(token).toBeTruthy();
  const second = await browser.newContext({
    baseURL: process.env.E2E_URL || "http://localhost:3000",
  });
  const agent = await second.newPage();
  await signup(agent, agentEmail);
  await agent.goto(`/?invite=${token}`);
  await agent.getByRole("button", { name: "Accept invitation" }).click();
  await expect(
    agent.getByRole("heading", { name: "Team Inbox", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Automations", exact: true }).click();
  await expect(page.getByText("Your conversation flow")).toBeVisible();
  await expect(
    page.locator('.react-flow__node[data-id="start"]'),
  ).toBeVisible();
  await expect(page.locator('.react-flow__node[data-id="menu"]')).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(4);
  await page.screenshot({
    path: "test-results/automation-desktop.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("combobox", { name: "Starter template" }).click();
  await page
    .getByRole("option", { name: "Business hours", exact: true })
    .click();
  await expect(
    page.locator('.react-flow__node[data-id="closed"]'),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Starter template" }).click();
  await page
    .getByRole("option", { name: "Welcome & menu", exact: true })
    .click();
  await expect(page.locator('.react-flow__node[data-id="menu"]')).toBeVisible();
  await page.getByRole("button", { name: "Publish workflow" }).click();
  await expect(page.getByRole("status")).toContainText("Workflow published");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Bot: Welcome!", { exact: false })).toBeVisible();
  await page
    .getByRole("textbox", { name: "Simulator reply" })
    .fill("Talk to a person");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("→ Handed over to your team")).toBeVisible();
  await page.getByRole("button", { name: "Team Inbox", exact: true }).click();
  await page.getByRole("button", { name: "Simulate message" }).click();
  await page.getByLabel("Customer name").fill("Demo Customer");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Hello there");
  await page.getByRole("button", { name: "Receive message" }).click();
  await page.getByRole("button", { name: /Demo Customer/ }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "Welcome! How can we help?",
  );
  await page.getByRole("button", { name: "Simulate message" }).click();
  await page.getByLabel("Customer name").fill("Demo Customer");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Talk to a person");
  await page.getByRole("button", { name: "Receive message" }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "A teammate will be with you shortly.",
  );
  await page.getByRole("button", { name: "Simulate message" }).click();
  await page.getByLabel("Customer name").fill("Demo Customer");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Customer invoice attached");
  await page.getByLabel("Customer attachment (optional)").setInputFiles({
    name: "invoice.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\nlocal customer invoice"),
  });
  await page.getByRole("button", { name: "Receive message" }).click();
  const inboundAttachment = page
    .locator(".bubble")
    .filter({ hasText: "Customer invoice attached" })
    .getByRole("link", { name: "Attachment", exact: true });
  await expect(inboundAttachment).toBeVisible();
  const invoiceResponse = await page.request.get(
    (await inboundAttachment.getAttribute("href"))!,
  );
  expect(invoiceResponse.status()).toBe(200);
  expect(invoiceResponse.headers()["content-type"]).toContain(
    "application/pdf",
  );
  expect(await invoiceResponse.text()).toBe("%PDF-1.4\nlocal customer invoice");
  await page.getByRole("combobox", { name: "Assign agent" }).click();
  await page.getByRole("option", { name: agentEmail, exact: true }).click();
  await expect(
    page
      .getByLabel("Message history")
      .locator(".timeline-activity")
      .filter({ hasText: `Conversation assigned to ${agentEmail}` }),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Assign agent" }).click();
  await page.getByRole("option", { name: "You", exact: true }).click();
  await expect(
    page
      .getByLabel("Message history")
      .locator(".timeline-activity")
      .filter({
        hasText: `Conversation reassigned from ${agentEmail} to ${ownerEmail}`,
      }),
  ).toBeVisible();
  await page.getByRole("combobox", { name: "Assign agent" }).click();
  await page.getByRole("option", { name: agentEmail, exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: /Demo Customer/ }).click();
  await expect(
    page
      .getByLabel("Message history")
      .locator(".timeline-activity")
      .filter({
        hasText: `Conversation reassigned from ${ownerEmail} to ${agentEmail}`,
      }),
  ).toBeVisible();
  await agent.getByRole("button", { name: /Demo Customer/ }).click();
  await expect(
    agent
      .locator(".thread-header")
      .getByText("Human support", { exact: false }),
  ).toBeVisible();
  await agent
    .getByRole("textbox", { name: "Reply message" })
    .fill("Hi, I can help with that.");
  await agent.getByRole("button", { name: "Send reply" }).click();
  await expect(agent.getByLabel("Message history")).toContainText(
    "Hi, I can help with that.",
  );
  await expect(
    agent
      .getByLabel("Message history")
      .getByText("read", { exact: true })
      .first(),
  ).toBeVisible();
  await expect(page.getByLabel("Message history")).toContainText(
    "Hi, I can help with that.",
  );
  await agent.getByLabel("Add tag").fill("follow-up");
  // The reply may be visible to the owner before the agent's send/refresh has
  // finished. Clicking waits for the submit button to become enabled; pressing
  // Enter while it is disabled can skip the submission entirely.
  await agent.getByRole("button", { name: "Add tag", exact: true }).click();
  await expect(page.getByText("follow-up ×", { exact: true })).toBeVisible();
  await agent.getByLabel("Attach file").setInputFiles({
    name: "test.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
      "base64",
    ),
  });
  await expect(
    agent.getByText("Attachment ready", { exact: false }),
  ).toBeVisible();
  await agent.getByLabel("Reply message").fill("Here is your attachment");
  await agent.getByRole("button", { name: "Send reply" }).click();
  const attachment = agent
    .locator(".bubble")
    .filter({ hasText: "Here is your attachment" })
    .getByRole("link", { name: "Attachment" });
  await expect(attachment).toBeVisible();
  const mediaResponse = await agent.request.get(
    (await attachment.getAttribute("href"))!,
  );
  expect(mediaResponse.status()).toBe(200);
  expect(mediaResponse.headers()["content-type"]).toContain("image/png");
  for (const [body, state] of [
    ["Testing [retry]", "read"],
    ["Testing [fail]", "failed"],
  ]) {
    await agent.getByLabel("Reply message").fill(body);
    await agent.getByRole("button", { name: "Send reply" }).click();
    const bubble = agent.locator(".bubble").filter({ hasText: body });
    await expect(bubble.getByText(state, { exact: true })).toBeVisible({
      timeout: 20000,
    });
  }
  await agent
    .getByRole("button", { name: "Private note", exact: true })
    .click();
  await agent
    .getByRole("textbox", { name: "Private note", exact: true })
    .fill("Follow up tomorrow");
  await agent.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "Follow up tomorrow",
  );
  await agent.getByRole("button", { name: "Close", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeVisible();
  await agent.getByRole("button", { name: "Reopen", exact: true }).click();
  await page.setViewportSize({ width: 1536, height: 960 });
  await expect(
    page.getByRole("complementary", { name: "Customer overview" }),
  ).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "Customer overview" }),
  ).toContainText("Demo Customer");
  await page.screenshot({
    path: "test-results/inbox-desktop.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 820, height: 1180 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBeTruthy();
  await page.screenshot({
    path: "test-results/inbox-tablet.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel("Reply message")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBeTruthy();
  await page
    .getByRole("button", { name: "Contact details", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Demo Customer");
  await page.screenshot({
    path: "test-results/contact-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Close", exact: true })
    .click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.screenshot({
    path: "test-results/inbox-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Back to conversations" }).click();
  await expect(
    page.getByRole("button", { name: /Demo Customer/ }),
  ).toBeVisible();
  // A second tab shares cookies: logout/login there must update the first tab's
  // identity and permissions, rather than leaving an editable owner screen.
  await page.setViewportSize({ width: 1280, height: 900 });
  const sibling = await page.context().newPage();
  await sibling.goto("/");
  await sibling.getByRole("button", { name: "Account menu" }).click();
  await sibling.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByLabel("Work email")).toBeVisible();
  await sibling.getByLabel("Work email").fill(agentEmail);
  await sibling.getByLabel("Password", { exact: true }).fill(password);
  await sibling.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("img", { name: `Signed in as ${agentEmail}` }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Automations", exact: true }).click();
  await expect(
    page.getByText("You have agent access.", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publish workflow" }),
  ).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save draft" })).toBeDisabled();
  await expect(page.getByLabel("Starter template")).toBeDisabled();
  await expect(page.getByLabel("New node type")).toBeDisabled();
  await expect(page.locator('.react-flow__node[data-id="menu"]')).toBeVisible();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Bot: Welcome!", { exact: false })).toBeVisible();
  await sibling.close();
  await second.close();
});

test("order update template values preview and delivery", async ({ page }) => {
  await signup(page, `templates-${Date.now()}@example.test`);
  await page.getByLabel("Workspace name").fill("Order updates");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Connect simulated WhatsApp" })
    .click();
  await expect(page.getByText("Your simulated number is ready")).toBeVisible();
  await page.getByRole("button", { name: "Team Inbox", exact: true }).click();
  await page.getByRole("button", { name: "Simulate message" }).click();
  await page.getByLabel("Customer name").fill("Template Customer");
  await page.getByRole("button", { name: "Receive message" }).click();
  await page.getByRole("button", { name: /Template Customer/ }).click();
  await page
    .getByRole("button", { name: "Message templates", exact: true })
    .click();
  await page.getByRole("combobox", { name: "Approved template" }).click();
  await page.getByRole("option", { name: /^order_update \(en_US\)/ }).click();
  await expect(page.getByRole("button", { name: "Send reply" })).toBeDisabled();
  await page.getByLabel("Template value 1").fill("Aarav");
  await page.getByLabel("Template value 2").fill("ORD-1001");
  await expect(page.getByLabel("Reply message")).toHaveValue(
    "Hi Aarav, your order ORD-1001 is on its way.",
  );
  await page.screenshot({
    path: "test-results/template-preview-desktop.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    )
    .toBeTruthy();
  await page.screenshot({
    path: "test-results/template-preview-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Send reply" }).click();
  const bubble = page
    .locator(".bubble")
    .filter({ hasText: "Hi Aarav, your order ORD-1001 is on its way." });
  await expect(bubble.getByText("read", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Reply message")).toHaveValue("");
  await page.getByLabel("Reply message").fill("Testing [uncertain]");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(
    page.getByText("Delivery uncertain", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Reply message").fill("A follow-up after verification");
  await expect(page.getByRole("button", { name: "Send reply" })).toBeDisabled();
  await page.getByRole("button", { name: "Resolve delivery" }).click();
  await expect(
    page.getByRole("button", { name: "Record verified outcome" }),
  ).toBeDisabled();
  await page
    .getByRole("combobox", { name: "Verified delivery outcome" })
    .click();
  await page
    .getByRole("option", { name: "Confirmed not sent", exact: true })
    .click();
  await page.getByLabel("I checked the recipient or provider records").check();
  await page.screenshot({
    path: "test-results/delivery-reconciliation-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Record verified outcome" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(
    page
      .locator(".bubble")
      .filter({ hasText: "A follow-up after verification" })
      .getByText("read", { exact: true }),
  ).toBeVisible();
});

test("password reset through local email revokes sessions and changes login", async ({
  page,
  browser,
  request,
}) => {
  const email = `reset-${Date.now()}@example.test`;
  const replacement = "a-new-local-test-password";
  await signup(page, email);
  const second = await browser.newContext({
    baseURL: process.env.E2E_URL || "http://localhost:3000",
  });
  const reset = await second.newPage();
  await reset.goto("/");
  await reset.getByRole("button", { name: "Forgot password?" }).click();
  await reset.getByLabel("Work email").fill(email);
  await reset.getByRole("button", { name: "Send reset link" }).click();
  await expect(reset.getByRole("status")).toContainText(
    "reset link is on its way",
  );
  const mailpit = process.env.MAILPIT_URL || "http://localhost:8025";
  const list = await (await request.get(`${mailpit}/api/v1/messages`)).json();
  const found = list.messages.find((m: { To: { Address: string }[] }) =>
    m.To.some((t) => t.Address === email),
  );
  expect(found).toBeTruthy();
  const mail = await (
    await request.get(`${mailpit}/api/v1/message/${found.ID}`)
  ).json();
  const token = /reset=([A-Za-z0-9_-]+)/.exec(mail.Text)?.[1];
  expect(token).toBeTruthy();
  await reset.goto(`/?reset=${token}`);
  await reset.getByLabel("Password", { exact: true }).fill(replacement);
  await reset.getByRole("button", { name: "Update password" }).click();
  await expect(reset.getByRole("status")).toContainText("Password updated");
  // The original authenticated browser must lose its session after reset.
  await page.reload();
  await expect(page.getByLabel("Work email")).toBeVisible();
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Invalid credentials" }),
  ).toBeVisible();
  await page.getByLabel("Password", { exact: true }).fill(replacement);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByText("Make room for great support", { exact: true }),
  ).toBeVisible();
  await second.close();
});
