import { setTimeout } from "node:timers/promises";
import { expect, test } from "@playwright/test";

test("edits a starter and previews choices, reference text and handoff", async ({
  page,
}) => {
  test.setTimeout(145_000);
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const headers = { Origin: origin, "X-CSRF": "1" };
  const credentials = {
    email: "automation-" + Date.now() + "@example.test",
    password: "local-automation-test-password",
  };
  for (const action of ["signup", "login"]) {
    const send = () =>
      page.request.post("/api/v1/auth/" + action, {
        headers,
        data: credentials,
      });
    let response = await send();
    if (response.status() === 429) {
      await setTimeout(Number(response.headers()["retry-after"]) * 1000);
      response = await send();
    }
    expect(response.ok()).toBeTruthy();
  }
  const workspace = await page.request.post("/api/v1/workspaces", {
    headers,
    data: { name: "Automation tests" },
  });
  expect(workspace.ok()).toBeTruthy();
  await page.goto("/");
  await page.getByRole("button", { name: "Automations", exact: true }).click();
  await page.getByLabel("Starter").selectOption("Support menu");
  await page.getByRole("button", { name: "Create automation" }).click();

  const stepList = page.locator(".automation-editor ol");
  const canvas = page.locator(".react-flow");
  await expect
    .poll(() =>
      canvas.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const nodes = Array.from(element.querySelectorAll(".react-flow__node"));
        return (
          nodes.length === 3 &&
          nodes.every((node) => {
            const box = node.getBoundingClientRect();
            return (
              box.width > 0 &&
              box.left >= bounds.left - 1 &&
              box.right <= bounds.right + 1 &&
              box.top >= bounds.top - 1 &&
              box.bottom <= bounds.bottom + 1
            );
          })
        );
      }),
    )
    .toBe(true);
  const collect = page.getByRole("button", {
    name: "Collect a reference number",
    exact: true,
  });
  const faqBlock = page.getByRole("button", { name: "FAQ menu", exact: true });
  await faqBlock.focus();
  await page.keyboard.press("Enter");
  await expect(
    stepList.getByRole("button", { name: /Show buttons or list/ }),
  ).toHaveCount(2);
  await page.getByRole("button", { name: "Undo", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    stepList.getByRole("button", { name: /Show buttons or list/ }),
  ).toHaveCount(1);
  await collect.dragTo(canvas);
  await expect(
    stepList.getByRole("button", { name: /Ask for text/ }),
  ).toHaveCount(1);
  await page
    .getByRole("textbox", { name: "Message", exact: true })
    .fill("Enter your order reference.");
  const addCondition = page
    .getByRole("button", { name: "Condition", exact: true })
    .first();
  await addCondition.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Add check" }).focus();
  await page.keyboard.press("Enter");
  await page.getByLabel("Check variable").selectOption("reference");
  await page.getByLabel("Check value").fill("123");
  const faq = (
    await page.getByLabel("Yes destination").locator("option").allTextContents()
  ).find((label) => label.includes("Monday through"))!;
  await page.getByLabel("Yes destination").selectOption({ label: faq });
  const teamDestination = (
    await page.getByLabel("No destination").locator("option").allTextContents()
  ).find((label) => label.includes("Hand off to team"))!;
  await page
    .getByLabel("No destination")
    .selectOption({ label: teamDestination });
  await stepList.getByRole("button", { name: /Ask for text/ }).focus();
  await page.keyboard.press("Enter");
  const questionDestination = (
    await page
      .getByLabel("Next destination")
      .locator("option")
      .allTextContents()
  ).find((label) => label.includes("Condition"))!;
  await page
    .getByLabel("Next destination")
    .selectOption({ label: questionDestination });
  await stepList.getByRole("button", { name: /Show buttons or list/ }).click();
  const askDestination = (
    await page
      .getByLabel("Opening hours destination")
      .locator("option")
      .allTextContents()
  ).find((label) => label.includes("Ask for text"))!;
  await page
    .getByLabel("Opening hours destination")
    .selectOption({ label: askDestination });

  await stepList
    .getByRole("button", { name: /Send message.*Monday through/ })
    .focus();
  await page.keyboard.press("Enter");
  const faqExit = page.getByRole("combobox", { name: "Next destination" });
  await faqExit.focus();
  await page.keyboard.press("Home");
  await expect(faqExit).toHaveValue("");
  await page.keyboard.press("ArrowDown");
  await expect(faqExit.locator("option:checked")).toContainText(
    "Show buttons or list",
  );
  await page.getByRole("button", { name: "Test flow", exact: true }).click();
  const preview = page
    .getByRole("heading", { name: "Phone preview" })
    .locator("..");
  await expect(preview.getByRole("heading")).toBeFocused();
  await expect(canvas).toBeVisible();
  await page.getByRole("button", { name: "Test saved draft" }).click();
  await preview
    .getByRole("button", { name: "Opening hours", exact: true })
    .click();
  await expect(preview.getByText("Enter your order reference.")).toBeVisible();
  await page.getByLabel("Typed reply").fill("123");
  await page.getByRole("button", { name: "Send test reply" }).click();
  await expect(
    preview.getByText("We're open Monday through Friday."),
  ).toBeVisible();
  await expect(
    preview.getByRole("button", { name: "Opening hours", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Typed reply").fill("other");
  await page.getByRole("button", { name: "Send test reply" }).click();
  await expect(preview.getByRole("status")).toContainText("handoff");
  await preview.getByRole("button", { name: "Close preview" }).click();
  await expect(
    page.getByRole("button", { name: "Test flow", exact: true }),
  ).toBeFocused();

  await stepList.getByRole("button", { name: /Ask for text/ }).click();
  await page.getByLabel("Next destination").selectOption("");
  await expect(page.getByText("Draft saved", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Connect the next exit" }),
  ).toBeVisible();
});
