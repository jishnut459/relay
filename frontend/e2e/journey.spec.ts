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
  // Invite a teammate and accept the single-use link from local email capture.
  await page.getByRole("textbox", { name: "Teammate email" }).fill(agentEmail);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByRole("status")).toContainText("Invitation sent");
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
    agent.getByRole("heading", { name: "Shared inbox", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Automation", exact: true }).click();
  await expect(page.getByText("Your conversation flow")).toBeVisible();
  await page.getByRole("button", { name: "Publish workflow" }).click();
  await expect(page.getByRole("status")).toContainText("Workflow published");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("Bot: Welcome!", { exact: false })).toBeVisible();
  await page
    .getByRole("textbox", { name: "Simulator reply" })
    .fill("Talk to a person");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByText("→ Handed over to your team")).toBeVisible();
  await page.getByRole("button", { name: "Shared inbox", exact: true }).click();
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
  await page
    .getByRole("combobox", { name: "Assign agent" })
    .selectOption({ label: agentEmail });
  await agent.getByRole("button", { name: /Demo Customer/ }).click();
  await expect(
    agent.getByText("Human support", { exact: false }),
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
  await agent.getByRole("button", { name: "Reopen", exact: true }).click();
  await page.screenshot({
    path: "test-results/inbox-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByLabel("Reply message")).toBeVisible();
  await page.screenshot({
    path: "test-results/inbox-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Back to conversations" }).click();
  await expect(
    page.getByRole("button", { name: /Demo Customer/ }),
  ).toBeVisible();
  await second.close();
});
