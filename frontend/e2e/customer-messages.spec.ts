import { expect, test, type Page } from "@playwright/test";
import { createAccount } from "./account";

const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;

/** One second of a tone in a WAV file, which every test browser can play. */
function tone(seconds = 1) {
  const rate = 8000;
  const wav = Buffer.alloc(44 + rate * seconds, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + rate * seconds, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(rate * seconds, 40);
  return wav;
}

/** A chat with a customer, and a way to receive more from them. */
async function openChat(page: Page) {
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
    `customer-messages-${crypto.randomUUID()}@example.test`,
    "Qa7-local-messages-password",
  );
  const { id } = await api("/workspaces", "POST", { name: "Message shop" });
  const base = `/workspaces/${id}`;
  await api(base, "PATCH", {
    business: "Support",
    timezone: "UTC",
    team_done: true,
  });
  await api(`${base}/connection`, "PUT", { mode: "fake" });
  const receive = async (body: string, parts: object = {}) => {
    const message = crypto.randomUUID();
    await api(`${base}/fake/inbound`, "POST", {
      id: message,
      name: "Mira",
      phone: "919876541234",
      body,
      ...parts,
    });
    await expect(page.locator(".message-row")).toHaveCount(++count);
    return `fake.${id}.${message}`;
  };
  let count = 1;
  const first = crypto.randomUUID();
  await api(`${base}/fake/inbound`, "POST", {
    id: first,
    name: "Mira",
    phone: "919876541234",
    body: "Do you have the blue saree?",
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Mira/ }).first().click();
  await expect(page.locator(".message-row")).toHaveCount(1);
  return { receive, first: `fake.${id}.${first}` };
}

for (const [width, height] of [
  [1280, 720],
  [390, 844],
])
  test(`customer messages look as in WhatsApp at ${width}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height });
    await context
      .grantPermissions(["clipboard-read", "clipboard-write"], { origin })
      .catch(() => {});
    const { receive, first } = await openChat(page);
    const last = page.locator(".bubble").last();
    const shot = async (name: string) => {
      if (process.env.SHOTS)
        await page.screenshot({
          path: `${process.env.SHOTS}/${name}-${width}.png`,
        });
    };

    await receive("[location message]", {
      message: {
        type: "location",
        location: {
          latitude: 9.9312,
          longitude: 76.2673,
          name: "Relay Bakes",
          address: "MG Road, Kochi",
        },
      },
    });
    await expect(last).toContainText("Relay Bakes");
    await expect(last).toContainText("MG Road, Kochi");
    await expect(
      last.getByRole("link", { name: "Open in Google Maps" }),
    ).toHaveAttribute(
      "href",
      "https://www.google.com/maps/search/?api=1&query=9.9312%2C76.2673",
    );

    await receive("[contacts message]", {
      message: {
        type: "contacts",
        contacts: [
          {
            name: { formatted_name: "Anu Nair" },
            phones: [{ phone: "+91 98765 00002" }],
          },
        ],
      },
    });
    await expect(last).toContainText("Anu Nair");
    await last.getByRole("button", { name: "Copy number" }).click();
    await expect(last.getByRole("button", { name: "Copied" })).toBeVisible();
    await shot("place-contact");

    await receive("[document message]", {
      file: {
        kind: "document",
        mime_type: "application/pdf",
        filename: "Invoice-January.pdf",
        data: Buffer.from("%PDF-1.4\ninvoice").toString("base64"),
      },
    });
    const file = last.getByRole("link", { name: /Invoice-January\.pdf/ });
    await expect(file).toContainText("PDF · 1 KB");
    await expect(last).not.toContainText("[document message]");
    const download = page.waitForEvent("download");
    await file.click();
    expect((await download).suggestedFilename()).toBe("Invoice-January.pdf");

    await receive("[document message]", {
      file: {
        kind: "document",
        mime_type: "application/x-msdownload",
        filename: "setup.exe",
        data: "TVo=",
      },
    });
    await expect(last).toContainText("setup.exe");
    await expect(last).toContainText("Relay cannot open this type of file");
    await expect(last.getByRole("link")).toHaveCount(0);

    const sticker = await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 512;
      const paint = canvas.getContext("2d")!;
      paint.fillStyle = "#e0a030";
      paint.arc(256, 256, 240, 0, 7);
      paint.fill();
      return canvas.toDataURL("image/webp").split(",")[1];
    });
    await receive("[sticker message]", {
      file: { kind: "sticker", mime_type: "image/webp", data: sticker },
    });
    await expect(last.getByRole("img", { name: "Sticker" })).toBeVisible();
    await expect(last).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await shot("document-sticker");

    await receive("And this", {
      message: { context: { id: "wamid.before-relay" } },
    });
    await expect(last).toContainText("Original message not available");
    await expect(last.getByRole("button")).toHaveCount(0);

    // A reply shows the message it answers and leads back to it.
    await receive("This one please", { message: { context: { id: first } } });
    const quote = last.getByRole("button", { name: /the blue saree\?/ });
    await expect(quote).toContainText("Mira");
    await shot("reply");
    const original = page.locator(".bubble").first();
    await expect(original).not.toBeInViewport();
    await quote.click();
    await expect(original).toBeInViewport();
  });

test("voice messages and videos play in the chat", async ({ page }) => {
  const { receive } = await openChat(page);
  await receive("[voice message]", {
    file: {
      kind: "audio",
      mime_type: "audio/ogg",
      voice: true,
      // Browsers go by the content, and all of them can play this.
      data: tone(3).toString("base64"),
    },
  });
  const voice = page.locator(".bubble").last();
  await expect(voice).not.toContainText("[voice message]");
  await expect(voice).toContainText("0:03");
  const speed = voice.getByRole("button", { name: /speed/i });
  await expect(speed).toHaveText("1×");
  await speed.click();
  await expect(speed).toHaveText("1.5×");
  await speed.click();
  await expect(speed).toHaveText("2×");
  await speed.click();
  const position = voice.getByRole("slider", { name: "Position" });
  await position.fill("2");
  await expect(voice).toContainText("0:02 / 0:03");
  await position.fill("0");
  await voice.getByRole("button", { name: "Play voice message" }).click();
  await expect(
    voice.getByRole("button", { name: "Pause voice message" }),
  ).toBeVisible();
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/voice.png` });
  // It returns to the start, ready to play again.
  await expect(
    voice.getByRole("button", { name: "Play voice message" }),
  ).toBeVisible({ timeout: 8000 });
  await expect(voice).toContainText("0:00 / 0:03");

  await receive("Is this the right part?", {
    file: {
      kind: "video",
      mime_type: "video/3gpp",
      data: Buffer.from("not a video").toString("base64"),
    },
  });
  const video = page.locator(".bubble").last();
  await expect(video).toContainText("Is this the right part?");
  // A browser that cannot play the file still lets the team save it.
  await expect(video).toContainText("This browser cannot play it");
  await expect(video.getByRole("link")).toHaveAttribute("href", /\/media\//);
});
