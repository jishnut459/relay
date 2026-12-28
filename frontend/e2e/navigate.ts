import { expect, type Page } from "@playwright/test";

/**
 * Opens a page from the navigation. Phones keep some pages under More, so this
 * opens More first when the page has no link in sight.
 */
export async function openPage(page: Page, name: string): Promise<void> {
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  await expect(navigation).toBeVisible();
  // Until the workspace loads, Automations opens the page that agents see.
  await expect(page.getByText("Make room for great support")).toHaveCount(0);
  const link = page.getByRole("link", { name, exact: true });
  const more = navigation.getByRole("button", { name: "More", exact: true });
  await expect(link.or(more).first()).toBeVisible();
  if (await link.isVisible()) return link.click();
  await more.click();
  await link.click();
  // A sheet still sliding away would take the next click.
  await expect(page.getByRole("dialog", { name: "More" })).toHaveCount(0);
}
