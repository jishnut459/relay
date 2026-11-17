import { test, expect } from "@playwright/test";

test("business navigation stays on the left on desktop and mobile", async ({
  page,
}) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const credentials = {
    email: `navigation-${Date.now()}@example.test`,
    password: "local-navigation-password",
  };
  for (const path of ["/auth/signup", "/auth/login"]) {
    const response = await page.request.post(`/api/v1${path}`, {
      headers: { Origin: origin, "X-CSRF": "1" },
      data: credentials,
    });
    expect(response.ok()).toBeTruthy();
  }
  const workspace = await page.request.post("/api/v1/workspaces", {
    headers: { Origin: origin, "X-CSRF": "1" },
    data: { name: "Navigation checks" },
  });
  expect(workspace.ok()).toBeTruthy();
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(nav.getByRole("button")).toHaveCount(4);
    for (const label of [
      "Team Inbox",
      "Campaigns",
      "Contacts",
      "Automations",
    ]) {
      const button = nav.getByRole("button", { name: label, exact: true });
      await expect(button).toBeVisible();
      await button.click();
      await expect(button).toHaveAttribute("aria-current", "page");
      await expect(
        page.getByRole("heading", { name: label, exact: true }),
      ).toBeVisible();
      if (label === "Automations") {
        await expect(page.getByText("Your conversation flow")).toBeVisible();
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${label} should fit at ${width}px`,
      ).toBeTruthy();
      const navigationBox = await nav.boundingBox();
      const contentBox = await page.locator("main").boundingBox();
      expect(navigationBox!.x + navigationBox!.width).toBeLessThanOrEqual(
        contentBox!.x,
      );
      if (width === 1440 || width === 390) {
        await page.screenshot({
          path: `test-results/${label.toLowerCase().replaceAll(" ", "-")}-${width}.png`,
          fullPage: true,
        });
      }
      if (label === "Campaigns" || label === "Contacts") {
        await expect(
          page.getByText("Coming soon", { exact: true }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Go to Team Inbox" }).click();
        await expect(
          page.getByRole("heading", { name: "Team Inbox", exact: true }),
        ).toBeVisible();
      }
    }
    await page
      .getByRole("button", { name: "Workspace settings", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Your workspace", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Sign out", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: `test-results/navigation-${width}.png`,
      fullPage: true,
    });
  }
});
