import type { Page } from "@playwright/test";

export async function assignAgent(page: Page, label: string) {
  await page
    .getByRole("button", { name: "Manage assignment", exact: true })
    .click();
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
    .getByRole("combobox", { name: "Conversation status", exact: true })
    .click();
  await page.getByRole("option", { name: status, exact: true }).click();
}

/** The inbox opens on the signed-in person's chats. */
export async function showChats(
  page: Page,
  view: "Mine" | "Unassigned" | "Everyone",
) {
  await page.getByRole("combobox", { name: "Filter assignment" }).click();
  await page.getByRole("option", { name: view, exact: true }).click();
}
