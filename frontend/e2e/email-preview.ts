import { expect, type Browser } from "@playwright/test";

export async function verifyEmailPreview(
  browser: Browser,
  html: string,
  action: string,
  actionURL: string,
) {
  const preview = await browser.newPage();
  try {
    for (const width of [960, 320]) {
      await preview.setViewportSize({ width, height: 720 });
      await preview.setContent(html);
      await expect(preview.getByText("Relay", { exact: true })).toBeVisible();
      const button = preview.getByRole("link", { name: action, exact: true });
      await expect(button).toBeVisible();
      await expect(button).toHaveAttribute("href", actionURL);
      const fallback = preview.getByRole("link", {
        name: actionURL,
        exact: true,
      });
      await expect(fallback).toBeVisible();
      await expect(fallback).toHaveAttribute("href", actionURL);
      const bodyWidth = await preview
        .locator("body")
        .evaluate((body) => body.scrollWidth);
      expect(bodyWidth).toBeLessThanOrEqual(width);
    }
  } finally {
    await preview.close();
  }
}
