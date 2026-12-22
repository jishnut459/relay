import { test, expect } from "@playwright/test";

test("clickable controls show a pointer and a hover state", async ({
  page,
}) => {
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const headers = { Origin: origin, "X-CSRF": "1" };
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Sign in", exact: true }),
  ).toHaveCSS("cursor", "pointer");

  const data = {
    email: `pointer-${Date.now()}@example.test`,
    password: "Qa7-pointer-test-password",
  };
  await page.request.post("/api/v1/auth/signup", { headers, data });
  await page.request.post("/api/v1/auth/login", { headers, data });
  await page.request.post("/api/v1/workspaces", {
    headers,
    data: { name: "Pointer" },
  });
  await page.reload();

  for (const name of ["Team Inbox", "Automations", "Workspace settings"])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCSS(
      "cursor",
      "pointer",
    );

  const connection = page.getByRole("button", {
    name: "Manage WhatsApp connection",
  });
  const background = () =>
    connection.evaluate((node) => getComputedStyle(node).backgroundColor);
  const resting = await background();
  await connection.hover();
  await expect.poll(background).not.toBe(resting);
});
