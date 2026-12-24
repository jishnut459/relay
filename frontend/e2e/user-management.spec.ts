import { createAccount } from "./account";
import { freshAuthWindow } from "./auth-window";
import { test, expect } from "@playwright/test";
import { verifyEmailPreview } from "./email-preview";

freshAuthWindow();

test("admin invites an agent into a team, manages access and revokes invitations", async ({
  page,
  browser,
  request,
}) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const headers = { Origin: origin, "X-CSRF": "1" };
  const stamp = Date.now();
  const email = `team-owner-${stamp}@example.test`;
  const agentEmail = `team-agent-${stamp}@example.test`;
  const password = "Qa7-user-management-test-password";
  await createAccount(page.request, email, password);
  const created = await page.request.post("/api/v1/workspaces", {
    headers,
    data: { name: "Acme user management" },
  });
  expect(created.ok()).toBeTruthy();
  const { id: wid } = await created.json();
  // Without a number, the inbox shows only until the connection loads.
  const connected = await page.request.put(
    `/api/v1/workspaces/${wid}/connection`,
    { headers, data: { mode: "fake" } },
  );
  expect(connected.ok()).toBeTruthy();
  await page.goto("/");
  await page
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "Team", exact: true })
    .click();
  await page
    .getByRole("button", { name: "User Management", exact: true })
    .click();
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("button", { name: "Add team", exact: true }).click();
  await page.getByLabel("Team name").fill("Support");
  await page.getByRole("button", { name: "Save team", exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Team saved");
  await page.getByRole("button", { name: "Users", exact: true }).click();
  await page.getByRole("button", { name: "Add users", exact: true }).click();
  // No warning until the email has been left or Send pressed.
  const problem = page.getByText("Enter a valid email");
  const typed = page.getByLabel("Email 1");
  await page.getByLabel("Full name 1").fill("Typing");
  await expect(problem).toHaveCount(0);
  await typed.fill("typ");
  await expect(problem).toHaveCount(0);
  await typed.blur();
  await expect(problem).toBeVisible();
  await typed.fill("typing@example.test");
  await expect(problem).toHaveCount(0);
  await typed.fill("");
  await page.getByRole("button", { name: "+ Add another" }).click();
  await page.getByLabel("Full name 2").fill("Unvisited");
  await page
    .getByRole("button", { name: "Send 2 invitations", exact: true })
    .click();
  await expect(problem).toHaveCount(2);
  await page.getByRole("button", { name: "Remove row 2" }).click();
  await page.getByLabel("Full name 1").fill("");
  await page.getByLabel("Full name 1").fill("Maya Support");
  await page.getByLabel("Email 1").fill(agentEmail);
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/Default team/).uncheck();
  await dialog.getByLabel("Support", { exact: true }).check();
  await expect(dialog).toContainText("0 of 10 agent places used");
  await dialog.getByRole("combobox", { name: "Working hours: start" }).click();
  await page.getByRole("option", { name: "8:30 AM", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Send invitation", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Invitation sent");
  await expect(page.getByText("pending", { exact: true })).toBeVisible();
  await page.screenshot({
    path: "test-results/user-management-desktop.png",
    fullPage: true,
    animations: "disabled",
  });
  const mailpit = process.env.MAILPIT_URL || "http://localhost:8025";
  async function invitationURL() {
    const listing = await (
      await request.get(`${mailpit}/api/v1/messages`)
    ).json();
    const found = listing.messages.find((m: { To: { Address: string }[] }) =>
      m.To.some((t) => t.Address === agentEmail),
    );
    expect(found).toBeTruthy();
    const mail = await (
      await request.get(`${mailpit}/api/v1/message/${found.ID}`)
    ).json();
    const token = /invite=([A-Za-z0-9_-]+)/.exec(mail.Text)?.[1];
    expect(token).toBeTruthy();
    expect(mail.Subject).toBe("You’re invited to join a workspace on Relay");
    const url = `${origin}/?invite=${token}`;
    expect(mail.Text).toContain(url);
    await verifyEmailPreview(browser, mail.HTML, "Accept invitation", url);
    return url;
  }
  const inviteURL = await invitationURL();
  const second = await browser.newContext({ baseURL: origin });
  const agent = await second.newPage();
  await agent.goto(inviteURL);
  await expect(
    agent.getByRole("heading", { name: "Join Acme user management" }),
  ).toBeVisible();
  await expect(agent.getByLabel("Work email")).toHaveValue(agentEmail);
  await expect(agent.getByLabel("Work email")).toHaveAttribute("readonly", "");
  await agent.getByLabel("Password", { exact: true }).fill(password);
  await agent.getByLabel("Confirm password").fill(password);
  await agent
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    agent.getByRole("button", { name: "Accept invitation", exact: true }),
  ).toBeEnabled();
  await expect(
    agent.getByRole("heading", { name: "Make room for great support" }),
  ).toHaveCount(0);
  await agent
    .getByRole("button", { name: "Accept invitation", exact: true })
    .click();
  await expect(
    agent.getByRole("region", { name: "Shared inbox" }),
  ).toBeVisible();
  // Agents have nothing but their own chats to filter.
  await expect(
    agent.getByRole("combobox", { name: "Filter assignment" }),
  ).toHaveCount(0);
  await agent.getByRole("button", { name: "Account menu" }).click();
  await agent.getByRole("menuitem", { name: "Go offline" }).click();
  // With shifts, ending this one early is already selected.
  const offline = agent.getByRole("dialog");
  await expect(offline.getByLabel("Until my next shift")).toBeChecked();
  await expect(offline).toContainText(/Back \w{3},? \d+ \w{3}, 8:30 AM/);
  await offline.getByRole("button", { name: "Go offline" }).click();
  await agent.getByRole("button", { name: "Account menu" }).click();
  await expect(agent.getByText(/^Until /)).toBeVisible();
  await agent.keyboard.press("Escape");
  await expect
    .poll(async () => {
      const response = await page.request.get(
        `/api/v1/workspaces/${wid}/members`,
      );
      return (await response.json()).some(
        (m: { email: string }) => m.email === agentEmail,
      );
    })
    .toBe(true);
  await page.reload();
  await page
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  await page
    .getByRole("navigation", { name: "Settings sections" })
    .getByRole("button", { name: "Team", exact: true })
    .click();
  await page
    .getByRole("button", { name: "User Management", exact: true })
    .click();
  const row = page.getByRole("row").filter({ hasText: agentEmail });
  await expect(row).toContainText("Maya Support");
  await expect(row).toContainText("Support");
  await expect(row).toContainText("Mon to Sat, 08:30 to 18:00");
  await row
    .getByRole("button", { name: `Edit ${agentEmail}`, exact: true })
    .click();
  await page.getByRole("dialog").getByLabel("Always available").check();
  await page.getByRole("button", { name: "Save user", exact: true }).click();
  await expect(row).toContainText("Always available");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Without shifts there is nothing to return to, so a time is required.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Go offline" }).click();
  const away = page.getByRole("dialog");
  const confirm = away.getByRole("button", { name: "Go offline" });
  await expect(away.getByLabel("Until my next shift")).toHaveCount(0);
  await expect(confirm).toBeDisabled();
  await away.getByRole("button", { name: "Back on date" }).click();
  // The past cannot be picked: not this month's days, nor an earlier month.
  await expect(
    page.getByRole("button", { name: "Previous month" }),
  ).toBeDisabled();
  const days = page.locator('[data-slot="calendar"] button[data-day]');
  const today = await page.evaluate(() => new Date().getDate());
  await expect(days.and(page.locator(":disabled"))).toHaveCount(today - 1);
  await page.getByRole("button", { name: "Next month" }).click();
  await days.first().click();
  await expect(confirm).toBeDisabled();
  await away.getByRole("combobox", { name: "Back at time" }).click();
  await page.getByRole("option", { name: "9:00 AM", exact: true }).click();
  await confirm.click();
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.getByRole("menu").getByText(/^Until /)).toBeVisible();
  await page.getByRole("menuitem", { name: "Go online" }).click();
  await page.setViewportSize({ width: 390, height: 700 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await page.getByRole("button", { name: "Add users", exact: true }).click();
  await page.getByLabel("Full name 1").fill("Pending teammate");
  await page.getByLabel("Email 1").fill(`pending-${stamp}@example.test`);
  // A second person in the same send, then taken out again.
  await page.getByRole("button", { name: "+ Add another" }).click();
  await page.getByRole("button", { name: "Remove row 2" }).click();
  await page.screenshot({
    path: "test-results/user-management-mobile.png",
    fullPage: true,
    animations: "disabled",
  });
  await page
    .getByRole("button", { name: "Send invitation", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Invitation sent");
  await page
    .getByRole("button", {
      name: `Resend invitation to pending-${stamp}@example.test`,
    })
    .click();
  await expect(page.getByRole("status")).toContainText("Invitation resent");
  await page
    .getByRole("button", {
      name: `Revoke invitation to pending-${stamp}@example.test`,
    })
    .click();
  await page
    .getByRole("button", { name: "Confirm revoke", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveText("Invitation revoked");
  await page.setViewportSize({ width: 1280, height: 900 });
  await row
    .getByRole("button", { name: `Remove ${agentEmail}`, exact: true })
    .click();
  const [removed] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        response.url().includes("/members/"),
    ),
    page.getByRole("button", { name: "Confirm removal", exact: true }).click(),
  ]);
  expect(removed.status()).toBe(204);
  await expect(row).toHaveCount(0);
  const session = await agent.request.get(
    `/api/v1/workspaces/${wid}/conversations`,
  );
  expect(session.status()).toBe(403);
  await expect(agent.getByRole("region", { name: "Shared inbox" })).toHaveCount(
    0,
  );
  await second.close();
});
