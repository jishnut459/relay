import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { openChooser } from "./chat-controls";

test.skip(
  !process.env.E2E_RELAY_PREVIEW,
  "Requires the Next.js development server",
);

async function capture(page: Page, name: string) {
  const directory = process.env.RELAY_PREVIEW_SCREENSHOTS;
  if (!directory) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({
    path: path.join(directory, name + ".png"),
    animations: "disabled",
    style: "nextjs-portal { display: none !important; }",
  });
}

for (const width of [320, 390, 768, 1440]) {
  test(`mixed inbox thread at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/preview/inbox");
    const maya = page.getByRole("button", { name: /Maya Patel/ });
    if (width === 390) {
      await expect(maya).toBeVisible();
      await capture(page, "relay-revamp-mobile-queue");
      // Only the inbox works in the preview, but More opens as in the app.
      await page.getByRole("button", { name: "More", exact: true }).click();
      const sheet = page.getByRole("dialog", { name: "More" });
      await expect(
        sheet.getByRole("button", { name: /^Reports/ }),
      ).toBeDisabled();
      await capture(page, "relay-revamp-mobile-more");
      await page.goBack();
      await expect(sheet).toHaveCount(0);
    }
    if (width <= 720) {
      await maya.click();
      await expect(page.getByRole("banner")).toBeHidden();
      await expect(
        page.getByRole("navigation", { name: "Main navigation" }),
      ).toBeHidden();
    }
    if (width === 390) {
      const details = page.getByRole("button", {
        name: "Contact details",
        exact: true,
      });
      await details.focus();
      await expect(details).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("dialog", { name: "Contact details" }),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(details).toBeFocused();
    }

    const history = page.getByLabel("Message history");
    const note = history.locator(".bubble-note");
    await expect(history.locator(".bubble-inbound").first()).toContainText(
      "Maya Patel",
    );
    await expect(history.locator(".bubble-outbound").first()).toContainText(
      "Team reply",
    );
    await expect(note).toContainText("Only your team can see this");
    await expect(note).toHaveCSS("max-width", "none");
    // Compact thread: no two neighbouring rows sit more than 10px apart.
    const gaps = await history
      .locator(".message-row, .timeline-activity")
      .evaluateAll((rows) =>
        rows
          .slice(1)
          .map(
            (row, i) =>
              row.getBoundingClientRect().top -
              rows[i].getBoundingClientRect().bottom,
          ),
      );
    expect(gaps.length).toBeGreaterThan(0);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(10.5);
    await expect(note).toContainText("NORTHSTAR-ORDERS");
    await expect(history.getByText("failed", { exact: true })).toBeVisible();
    await expect(history.getByText("Downloading attachment…")).toBeVisible();
    await expect(note.locator("time")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Send reply" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await capture(page, "relay-revamp-" + width + "-reply");

    const grayscale = await page.addStyleTag({
      content: "html { filter: grayscale(1); }",
    });
    await capture(page, "relay-revamp-" + width + "-grayscale");
    await grayscale.evaluate((style) => style.parentNode?.removeChild(style));
    await page.emulateMedia({
      forcedColors: "active",
      reducedMotion: "reduce",
    });
    await expect(note.getByText("Private note", { exact: true })).toBeVisible();
    await capture(page, "relay-revamp-" + width + "-forced-colors");
    await page.emulateMedia({ forcedColors: "none" });

    const reply = page.getByRole("textbox", { name: "Reply message" });
    const composer = page.getByRole("group", { name: "Message type" });
    await capture(page, "relay-revamp-" + width + "-thread");
    await reply.fill("Reply draft");
    await (
      await openChooser(page)
    ).setFiles({
      name: "reply.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("preview attachment"),
    });
    await expect(page.getByText("Attachment ready")).toBeVisible();
    await composer.getByRole("button", { name: "Private note" }).click();
    const noteEditor = page.getByRole("textbox", { name: "Private note" });
    await expect(noteEditor).toHaveValue("");
    await expect(page.getByText("Attachment ready")).toHaveCount(0);
    await noteEditor.fill("Private draft");
    await note.scrollIntoViewIfNeeded();
    await capture(page, "relay-revamp-" + width + "-note");
    await composer.getByRole("button", { name: "Reply" }).click();
    await expect(reply).toHaveValue("Reply draft");
    await expect(page.getByText("Attachment ready")).toBeVisible();
    await composer.getByRole("button", { name: "Private note" }).click();
    await expect(noteEditor).toHaveValue("Private draft");
    await page.getByRole("button", { name: "Add note", exact: true }).click();
    await expect(
      history.locator(".bubble-note").filter({ hasText: "Private draft" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    // The open chat keeps its preview. Once left, the row shows the unsent reply.
    if (width <= 720) {
      await page.getByRole("button", { name: "Back to conversations" }).click();
      await expect(maya).toContainText("Draft: Reply draft");
    } else await expect(maya).toContainText("That would be great, thank you!");
  });
}
