import { createAccount } from "./account";
import { test, expect, type Page } from "@playwright/test";

/** A signed-in owner with a simulated connection and one inbound chat per name. */
async function setup(
  page: Page,
  names = ["Test Customer", "Another Customer"],
) {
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
    `responsive-${crypto.randomUUID()}@example.test`,
    "Qa7-local-responsive-test-password",
  );
  const workspace = await api("/workspaces", "POST", {
    name: "Responsive inbox",
  });
  const base = `/workspaces/${workspace.id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  for (const [index, name] of names.entries())
    await api(`${base}/fake/inbound`, "POST", {
      id: crypto.randomUUID(),
      name,
      phone: String(919876541234 + index),
      body: "Hello support",
    });
  await expect
    .poll(async () => (await api(`${base}/conversations`)).length)
    .toBe(names.length);
  return { api, base };
}

async function openChat(page: Page, name = "Test Customer") {
  await page.goto("/");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByLabel("Reply message", { exact: true })).toBeVisible();
}

test.describe("on a touch phone", () => {
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });

  test("Return adds a line on a touch keyboard", async ({ page }) => {
    const { api, base } = await setup(page);
    await api(`${base}/quick-replies`, "POST", {
      name: "welcome",
      body: "Welcome to our shop",
      media_id: "",
    });
    await openChat(page);
    let posts = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/messages"))
        posts++;
    });
    const reply = page.getByLabel("Reply message", { exact: true });
    await reply.fill("First");
    await reply.press("Enter");
    await reply.pressSequentially("second");
    await expect(reply).toHaveValue("First\nsecond");
    expect(posts).toBe(0);
    await expect(reply).toHaveAttribute("enterkeyhint", "enter");
    await page.getByRole("button", { name: "Send reply", exact: true }).tap();
    await expect(reply).toHaveValue("");
    expect(posts).toBe(1);

    // Return still picks a highlighted quick reply.
    await reply.pressSequentially("/welc");
    await expect(page.getByRole("option", { name: /welcome/ })).toBeVisible();
    await reply.press("Enter");
    await expect(reply).toHaveValue("Welcome to our shop");

    // With nothing to pick, Return is a new line like anywhere else.
    await reply.fill("");
    await reply.pressSequentially("/nothing");
    await expect(page.getByText("No quick replies match")).toBeVisible();
    await reply.press("Enter");
    await expect(reply).toHaveValue("/nothing\n");
    expect(posts).toBe(1);
  });
});
