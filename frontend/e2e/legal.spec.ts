import { expect, test } from "@playwright/test";

// Meta reviewers open these URLs signed out, so they must not depend on the API.
for (const [path, heading] of [
  ["/privacy", "Privacy policy"],
  ["/terms", "Terms of service"],
  ["/data-deletion", "Data deletion"],
]) {
  test(`${path} is public`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(
      page.getByRole("heading", { level: 1, name: heading }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "t.jishnu4599@gmail.com" }).first(),
    ).toBeVisible();
  });
}
