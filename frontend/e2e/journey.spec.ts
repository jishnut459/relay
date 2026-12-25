import { mailTo, mailToken, setPassword, signUpThroughEmail } from "./account";
import { freshAuthWindow } from "./auth-window";
import {
  assignAgent,
  conversationStatus,
  openChooser,
  showChats,
} from "./chat-controls";
import { verifyEmailPreview } from "./email-preview";
import { test, expect } from "@playwright/test";
const password = "Qa7-correct-horse-battery-staple";
freshAuthWindow();

test("signup shows field errors and lets users reveal both passwords", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "New to Relay? Create an account" })
    .click();
  const email = page.getByLabel("Work email");
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await email.fill("invalid-email");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(email).toBeFocused();
  await expect(email).toHaveAccessibleDescription(
    "Enter a valid email address.",
  );

  // Opening a link checks nothing; only submitting a password does.
  await page.goto("/?verify=not-a-real-link");
  const chosen = page.getByLabel("Password", { exact: true });
  const confirmation = page.getByLabel("Confirm password");
  await chosen.fill("aaa");
  await confirmation.fill("different");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();

  await expect(chosen).toBeFocused();
  await expect(chosen).toHaveAccessibleDescription(
    /Use at least 8 characters.*Add an uppercase letter.*Add a number.*Avoid using the same character three times in a row/,
  );
  await expect(confirmation).toHaveAccessibleDescription(
    /Passwords do not match/,
  );

  await expect(chosen).toHaveAttribute("type", "password");
  await expect(confirmation).toHaveAttribute("type", "password");
  await page
    .getByRole("button", { name: "Show password", exact: true })
    .click();
  await expect(chosen).toHaveAttribute("type", "text");
  await expect(confirmation).toHaveAttribute("type", "password");
  await page
    .getByRole("button", { name: "Show password confirmation" })
    .click();
  await expect(confirmation).toHaveAttribute("type", "text");
  await page
    .getByRole("button", { name: "Hide password", exact: true })
    .click();
  await expect(chosen).toHaveAttribute("type", "password");

  await chosen.fill(password);
  await confirmation.fill(password);
  await expect(confirmation).not.toHaveAttribute("aria-invalid", "true");
  await expect(chosen).not.toHaveAttribute("aria-invalid", "true");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "This verification link is invalid or has expired" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Request a new link" }).click();
  await expect(
    page.getByRole("button", { name: "Continue", exact: true }),
  ).toBeVisible();
});

test("onboarding and two-agent support", async ({ page, browser, request }) => {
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
  await signUpThroughEmail(page, ownerEmail, password);
  const welcome = await mailTo(page.request, ownerEmail);
  expect(welcome.Subject).toBe("Verify your email");
  const verifyURL = new URL(
    `/?verify=${await mailToken(page.request, ownerEmail, "verify")}`,
    page.url(),
  ).href;
  await verifyEmailPreview(browser, welcome.HTML, "Verify email", verifyURL);
  await page.goto(verifyURL);
  await expect(
    page
      .getByRole("alert")
      .filter({ hasText: "Sign out to finish creating the other account." }),
  ).toBeVisible();
  await page.goto("/");
  await page
    .getByRole("textbox", { name: "Workspace name" })
    .fill("Acme Support");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Set up your WhatsApp inbox" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Business profile")
    .fill("Thoughtful support for Acme customers");
  await page.getByRole("button", { name: "Save business profile" }).click();
  await expect(page.getByRole("status")).toHaveText("Business profile saved");
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "WhatsApp", exact: true })
    .click();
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
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "Team", exact: true })
    .click();
  await page
    .getByRole("button", { name: "User Management", exact: true })
    .click();
  await page.getByRole("button", { name: "Add users", exact: true }).click();
  await page.getByLabel("Full name 1").fill("Support Agent");
  await page.getByRole("textbox", { name: "Email 1" }).fill(agentEmail);
  // The run may happen outside the default working hours.
  await page.getByRole("dialog").getByLabel("Always available").check();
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
  await agent.goto(`/?invite=${token}`);
  await setPassword(agent, password);
  await agent.getByRole("button", { name: "Accept invitation" }).click();
  await expect(
    agent.getByRole("heading", { name: "Team Inbox", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Team Inbox", exact: true }).click();
  await page.getByRole("button", { name: "Simulate message" }).click();
  await page.getByLabel("Customer name").fill("Demo Customer");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Hello there");
  await page.getByRole("button", { name: "Receive message" }).click();
  // With an agent on the team the chat goes to them, not to the owner.
  await showChats(page, "Everyone");
  await page.getByRole("button", { name: /Demo Customer/ }).click();
  await expect(page.getByLabel("Message history")).toContainText("Hello there");
  await page.getByRole("button", { name: "Simulate message" }).click();
  await page.getByLabel("Customer name").fill("Demo Customer");
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Talk to a person");
  await page.getByRole("button", { name: "Receive message" }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "Talk to a person",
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
  await assignAgent(page, agentEmail);
  await expect(
    page
      .getByLabel("Message history")
      .locator(".timeline-activity")
      .filter({ hasText: `Conversation assigned to ${agentEmail}` }),
  ).toBeVisible();
  await assignAgent(page, "You");
  await expect(
    page
      .getByLabel("Message history")
      .locator(".timeline-activity")
      .filter({
        hasText: `Conversation reassigned from ${agentEmail} to ${ownerEmail}`,
      }),
  ).toBeVisible();
  await assignAgent(page, agentEmail);
  await page.reload();
  await showChats(page, "Everyone");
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
    agent.getByRole("textbox", { name: "Reply message", exact: true }),
  ).toBeEnabled();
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
  const customer = agent.getByRole("complementary", {
    name: "Customer overview",
  });
  await expect(customer).toContainText("Free reply window");
  await expect(customer).toContainText("time getting in touch");
  await customer.getByRole("button", { name: "+ Add tag" }).click();
  await agent.getByLabel("Add tag").fill("follow-up");
  // The reply may be visible to the owner before the agent's send/refresh has
  // finished. Clicking waits for the submit button to become enabled; pressing
  // Enter while it is disabled can skip the submission entirely.
  await agent.getByRole("button", { name: "Add tag", exact: true }).click();
  await expect(page.getByText("follow-up ×", { exact: true })).toBeVisible();
  await (
    await openChooser(agent)
  ).setFiles({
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
  await agent.getByRole("button", { name: "Add note", exact: true }).click();
  await expect(page.getByLabel("Message history")).toContainText(
    "Follow up tomorrow",
  );
  await conversationStatus(agent, "Closed");
  await expect(
    page.getByRole("button", { name: "Reopen", exact: true }),
  ).toBeVisible();
  await conversationStatus(agent, "Open");
  // Reassigning the chat closes the agent's open thread without an error.
  await assignAgent(page, "You");
  await expect(
    agent.getByRole("button", { name: /Demo Customer/ }),
  ).toHaveCount(0);
  await expect(agent.getByLabel("Message history")).toHaveCount(0);
  await expect(
    agent.locator('[role="alert"]:not(#__next-route-announcer__)'),
  ).toHaveCount(0);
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
  await page
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Save business profile", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "Team", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "User Management", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Automations", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Automations are coming soon",
      exact: true,
    }),
  ).toBeVisible();
  await sibling.close();
  await second.close();
});

test("order update template values preview and delivery", async ({ page }) => {
  await signUpThroughEmail(
    page,
    `templates-${Date.now()}@example.test`,
    password,
  );
  await page.getByLabel("Workspace name").fill("Order updates");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Set up your WhatsApp inbox" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "WhatsApp", exact: true })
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
  const picker = page.getByRole("dialog", { name: "Choose a template" });
  await picker.getByRole("button", { name: /order_update.*en_US/ }).click();
  await expect(
    picker.getByRole("button", { name: "Send template" }),
  ).toBeDisabled();
  await page.getByLabel("Template value 1").fill("Aarav");
  await page.getByLabel("Template value 2").fill("ORD-1001");
  await expect(picker.getByLabel("Message preview")).toContainText(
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
  await picker.getByRole("button", { name: "Send template" }).click();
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
  // The full suite shares the API's 20/minute authentication budget. Exercise
  // the visible retry path using its Retry-After rather than timing the suite.
  test.setTimeout(90000);
  const email = `reset-${Date.now()}@example.test`;
  const replacement = "Qa7-a-new-local-test-password";
  await signUpThroughEmail(page, email, password);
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
  expect(mail.Subject).toBe("Reset your Relay password");
  const resetURL = new URL(`/?reset=${token}`, reset.url()).href;
  expect(mail.Text).toContain(resetURL);
  await verifyEmailPreview(browser, mail.HTML, "Reset password", resetURL);
  await reset.goto(resetURL);
  await reset.getByLabel("Password", { exact: true }).fill(replacement);
  const submitReset = async () => {
    const response = reset.waitForResponse(
      (r) =>
        r.url().endsWith("/api/v1/auth/password-reset/confirm") &&
        r.request().method() === "POST",
    );
    await reset.getByRole("button", { name: "Update password" }).click();
    return response;
  };
  let confirmation = await submitReset();
  if (confirmation.status() === 429) {
    await expect(
      reset.getByRole("alert").filter({ hasText: "Try again shortly" }),
    ).toBeVisible();
    const retryAfter = Number(confirmation.headers()["retry-after"]);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    // This is the server's explicit backoff, not an arbitrary UI delay.
    await reset.waitForTimeout(retryAfter * 1000);
    confirmation = await submitReset();
  }
  expect(confirmation.status()).toBe(204);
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
