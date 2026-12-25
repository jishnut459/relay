import type { Page } from "@playwright/test";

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
