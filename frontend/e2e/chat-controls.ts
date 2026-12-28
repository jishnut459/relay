import type { Page } from "@playwright/test";

/** The list of templates: above the reply box, or a sheet on phones. */
export const templateMenu = (page: Page) =>
  page.getByRole("dialog", { name: "Choose a template" });

/** The template that is being filled in, in place of the reply box. */
export const templateReply = (page: Page) =>
  page.getByRole("form", { name: /^Template: / });

/** Quick picks once a customer can only get a template. */
export const suggestions = (page: Page) =>
  page.getByRole("list", { name: "Suggested templates" });

/** Chooses from the chat's More menu, which is a sheet on phones. */
export async function chooseMore(
  page: Page,
  name: "Assigned to" | "Contact details" | "Conversation history",
) {
  await page
    .getByRole("button", { name: "More conversation actions", exact: true })
    .click();
  await page
    .getByRole("menuitem", { name, exact: true })
    .or(
      page
        .getByRole("dialog", { name: "Chat actions", exact: true })
        .getByRole("button", { name: new RegExp(`^${name}`) }),
    )
    .click();
}

type Tool = "Attach file" | "Message templates" | "Quick replies" | "Add emoji";

/** Opens one of the composer's tools, which phones keep behind "+". */
export async function openTool(page: Page, name: Tool) {
  await page.getByRole("group", { name: "Message type" }).waitFor();
  const add = page.getByRole("button", { name: "Add to message", exact: true });
  if (await add.isVisible()) await add.click();
  await page.getByRole("button", { name, exact: true }).click();
}

/** Opens the file chooser with a click, which also decides where the file goes. */
export async function openChooser(page: Page) {
  const chooser = page.waitForEvent("filechooser");
  const label = page.locator('label[for="composer-file"]');
  await page.getByRole("group", { name: "Message type" }).waitFor();
  if (await label.isVisible()) await label.click();
  else await openTool(page, "Attach file");
  return chooser;
}

/** Phones have no room for the assignment button, so More offers it there. */
export async function openAssignment(page: Page) {
  await page
    .getByRole("button", { name: "More conversation actions", exact: true })
    .waitFor();
  const manage = page.getByRole("button", {
    name: "Manage assignment",
    exact: true,
  });
  if (await manage.isVisible()) await manage.click();
  else await chooseMore(page, "Assigned to");
}

export async function assignAgent(page: Page, label: string) {
  await openAssignment(page);
  await page
    .getByRole("combobox", { name: "Assign agent", exact: true })
    .click();
  await page.getByRole("option", { name: label, exact: true }).click();
  await page.keyboard.press("Escape");
}

export async function conversationStatus(
  page: Page,
  status: "Open" | "Closed",
) {
  await page
    .getByRole("button", {
      name: status === "Closed" ? "Resolve" : "Reopen",
      exact: true,
    })
    .click();
}

/** The inbox opens on the signed-in person's chats. */
export async function showChats(
  page: Page,
  view: "Mine" | "Unassigned" | "Everyone",
) {
  await page.getByRole("combobox", { name: "Filter assignment" }).click();
  await page.getByRole("option", { name: view, exact: true }).click();
}
