import { test, expect, type Page } from "@playwright/test";
import { createAccount } from "./account";

type Answer = { status?: number; body: object };

/** Opens a chat, with a model that gives the next answer from the list. */
async function setup(page: Page, answers: Answer[], enabled = true) {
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
    `proofread-${crypto.randomUUID()}@example.test`,
    "Qa7-local-proofread-test-password",
  );
  const { id } = await api("/workspaces", "POST", { name: "Proofread" });
  const base = `/workspaces/${id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  await api(`${base}/fake/inbound`, "POST", {
    id: crypto.randomUUID(),
    name: "Test Customer",
    phone: "919876541234",
    body: "Hello support",
  });
  await expect
    .poll(async () => (await api(`${base}/conversations`)).length)
    .toBe(1);
  const asked: string[] = [];
  await page.route("**/api/v1/workspaces/*/proofread", async (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { enabled } });
    asked.push(route.request().postDataJSON().text);
    const { status = 200, body } = answers.shift()!;
    await route.fulfill({ status, json: body });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Test Customer/ }).click();
  const box = page.getByRole("textbox", { name: "Reply message" });
  await expect(box).toBeVisible();
  return {
    asked,
    box,
    icon: page.getByRole("button", { name: /^Proofread/ }),
    panel: page.getByRole("region", { name: "Proofread" }),
    sent: async () => {
      const [chat] = await api(`${base}/conversations`);
      return (await api(`${base}/conversations/${chat.id}/messages`)).length;
    },
  };
}

test("a correction is used only when the agent asks", async ({ page }) => {
  const wrong = "Your package are ready, we can sent it.";
  const right = "Your package is ready, we can send it.";
  const { asked, box, icon, panel, sent } = await setup(page, [
    { body: { text: right, skipped: false } },
    { body: { text: right, skipped: false } },
    { body: { text: right, skipped: false } },
  ]);
  await expect(icon).toBeDisabled();
  await box.fill(wrong);
  await icon.click();
  await expect(panel).toContainText(right);
  await expect(box).toHaveValue(wrong);
  expect(asked).toEqual([wrong]);

  // One change is kept as it was.
  await panel.getByRole("button", { name: "sent becomes send" }).click();
  await panel.getByRole("button", { name: 'Keep "sent"' }).click();
  await panel.getByRole("button", { name: "Fix it" }).click();
  await expect(box).toHaveValue("Your package is ready, we can sent it.");
  await expect(panel).toHaveCount(0);
  await expect(box).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(box).toHaveValue(wrong);

  // Typing makes a correction out of date.
  await icon.click();
  await expect(panel).toBeVisible();
  await box.press("End");
  await box.pressSequentially("!");
  await expect(panel).toHaveCount(0);

  // A private note is corrected in the same way, and nothing was sent.
  await page.getByRole("button", { name: "Private note" }).click();
  const note = page.getByRole("textbox", { name: "Private note" });
  await note.fill(wrong);
  await icon.click();
  await panel.getByRole("button", { name: "Fix it" }).click();
  await expect(note).toHaveValue(right);
  expect(await sent()).toBe(1);
});

test("a reply can be sent when there is no correction", async ({ page }) => {
  const { box, icon, panel, sent } = await setup(page, [
    { body: { text: "All good.", skipped: false } },
    { body: { text: "order nale ethum", skipped: true } },
    {
      status: 503,
      body: { detail: "Proofread is busy. Try again in a moment" },
    },
  ]);
  await box.fill("All good.");
  await icon.click();
  await expect(panel).toContainText("Nothing to suggest");
  await box.fill("order nale ethum");
  await icon.click();
  await expect(panel).toContainText("No safe correction found");
  await box.fill("Thank you");
  await icon.click();
  await expect(panel).toContainText("Proofread is busy");
  await page.getByRole("button", { name: "Send reply" }).click();
  await expect(box).toHaveValue("");
  await expect(panel).toHaveCount(0);
  await expect.poll(sent).toBe(2);
});

test("the icon lights up for a mistake and not for a name", async ({
  page,
}) => {
  const { asked, box, icon } = await setup(page, []);
  const hint = page.getByRole("button", { name: "Proofread, mistakes found" });
  // The first download fails, and typing again tries once more.
  let downloads = 0;
  await page.route("**/*.wasm", (route) =>
    ++downloads === 1 ? route.abort() : route.continue(),
  );
  await box.fill("I has checked");
  await expect.poll(() => downloads).toBe(1);
  await box.fill("I has checked with the team.");
  // The first check loads the spelling tool.
  await expect(hint).toBeVisible({ timeout: 30_000 });
  await box.fill("Hi Asha, thank you.");
  await expect(hint).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(hint).toHaveCount(0);
  await expect(icon).toBeEnabled();
  expect(downloads).toBe(2);
  // The hint never sends the text anywhere.
  expect(asked).toEqual([]);
});

test("proofread works on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { box, icon, panel } = await setup(page, [
    { body: { text: "Please send your address.", skipped: false } },
  ]);
  await box.fill("pls send ur addres");
  await icon.click();
  await panel.getByRole("button", { name: "Fix it" }).click();
  await expect(box).toHaveValue("Please send your address.");
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 700 });
    await expect(icon).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBeTruthy();
  }
});

test("the icon stays away until a model is set up", async ({ page }) => {
  const { box, icon } = await setup(page, [], false);
  await box.fill("I has checked with the team.");
  await expect(icon).toHaveCount(0);
});
