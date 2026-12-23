import { test, expect } from "@playwright/test";

test("business navigation stays on the left on desktop and mobile", async ({
  page,
}) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const credentials = {
    email: `navigation-${Date.now()}@example.test`,
    password: "Qa7-local-navigation-password",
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
  // Team Inbox shows its controls only once a number is connected.
  const connection = await page.request.put(
    `/api/v1/workspaces/${(await workspace.json()).id}/connection`,
    { headers: { Origin: origin, "X-CSRF": "1" }, data: { mode: "fake" } },
  );
  expect(connection.ok()).toBeTruthy();
  await page.goto("/");
  const nav = page.getByRole("navigation", {
    name: "Main navigation",
    includeHidden: true,
  });
  const sidebar = page.getByRole("complementary", { name: "Business sidebar" });
  const topbar = page.locator(".app-topbar");
  await expect(topbar.getByLabel("Switch workspace")).toHaveCount(0);
  await expect(
    topbar.getByRole("button", { name: "New workspace" }),
  ).toHaveCount(0);
  await expect(
    topbar.getByText("Navigation checks", { exact: true }),
  ).toHaveCount(0);
  const expand = page.getByRole("button", {
    name: "Expand navigation",
    exact: true,
  });
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    // Desktop has one labelled rail; only phones expand and collapse.
    const phone = width <= 720;
    if (phone) {
      await expect(expand).toHaveAttribute("aria-expanded", "false");
      await expect(nav.getByText("Team Inbox", { exact: true })).toBeHidden();
    } else {
      await expect(expand).toBeHidden();
      await expect(nav.getByText("Team Inbox", { exact: true })).toBeVisible();
    }
    const topbarBox = await topbar.boundingBox();
    expect(topbarBox!.x).toBe(0);
    expect(topbarBox!.width).toBe(width);
    if (width === 1440) {
      const inboxButton = nav.getByRole("button", {
        name: "Team Inbox",
        exact: true,
      });
      await inboxButton.hover();
      await expect(page.getByRole("tooltip")).toContainText("Team Inbox");
      await page.screenshot({
        path: "test-results/navigation-tooltip.png",
        fullPage: true,
        animations: "disabled",
      });
      await page.mouse.move(width - 1, 100, { steps: 10 });
      await page.keyboard.press("Escape");
      await expect(page.getByRole("tooltip")).toHaveCount(0);
    }
    await expect(sidebar.getByRole("button", { name: "Sign out" })).toHaveCount(
      0,
    );
    const avatar = topbar.getByRole("img", {
      name: `Signed in as ${credentials.email}`,
    });
    const account = topbar.getByRole("button", {
      name: "Account menu",
      exact: true,
    });
    await expect(avatar).toBeVisible();
    await expect(account).toBeVisible();
    const accountBox = await account.boundingBox();
    expect(accountBox!.x + accountBox!.width).toBeGreaterThan(width - 40);
    expect(accountBox!.y + accountBox!.height).toBeLessThanOrEqual(64);
    await account.click();
    await expect(
      page.getByRole("menuitem", { name: "Sign out" }),
    ).toBeVisible();
    await expect(
      page.getByRole("menuitem", { name: "Inbox help" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    if (phone) {
      await expand.click();
      await expect(
        page.getByRole("button", { name: "Collapse navigation", exact: true }),
      ).toHaveAttribute("aria-expanded", "true");
      await expect(nav.getByText("Team Inbox", { exact: true })).toBeVisible();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBeTruthy();
    await page.screenshot({
      path: `test-results/navigation-expanded-${width}.png`,
      fullPage: true,
    });
    if (phone) {
      await page
        .getByRole("button", { name: "Close navigation", exact: true })
        .click({ position: { x: width - 10, y: 100 } });
      await expect(expand).toBeVisible();
      await expand.click();
      await nav
        .getByRole("button", { name: "Team Inbox", exact: true })
        .click();
      await expect(expand).toHaveAttribute("aria-expanded", "false");
    }
    for (const label of [
      "Team Inbox",
      "Campaigns",
      "Contacts",
      "Automations",
    ]) {
      const button = nav.getByRole("button", { name: label, exact: true });
      if (!(await button.isVisible()))
        await page
          .getByRole("button", { name: "Expand navigation", exact: true })
          .click();
      await expect(button).toBeVisible();
      await button.click();
      await expect(
        nav.getByRole("button", {
          name: label,
          exact: true,
          includeHidden: true,
        }),
      ).toHaveAttribute("aria-current", "page");
      await expect(
        page.getByRole("heading", {
          name: label === "Automations" ? "WhatsApp templates" : label,
          exact: true,
          level: 1,
        }),
      ).toBeVisible();
      if (label === "Team Inbox") {
        const filter = page.getByRole("combobox", {
          name: "Filter assignment",
        });
        await filter.click();
        const listbox = page.getByRole("listbox");
        await expect(listbox).toBeVisible();
        const menuBox = await listbox.boundingBox();
        expect(menuBox!.x).toBeGreaterThanOrEqual(0);
        expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(width);
        await page.screenshot({
          path: `test-results/styled-dropdown-${width}.png`,
          fullPage: true,
          animations: "disabled",
        });
        // Full-page capture can scroll and dismiss popups. Start the
        // keyboard path from a closed trigger after saving the visual evidence.
        await page.keyboard.press("Escape");
        await filter.press("ArrowDown");
        await expect(
          page.getByRole("option", { name: "Mine", exact: true }),
        ).toBeFocused();
        await page.keyboard.press("ArrowDown");
        await expect(
          page.getByRole("option", { name: "Unassigned", exact: true }),
        ).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(filter).toHaveText("Unassigned");
        await filter.click();
        await page.getByRole("option", { name: "Mine", exact: true }).click();
        await expect(filter).toHaveText("Mine");
        await filter.click();
        await expect(
          page.getByRole("option", { name: "Mine", exact: true }),
        ).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("listbox")).toHaveCount(0);
        await expect(filter).toBeFocused();
      }
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${label} should fit at ${width}px`,
      ).toBeTruthy();
      const navigationBox = await nav.boundingBox();
      const contentBox = await page.locator("main").boundingBox();
      if (width <= 720 && label === "Team Inbox") expect(contentBox!.x).toBe(0);
      else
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
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await expect(page.getByLabel("Switch workspace")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "New workspace", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("navigation", { name: "Settings sections" })
      .getByRole("button", { name: "Team", exact: true })
      .click();
    await page
      .getByRole("button", { name: "User Management", exact: true })
      .click();
    await page.getByRole("button", { name: "Add users", exact: true }).click();
    const role = page.getByRole("combobox", { name: "Invitation role" });
    await role.click();
    await page
      .getByRole("option", { name: "Administrator", exact: true })
      .click();
    await expect(page.locator('input[name="role"]')).toHaveValue("admin");
    await role.click();
    await page.getByRole("option", { name: "Agent", exact: true }).click();
    await expect(page.locator('input[name="role"]')).toHaveValue("agent");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await account.click();
    await expect(
      page.getByRole("menuitem", { name: "Sign out", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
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
  // A failed sign-out must retain the account and show the retryable error.
  await page.route("**/api/v1/auth/logout", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ detail: "Sign out unavailable" }),
    }),
  );
  await topbar
    .getByRole("button", { name: "Account menu", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Sign out unavailable" }),
  ).toBeVisible();
  await expect(
    topbar.getByRole("button", { name: "Account menu", exact: true }),
  ).toBeEnabled();
  await expect(
    topbar.getByRole("img", { name: `Signed in as ${credentials.email}` }),
  ).toBeVisible();
  await page.unroute("**/api/v1/auth/logout");
  await topbar
    .getByRole("button", { name: "Account menu", exact: true })
    .click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await expect(page.getByLabel("Work email")).toBeVisible();
});

test("switching workspace keeps you on the same screen", async ({ page }) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const headers = { Origin: origin, "X-CSRF": "1" };
  const data = {
    email: `switch-${Date.now()}@example.test`,
    password: "Qa7-local-navigation-password",
  };
  for (const path of ["/auth/signup", "/auth/login"])
    await page.request.post(`/api/v1${path}`, { headers, data });
  for (const name of ["First shop", "Second shop"])
    await page.request.post("/api/v1/workspaces", { headers, data: { name } });
  await page.goto("/");
  await page
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  const picker = page.getByLabel("Switch workspace");
  const other = (await picker.innerText()).includes("First shop")
    ? "Second shop"
    : "First shop";
  await picker.click();
  await page.getByRole("option", { name: other, exact: true }).click();
  await expect(page.getByText(`${other} workspace`)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Settings", exact: true }),
  ).toBeVisible();
});
