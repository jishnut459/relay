import { test, expect, type Page } from "@playwright/test";

async function openSetup(page: Page) {
  const headerExpand = page
    .getByRole("banner")
    .getByRole("button", { name: "Expand navigation", exact: true });
  const sidebarExpand = page
    .getByRole("complementary", {
      name: "Business sidebar",
      includeHidden: true,
    })
    .getByRole("button", { name: "Expand navigation", exact: true });
  if (await headerExpand.isVisible()) await headerExpand.click();
  else if (await sidebarExpand.isVisible()) await sidebarExpand.click();
  await page
    .getByRole("button", { name: "Finish setting up your inbox", exact: true })
    .click();
  await expect(page.getByRole("region", { name: "Inbox setup" })).toBeVisible();
}

test("resumable guided simulation, failure recovery and optional team handoff", async ({
  page,
}) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const headers = { Origin: origin, "X-CSRF": "1" };
  const credentials = {
    email: `onboarding-${crypto.randomUUID()}@example.test`,
    password: "local-onboarding-password",
  };
  await page.goto("/");
  await page
    .getByRole("button", { name: "New to Relay? Create an account" })
    .click();
  await page.getByLabel("Work email").fill(credentials.email);
  await page.getByLabel("Password", { exact: true }).fill(credentials.password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await page.getByLabel("Workspace name").fill("Guided Support");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  await page.getByRole("button", { name: "Start guided setup" }).click();
  const setup = page.getByRole("region", { name: "Inbox setup" });
  const milestones = page.getByRole("list", { name: "Setup milestones" });
  await expect(setup).toContainText("Simulated walkthrough");
  await expect(
    page.getByRole("button", { name: "Invite a teammate (optional)" }),
  ).toHaveCount(0);
  await page.getByLabel("Business profile").fill("Friendly customer support");
  await page.getByLabel("Business timezone").fill("Asia/Kolkata");
  await page.getByRole("button", { name: "Save business profile" }).click();
  await expect(setup.getByRole("status")).toContainText(
    "Business profile saved",
  );
  await page
    .getByRole("radio", { name: "I use the WhatsApp Business app" })
    .check();
  await expect(setup).toContainText("Coexistence is not available yet");
  await expect(
    page.getByRole("button", { name: "Connect simulated WhatsApp" }),
  ).toHaveCount(0);
  await page.getByRole("radio", { name: "I use another API provider" }).check();
  await expect(setup).toContainText(
    "Moving a number from another API provider is not available yet",
  );
  await page.reload();
  await openSetup(page);
  await expect(page.getByLabel("Business profile")).toHaveValue(
    "Friendly customer support",
  );
  await expect(
    page.getByRole("radio", { name: "I use another API provider" }),
  ).toBeChecked();
  // Keyboard selection retains visible native radio focus.
  const dedicated = page.getByRole("radio", { name: "A new dedicated number" });
  await dedicated.focus();
  await page.keyboard.press("Space");
  await expect(dedicated).toBeChecked();
  await page
    .getByRole("button", { name: "Connect simulated WhatsApp" })
    .click();
  await expect(milestones.getByRole("listitem").nth(0)).toContainText(
    "Simulated evidence received",
  );
  await expect(milestones.getByRole("listitem").nth(1)).toContainText(
    "Waiting for evidence",
  );
  await expect(
    setup.getByRole("link", { name: "Open WhatsApp contact" }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Simulate message", exact: true })
    .click();
  await page.getByLabel("Customer name").fill("Walkthrough Customer");
  await page.getByRole("button", { name: "Receive message" }).click();
  await expect(
    page.getByRole("button", { name: "Open first conversation" }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/onboarding-desktop.png",
    fullPage: true,
  });
  // Sign out and back in without replaying the simulator or connection action.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByLabel("Work email").fill(credentials.email);
  await page.getByLabel("Password", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await openSetup(page);
  await page.getByRole("button", { name: "Open first conversation" }).click();
  await expect(page.getByLabel("Reply message", { exact: true })).toBeVisible();
  await page
    .getByLabel("Reply message", { exact: true })
    .fill("[fail] walkthrough");
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await expect(page.getByText("failed", { exact: true })).toBeVisible();
  await openSetup(page);
  await expect(milestones.getByRole("listitem").nth(2)).toContainText(
    "Waiting for evidence",
  );
  await expect(setup).toContainText(
    "Open the conversation to review the failure",
  );
  await page.getByRole("button", { name: "Open first conversation" }).click();
  await page
    .getByLabel("Reply message", { exact: true })
    .fill("Thanks for getting in touch!");
  await page.getByRole("button", { name: "Send reply", exact: true }).click();
  await openSetup(page);
  await expect(
    page.getByText("Simulated conversation complete", { exact: true }),
  ).toBeVisible();
  await expect(milestones.getByRole("listitem").nth(2)).toContainText(
    "Simulated evidence received",
  );
  // A read error retains saved progress and exposes a usable retry control.
  await page.route("**/api/v1/workspaces/*/onboarding", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ detail: "Setup status temporarily unavailable" }),
    }),
  );
  await page.getByRole("button", { name: "Check progress" }).click();
  await expect(setup.getByRole("alert")).toContainText(
    "Setup status temporarily unavailable",
  );
  await page.unroute("**/api/v1/workspaces/*/onboarding");
  await page.getByRole("button", { name: "Retry setup status" }).click();
  await expect(setup.getByRole("alert")).toHaveCount(0);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    if (
      await page
        .getByRole("button", { name: "Collapse navigation", exact: true })
        .isVisible()
    )
      await page
        .getByRole("button", { name: "Collapse navigation", exact: true })
        .click();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBeTruthy();
    await page.screenshot({
      path: `test-results/onboarding-mobile-${width}.png`,
      fullPage: true,
    });
  }
  await page
    .getByRole("button", { name: "Invite a teammate (optional)" })
    .click();
  await expect(
    page.getByRole("button", { name: "Add user", exact: true }),
  ).toBeVisible();
  // Switching workspaces exposes neither the other setup nor its conversation target.
  const other = await (
    await page.request.post("/api/v1/workspaces", {
      headers,
      data: { name: "Separate setup" },
    })
  ).json();
  await page.evaluate((id) => localStorage.setItem("workspace", id), other.id);
  await page.reload();
  await openSetup(page);
  await expect(page.getByLabel("Business profile")).toHaveValue("");
  await expect(
    page.getByRole("button", { name: "Open first conversation" }),
  ).toHaveCount(0);
  await expect(milestones.getByRole("listitem").nth(0)).toContainText(
    "Waiting for evidence",
  );
});
