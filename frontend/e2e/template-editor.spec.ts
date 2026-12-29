import { expect, test, type Page } from "@playwright/test";
import { createAccount } from "./account";

test.beforeEach(async ({ page, context, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin,
  });
  const api = async (path: string, method: string, data: unknown) => {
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
    `template-editor-${crypto.randomUUID()}@example.test`,
    "Qa7-template-editor-test-password",
  );
  const { id } = await api("/workspaces", "POST", { name: "Editor" });
  await api(`/workspaces/${id}`, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`/workspaces/${id}/connection`, "PUT", { mode: "fake" });
  await page.goto("/");
  await page.getByRole("link", { name: "Automations", exact: true }).click();
  await page.getByRole("tab", { name: "Templates" }).click();
});

const start = (page: Page) =>
  page
    .getByRole("dialog", { name: "Create template" })
    .filter({ hasText: "Choose a template to start from" });
const editor = (page: Page) =>
  page.getByRole("dialog", { name: "Create template" });
const body = (page: Page) =>
  editor(page).getByRole("textbox", { name: "Body", exact: true });
const sample = (page: Page, field: string, part = "body") =>
  editor(page).getByLabel(`Sample for {{${field}}} in the ${part}`);
const add = (page: Page, part = "body") =>
  editor(page).getByRole("button", { name: `Add variable to ${part}` });
const preview = (page: Page) => editor(page).getByLabel("Message preview");
const submit = (page: Page) =>
  editor(page).getByRole("button", { name: "Submit for simulated review" });

async function blank(page: Page) {
  await page.getByRole("button", { name: "Create template" }).click();
  await start(page).getByRole("button", { name: "Start from blank" }).click();
  await expect(body(page)).toHaveValue("");
}

/** Selects letters with the keyboard, counted from the end of the message. */
async function selectBack(page: Page, skip: number, letters: number) {
  await body(page).press("ControlOrMeta+End");
  for (let i = 0; i < skip; i++) await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < letters; i++)
    await page.keyboard.press("Shift+ArrowLeft");
}

test("variables are numbered, keep their samples and can be undone", async ({
  page,
}) => {
  await blank(page);
  await body(page).click();
  await page.keyboard.type("Hi ");
  await add(page).click();
  // The caret stays after the variable, so typing goes on there.
  await page.keyboard.type(", order ");
  await add(page).click();
  await page.keyboard.type(" costs ₹50 today.");
  await selectBack(page, 7, 3);
  await add(page).click();
  await expect(body(page)).toHaveValue(
    "Hi {{1}}, order {{2}} costs {{3}} today.",
  );
  // Chosen words become the sample.
  await expect(sample(page, "3")).toHaveValue("₹50");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(body(page)).toHaveValue(
    "Hi {{1}}, order {{2}} costs ₹50 today.",
  );
  await page.keyboard.press("ControlOrMeta+Shift+z");

  await sample(page, "1").fill("Priya");
  await sample(page, "2").fill("1042");
  await expect(preview(page).locator("mark")).toHaveText([
    "Priya",
    "1042",
    "₹50",
  ]);
  // Without {{1}} the others close up once the field is left.
  await body(page).fill("Hi there, order {{2}} costs {{3}} today.");
  await sample(page, "3").click();
  await expect(body(page)).toHaveValue(
    "Hi there, order {{1}} costs {{2}} today.",
  );
  await expect(sample(page, "1")).toHaveValue("1042");
  await expect(sample(page, "2")).toHaveValue("₹50");
  await expect(sample(page, "3")).toHaveCount(0);

  // The header has its own numbers, and only one.
  await add(page, "header").click();
  await expect(
    editor(page).getByRole("textbox", { name: "Header", exact: true }),
  ).toHaveValue("{{1}}");
  await expect(add(page, "header")).toBeDisabled();

  // Where names are in use, another name is added.
  await editor(page)
    .getByRole("textbox", { name: "Header", exact: true })
    .fill("");
  await body(page).fill("Hi {{customer_name}}, thanks");
  await add(page).click();
  await expect(body(page)).toHaveValue(
    "Hi {{customer_name}}, thanks{{variable}}",
  );
});

test("styles and emoji go where the caret is, and show in the preview", async ({
  page,
}) => {
  await blank(page);
  await body(page).fill("Big news today.");
  await editor(page).getByRole("button", { name: "Bold" }).click();
  await expect(
    editor(page).getByText("Select the words to style first."),
  ).toBeVisible();
  await selectBack(page, 1, 5);
  await editor(page).getByRole("button", { name: "Bold" }).click();
  await expect(body(page)).toHaveValue("Big news *today*.");
  await expect(preview(page).locator("strong")).toHaveText("today");
  await body(page).press("ControlOrMeta+Home");
  await editor(page).getByRole("button", { name: "Emoji" }).click();
  const picker = page.getByRole("dialog", { name: "Emoji" });
  await picker.getByPlaceholder("Search emoji").fill("party popper");
  await picker.getByRole("gridcell", { name: "party popper" }).click();
  await expect(picker).toHaveCount(0);
  await expect(body(page)).toHaveValue("🎉Big news *today*.");
  await expect(body(page)).toBeFocused();
});

test("Submit shows every problem under its field, and nothing before", async ({
  page,
}) => {
  await blank(page);
  await body(page).fill("{{1}} and {{name}} total {{2}}");
  const wrong = editor(page).locator('[aria-invalid="true"]');
  await expect(wrong).toHaveCount(0);
  await submit(page).click();
  const name = editor(page).getByRole("textbox", { name: "Template name" });
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription("Enter a template name.");
  await expect(sample(page, "2")).toHaveCSS(
    "border-color",
    await editor(page)
      .getByText("Add a sample for {{2}}.")
      .evaluate((el) => getComputedStyle(el).color),
  );
  await expect(body(page)).toHaveAccessibleDescription(
    /not both\..*can’t start.*can’t end/,
  );
  await expect(sample(page, "2")).toHaveAccessibleDescription(
    "Add a sample for {{2}}.",
  );
  await expect(
    editor(page).getByRole("button", { name: "7 things to fix" }),
  ).toBeVisible();

  // Each goes once it is right. A new one waits for the next Submit.
  await name.fill("Order Total");
  await expect(name).toHaveValue("order_total");
  await expect(name).toHaveAttribute("aria-invalid", "false");
  await body(page).fill("Hi {{1}}, thanks {{2");
  await expect(wrong).toHaveCount(1);
  await sample(page, "1").fill("Priya");
  await expect(wrong).toHaveCount(0);
  await submit(page).click();
  await expect(body(page)).toBeFocused();
  await expect(body(page)).toHaveAccessibleDescription(/not closed/);
  await editor(page).getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Template draft saved.")).toBeVisible();
});

test("a keyboard that composes words can type the name and the body", async ({
  page,
}) => {
  await blank(page);
  const keyboard = await page.context().newCDPSession(page);
  const compose = async (words: string[]) => {
    for (const text of words)
      await keyboard.send("Input.imeSetComposition", {
        text,
        selectionStart: text.length,
        selectionEnd: text.length,
      });
    await keyboard.send("Input.insertText", { text: words.at(-1)! });
  };
  const name = editor(page).getByRole("textbox", { name: "Template name" });
  await name.click();
  await compose(["O", "Or", "Order"]);
  await expect(name).toHaveValue("order");
  await body(page).click();
  await compose(["न", "नम", "नमस्", "नमस्ते"]);
  await page.keyboard.type(" जी");
  await expect(body(page)).toHaveValue("नमस्ते जी");
  await expect(preview(page)).toContainText("नमस्ते जी");
});

test("the list and the editor fit every screen", async ({ page }) => {
  const fits = () =>
    page.evaluate(
      () =>
        document.documentElement.scrollWidth <= window.innerWidth &&
        [...document.querySelectorAll('[role="dialog"], [role="dialog"] *')]
          .filter((el) => el.getBoundingClientRect().width > 1)
          .every(
            (el) => el.getBoundingClientRect().right <= window.innerWidth + 1,
          ),
    );
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 760 });
    await page.getByRole("button", { name: "Create template" }).click();
    expect(await fits(), `list at ${width}`).toBeTruthy();
    await page.screenshot({ path: `test-results/new-template-1-${width}.png` });
    await start(page).getByRole("button", { name: "Special offer" }).click();
    const use = start(page).getByRole("button", { name: "Use this template" });
    await expect(use.or(submit(page))).toBeInViewport({ ratio: 1 });
    if (await use.isVisible()) await use.click();
    await expect(submit(page)).toBeInViewport({ ratio: 1 });
    await expect(preview(page)).toBeInViewport();
    await page.screenshot({ path: `test-results/new-template-2-${width}.png` });
    await editor(page).getByLabel("Media sample").click();
    await page.getByRole("option", { name: "Location" }).click();
    await editor(page).getByRole("button", { name: "Add button" }).click();
    await submit(page).click();
    expect(await fits(), `editor at ${width}`).toBeTruthy();
    await page.screenshot({ path: `test-results/new-template-3-${width}.png` });
    // Escape leaves like the Back button.
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Discard" }).click();
    await expect(start(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(start(page)).toHaveCount(0);
  }
});
