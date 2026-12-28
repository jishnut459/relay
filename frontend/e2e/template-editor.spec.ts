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
  await page.getByRole("button", { name: "Automations", exact: true }).click();
  await page.getByRole("tab", { name: "Templates" }).click();
});

const start = (page: Page) =>
  page.getByRole("dialog", { name: "New template" });
const editor = (page: Page) =>
  page.getByRole("dialog", { name: "Your template" });
const message = (page: Page) =>
  editor(page).getByRole("textbox", { name: "Message", exact: true });
const change = (page: Page) =>
  editor(page).getByRole("button", { name: "Make selected words change" });

async function blank(page: Page) {
  await page.getByRole("button", { name: "New template" }).click();
  await start(page).getByRole("button", { name: "Start from blank" }).click();
  await message(page).click();
}

/** Selects words with the keyboard, counted from the end of the message. */
async function selectBack(page: Page, skip: number, letters: number) {
  await message(page).press("ControlOrMeta+End");
  for (let i = 0; i < skip; i++) await page.keyboard.press("ArrowLeft");
  for (let i = 0; i < letters; i++)
    await page.keyboard.press("Shift+ArrowLeft");
}

test("a message is typed, its words made to change, and undone", async ({
  page,
}) => {
  await blank(page);
  await page.keyboard.type("Hi Mira, order #77 is here.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("See you");
  const text = () => message(page).evaluate((el) => el.textContent);
  expect(await text()).toBe("Hi Mira, order #77 is here.\nSee you");
  await expect(change(page)).toBeEnabled();
  await change(page).click();
  await expect(
    editor(page).getByText("Select words in the message first."),
  ).toBeVisible();

  // "#77", with the keyboard only.
  await selectBack(page, 17, 3);
  await change(page).focus();
  await page.keyboard.press("Enter");
  const chips = message(page).locator("[data-field]");
  await expect(chips).toHaveText(["#77"]);
  await expect(editor(page).getByLabel("What Order number is")).toContainText(
    "Order number",
  );
  // The caret stays after the new part, so typing goes on there.
  await page.keyboard.type("!");
  expect(await text()).toBe("Hi Mira, order #77! is here.\nSee you");

  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(chips).toHaveCount(0);
  expect(await text()).toBe("Hi Mira, order #77 is here.\nSee you");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(chips).toHaveText(["#77"]);

  // Backspace removes a changing part whole.
  await selectBack(page, 17, 0);
  await page.keyboard.press("Backspace");
  await expect(chips).toHaveCount(0);
  expect(await text()).toBe("Hi Mira, order  is here.\nSee you");
  await page.keyboard.press("ControlOrMeta+z");

  // The example is edited beside the message, and can become plain again.
  await chips.click();
  const example = editor(page).getByLabel("Example of Order number");
  await expect(example).toBeFocused();
  await example.fill("#1042");
  await expect(chips).toHaveText(["#1042"]);
  await editor(page).getByLabel("What Order number is").click();
  await page.getByRole("option", { name: "Something else" }).click();
  await editor(page).getByLabel("What your team calls Detail").fill("Parcel");
  await page.keyboard.press("Tab");
  await expect(editor(page).getByLabel("Example of Parcel")).toHaveValue(
    "#1042",
  );
  await editor(page)
    .getByRole("button", { name: "Stop changing Parcel" })
    .click();
  await expect(chips).toHaveCount(0);
  expect(await text()).toBe("Hi Mira, order #1042 is here.\nSee you");
});

test("pasted text is plain and formatting wraps the words", async ({
  page,
}) => {
  await blank(page);
  await page.evaluate(() =>
    navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob(["<b>Big</b><img src=x><p>news</p>"], {
          type: "text/html",
        }),
        "text/plain": new Blob(["Big\r\nnews today"], { type: "text/plain" }),
      }),
    ]),
  );
  await page.keyboard.press("ControlOrMeta+v");
  await expect(message(page)).toHaveText("Big\nnews today", {
    useInnerText: true,
  });
  await expect(message(page).locator("b, img, p")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+ArrowLeft");
  await editor(page).getByRole("button", { name: "Bold" }).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(".");
  expect(await message(page).evaluate((el) => el.textContent)).toBe(
    "Big\nnews *today*.",
  );
  await editor(page).getByRole("button", { name: "Preview" }).click();
  await expect(
    editor(page).getByLabel("Message preview").locator("strong"),
  ).toHaveText("today");
});

test("an input method can compose words next to a changing part", async ({
  page,
}) => {
  await blank(page);
  await page.keyboard.type("Dear Mira");
  await selectBack(page, 0, 4);
  await change(page).click();
  const blocked = editor(page).getByText(/start or end with a changing part/);
  await editor(page).getByLabel("Template name").fill("नमस्ते");
  await expect(
    editor(page).getByText(/short name in English letters/),
  ).toBeVisible();
  await editor(page).getByLabel("Template name").fill("Namaste");
  await expect(blocked).toBeVisible();

  // The way Hindi keyboards send text: a word that changes while it is typed.
  await message(page).press("ControlOrMeta+End");
  const keyboard = await page.context().newCDPSession(page);
  for (const text of ["न", "नम", "नमस्", "नमस्ते"])
    await keyboard.send("Input.imeSetComposition", {
      text,
      selectionStart: text.length,
      selectionEnd: text.length,
    });
  await keyboard.send("Input.insertText", { text: "नमस्ते" });
  await expect(message(page)).toHaveText("Dear Miraनमस्ते");
  await page.keyboard.type(" जी");
  await expect(message(page)).toHaveText("Dear Miraनमस्ते जी");
  await expect(message(page).locator("[data-field]")).toHaveText(["Mira"]);
  await expect(blocked).toHaveCount(0);
  await expect(editor(page).getByText("No problems found.")).toBeVisible();
});

test("the questions and the editor fit every screen", async ({ page }) => {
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
    await page.getByRole("button", { name: "New template" }).click();
    expect(await fits(), `moments at ${width}`).toBeTruthy();
    await page.screenshot({ path: `test-results/new-template-1-${width}.png` });
    await start(page).getByRole("button", { name: "Order shipped" }).click();
    await expect(
      start(page).getByRole("heading", { name: "What should it include?" }),
    ).toBeFocused();
    expect(await fits(), `ticks at ${width}`).toBeTruthy();
    await page.screenshot({ path: `test-results/new-template-2-${width}.png` });
    await start(page)
      .getByRole("button", { name: "Next: check the wording" })
      .click();
    await expect(message(page)).toBeInViewport();
    await expect(
      editor(page).getByRole("button", { name: "Send for simulated review" }),
    ).toBeInViewport({ ratio: 1 });
    expect(await fits(), `editor at ${width}`).toBeTruthy();
    await page.screenshot({ path: `test-results/new-template-3-${width}.png` });
    // Escape steps back like the Back button.
    await page.keyboard.press("Escape");
    await expect(start(page).getByLabel("Order number")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(start(page)).toHaveCount(0);
  }
});
