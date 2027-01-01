import { expect, test, type Page } from "@playwright/test";
import { createAccount } from "./account";

const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;

/** A chat with one picture from the customer, 900 by 1800 pixels. */
async function openPicture(page: Page) {
  const headers = { Origin: origin, "X-CSRF": "1" };
  const api = async (path: string, method: string, data: unknown) => {
    const response = await page.request.fetch(`/api/v1${path}`, {
      method,
      data,
      headers,
    });
    expect(response.ok(), `${method} ${path}`).toBeTruthy();
    const text = await response.text();
    return text ? JSON.parse(text) : undefined;
  };
  await createAccount(
    page.request,
    `chat-image-${crypto.randomUUID()}@example.test`,
    "Qa7-local-chat-image-password",
  );
  const { id } = await api("/workspaces", "POST", { name: "Picture shop" });
  const base = `/workspaces/${id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  await page.goto("/");
  const picture = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1800;
    const paint = canvas.getContext("2d")!;
    paint.fillStyle = "#3b6e47";
    paint.fillRect(0, 0, 900, 1800);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const upload = await page.request.post(`/api/v1${base}/media`, {
    headers: { ...headers, "Content-Type": "image/png" },
    data: Buffer.from(picture, "base64"),
  });
  await api(`${base}/fake/inbound`, "POST", {
    id: crypto.randomUUID(),
    name: "Mira",
    phone: "919876541234",
    body: "[image message]",
    media_id: (await upload.json()).id,
  });
  await page.getByRole("button", { name: /Mira/ }).first().click();
}

for (const [width, height] of [
  [1280, 720],
  [390, 844],
])
  test(`a picture opens larger over the chat at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openPicture(page);
    let downloads = 0;
    page.on("download", () => downloads++);
    const open = page.getByRole("button", { name: "Open image" });
    await expect(open).toBeVisible();
    await expect(page.getByText("[image message]")).toHaveCount(0);
    const small = (await open.boundingBox())!;
    const viewer = page.getByRole("dialog", { name: "Image" });
    const large = viewer.getByRole("img");

    await open.click();
    await expect(large).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => (await large.boundingBox())!.height)
      .toBeGreaterThan(small.height * 1.5);
    // The whole picture, not a cut-out.
    const shown = (await large.boundingBox())!;
    expect(shown.height / shown.width).toBeCloseTo(2, 1);
    // As large as the screen allows, next to the buttons and margins.
    expect(
      Math.max(shown.width / (width - 32), shown.height / (height - 112)),
    ).toBeCloseTo(1, 1);
    if (process.env.SHOTS)
      await page.screenshot({
        path: `${process.env.SHOTS}/image-${width}.png`,
      });
    await viewer.getByRole("button", { name: "Close" }).click();
    await expect(viewer).toHaveCount(0);
    await expect(open).toBeFocused();

    await open.click();
    await expect(viewer).toBeVisible();
    await page.mouse.click(5, height / 2);
    await expect(viewer).toHaveCount(0);
    await expect(
      page.getByLabel("Reply message", { exact: true }),
    ).toBeVisible();
    expect(downloads).toBe(0);

    await open.click();
    const download = page.waitForEvent("download");
    await viewer.getByRole("link", { name: "Download image" }).click();
    await download;
  });
