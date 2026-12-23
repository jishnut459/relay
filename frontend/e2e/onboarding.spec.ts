import { signUpThroughEmail } from "./account";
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
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Continue setup", exact: true })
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
    password: "Qa7-local-onboarding-password",
  };
  await page.goto("/");
  const focusedEmail = page.getByLabel("Work email");
  await expect(focusedEmail).toBeVisible();
  await page.emulateMedia({ forcedColors: "active" });
  await page.keyboard.press("Tab");
  await expect(focusedEmail).toBeFocused();
  await expect(focusedEmail).toHaveCSS("outline-style", "solid");
  await page.emulateMedia({ forcedColors: "none" });
  await signUpThroughEmail(page, credentials.email, credentials.password);
  await page.getByLabel("Workspace name").fill("Guided Support");
  await page
    .getByRole("button", { name: "Create workspace", exact: true })
    .click();
  const setup = page.getByRole("region", { name: "Inbox setup" });
  const milestones = page.getByRole("list", { name: "Setup milestones" });
  await expect(setup).toContainText("Simulation · No real messages");
  await expect(
    page.getByRole("button", { name: "Invite a teammate (optional)" }),
  ).toHaveCount(0);
  await expect(page.getByLabel("Business profile")).toHaveAttribute(
    "required",
    "",
  );
  await page.getByLabel("Business profile").fill("Friendly customer support");
  const timezone = page.getByRole("combobox", { name: "Business timezone" });
  const before = await timezone.inputValue();
  await timezone.fill("nowhere at all");
  await expect(page.getByText("No matching timezone")).toBeVisible();
  await timezone.press("Escape");
  await timezone.blur();
  await expect(timezone).toHaveValue(before);
  await timezone.fill("kolkata");
  await page
    .getByRole("option", { name: /Kolkata/ })
    .first()
    .click();
  await expect(timezone).toHaveValue(/Kolkata \(UTC\+05:30\)/);
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(setup).toContainText("Step 2 of 4");
  await page
    .getByRole("radio", { name: "I use the WhatsApp Business app" })
    .check();
  await expect(setup).toContainText(
    "WhatsApp Business app connection unavailable",
  );
  await expect(
    page.getByRole("button", { name: "Connect simulated WhatsApp" }),
  ).toHaveCount(0);
  await page.getByRole("radio", { name: "I use another API provider" }).check();
  await expect(setup).toContainText("Provider migration unavailable");
  await page.reload();
  await openSetup(page);
  const businessStep = milestones.getByRole("button", {
    name: "Your business",
  });
  await businessStep.click();
  await expect(milestones.getByRole("listitem").first()).toHaveAttribute(
    "aria-current",
    "step",
  );
  await page.getByLabel("Business profile").fill("Unsaved test edit");
  await page.getByRole("button", { name: "Return to WhatsApp setup" }).click();
  await expect(milestones.getByRole("listitem").nth(1)).toHaveAttribute(
    "aria-current",
    "step",
  );
  await businessStep.click();
  await expect(page.getByLabel("Business profile")).toHaveValue(
    "Friendly customer support",
  );
  await page.getByRole("button", { name: "Save and continue" }).click();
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
  await expect(milestones.getByRole("listitem").nth(1)).toContainText(
    "Complete",
  );
  await expect(setup).toContainText("Waiting for your simulated message");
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
  await page.setViewportSize({ width: 390, height: 770 });
  await expect(
    page.getByRole("button", { name: "Open first conversation" }),
  ).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 720 });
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
  const threadSetup = page.getByRole("complementary", {
    name: "First conversation setup",
  });
  await expect(threadSetup).toContainText("Reply failed");
  await openSetup(page);
  await expect(milestones.getByRole("listitem").nth(3)).toHaveAttribute(
    "aria-current",
    "step",
  );
  await expect(setup).toContainText("Reply failed");
  // Reply from a second tab: once setup is finished there is no way back to it,
  // so this tab stays open on the setup screen.
  const sender = await page.context().newPage();
  await sender.goto("/");
  await openSetup(sender);
  await sender.getByRole("button", { name: "Open first conversation" }).click();
  await sender
    .getByLabel("Reply message", { exact: true })
    .fill("Thanks for getting in touch!");
  await sender.getByRole("button", { name: "Send reply", exact: true }).click();
  await expect(
    sender.getByRole("complementary", { name: "First conversation setup" }),
  ).toContainText("Simulated conversation complete");
  // Closing the banner lasts across reloads.
  const banner = sender.getByRole("complementary", {
    name: "First conversation setup",
  });
  await sender.screenshot({
    path: "test-results/first-conversation-banner.png",
  });
  await banner.getByRole("button", { name: "Close banner" }).click();
  await expect(banner).toHaveCount(0);
  await sender.reload();
  await sender.getByText("Walkthrough Customer").first().click();
  await expect(
    sender.getByLabel("Reply message", { exact: true }),
  ).toBeVisible();
  await expect(banner).toHaveCount(0);
  await sender.getByRole("button", { name: "Workspace settings" }).click();
  await expect(
    sender.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
  await expect(
    sender.getByRole("button", { name: "Continue setup" }),
  ).toHaveCount(0);
  await sender.close();
  await page.bringToFront();
  await expect(
    page.getByText("Simulated conversation complete", { exact: true }),
  ).toBeVisible({ timeout: 15000 });
  await expect(milestones.getByRole("listitem").nth(3)).toContainText(
    "Complete",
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
    page.getByRole("button", { name: "Add users", exact: true }),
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
  await expect(milestones).toBeVisible();
  await expect(milestones.getByRole("listitem")).toHaveCount(4);
  await expect(milestones.getByRole("listitem").nth(0)).toHaveAttribute(
    "aria-current",
    "step",
  );
});
