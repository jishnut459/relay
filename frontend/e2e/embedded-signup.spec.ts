import { expect, test } from "@playwright/test";

for (const [order, coexistence] of [
  ["code first", false],
  ["assets first", false],
  ["assets first", true],
] as const) {
  test(`Meta signup ${coexistence ? "keeps the Business app without a PIN" : `resumes a dedicated number (${order})`}`, async ({
    page,
    context,
  }) => {
    const expiry = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const attempt = {
      id: "11111111-1111-1111-1111-111111111111",
      expires_at: expiry,
      state: "waiting",
      signup_type: coexistence ? "coexistence" : "dedicated",
      signup_version: "v5",
    };
    let started = false;
    let code = false;
    let assets = false;
    let failedRegistration = false;
    let registrationPending = true;
    let connected = false;

    await context.route("https://connect.facebook.net/en_US/sdk.js", (route) =>
      route.fulfill({
        contentType: "application/javascript",
        headers: { "Access-Control-Allow-Origin": "*" },
        body: `
        window.FB = { init() {}, login() { throw new Error('SDK loader is not ready'); } };
        setTimeout(() => {
        window.FB = { init() {}, login(callback, options) {
          if (options.config_id !== '202' || options.response_type !== 'code' || options.extras.version !== 'v5') throw new Error('wrong SDK options');
          if (window.mockMetaOutcome === 'blocked') return;
          const popup = window.open('/mock-meta', 'meta-signup', 'popup');
          // Cancel on Meta's first screen returns no code and sends no message.
          if (window.mockMetaOutcome === 'closed') {
            setTimeout(() => callback({}), 50);
            return;
          }
          if (window.mockMetaOutcome === 'cancelled') {
            setTimeout(() => window.dispatchEvent(new MessageEvent('message', {
              origin: 'https://www.facebook.com', source: popup,
              data: JSON.stringify({ type: 'WA_EMBEDDED_SIGNUP', event: 'CANCEL' })
            })), 50);
            return;
          }
          const send = (origin, source, waba = '301') => window.dispatchEvent(new MessageEvent('message', {
            origin, source, data: JSON.stringify({
              type: 'WA_EMBEDDED_SIGNUP', event: '${coexistence ? "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING" : "FINISH"}',
              data: { messaging_account_ids: [waba], is_on_biz_app: ${coexistence}, phone_number_id: '401' }
            })
          }));
          setTimeout(() => {
            send('https://www.facebook.com.evil.example', popup, '999');
            send('https://www.facebook.com', window, '999');
            const code = () => callback({ authResponse: { code: 'mock-code' } });
            const assets = () => send('https://www.facebook.com', popup);
            ${order === "code first" ? "code(); setTimeout(assets, 100);" : "assets(); setTimeout(code, 100);"}
          }, 50);
        }};
        window.fbAsyncInit();
        }, 100);
      `,
      }),
    );
    await context.route("**/mock-meta", (route) =>
      route.fulfill({ contentType: "text/html", body: "Mock Meta popup" }),
    );
    await page.route("**/api/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      const method = route.request().method();
      if (path.endsWith("/auth/session"))
        return route.fulfill({
          json: { id: "owner", email: "owner@example.test" },
        });
      if (path.endsWith("/workspaces"))
        return route.fulfill({
          json: [
            {
              id: "business",
              number: 100001,
              name: "Live setup",
              role: "owner",
              profile: { business: "Customer support", timezone: "UTC" },
            },
          ],
        });
      if (path.endsWith("/connection/setup"))
        return route.fulfill({
          json: { ready: true, signup_ready: true, checks: [] },
        });
      if (path.endsWith("/connection"))
        return route.fulfill({
          json: {
            local: false,
            status: connected ? "connected" : "disconnected",
          },
        });
      if (path.endsWith("/onboarding"))
        return route.fulfill({
          json: {
            local: false,
            business_saved: true,
            connection_path: "dedicated",
            account_connected: connected,
            first_message_received: false,
            first_reply_delivered: false,
            conversation_id: "",
            reply_state: "",
            business_number: connected ? "+1 202-555-0199" : "",
            contact_url: "",
          },
        });
      if (path.endsWith("/connection/signup")) {
        if (method === "POST") {
          expect(route.request().postDataJSON()).toEqual({ signup_type: "v5" });
          started = true;
          attempt.state = "waiting";
          return route.fulfill({ json: attempt, status: 201 });
        }
        return route.fulfill({
          json: {
            enabled: true,
            app_id: "101",
            config_id: "202",
            graph_version: "v24.0",
            attempt: started ? attempt : undefined,
          },
        });
      }
      if (path.endsWith("/return")) {
        const input = route.request().postDataJSON();
        if (input.cancel) {
          attempt.state = "cancelled";
        } else if (input.code) {
          expect(input).toEqual({ code: "mock-code" });
          code = true;
        } else {
          expect(input).toEqual({
            messaging_account_ids: ["301"],
            is_on_biz_app: coexistence,
            phone_id: "401",
          });
          assets = true;
        }
        if (code && assets) attempt.state = "pending";
        return route.fulfill({ json: attempt });
      }
      if (path.endsWith("/complete")) {
        if (coexistence) {
          expect(route.request().postDataJSON()).toEqual({ pin: "" });
          attempt.state = "connected";
          connected = true;
          return route.fulfill({ json: attempt });
        }
        if (attempt.state === "pending") {
          expect(route.request().postDataJSON()).toEqual({ pin: "" });
          attempt.state = "needs_pin";
          Object.assign(attempt, { display_phone: "+1 202-555-0199" });
          return route.fulfill({ json: attempt });
        }
        if (!failedRegistration) {
          expect(route.request().postDataJSON()).toEqual({ pin: "012345" });
          failedRegistration = true;
          attempt.state = "registering";
          return route.fulfill({
            status: 503,
            json: {
              detail:
                "Meta has not confirmed setup. Check the connection again.",
            },
          });
        }
        expect(route.request().postDataJSON()).toEqual({ pin: "" });
        if (registrationPending) {
          registrationPending = false;
          attempt.state = "retry_registration";
          return route.fulfill({
            status: 409,
            json: { detail: "Meta still reports the phone as unregistered." },
          });
        }
        attempt.state = "connected";
        connected = true;
        return route.fulfill({ json: attempt });
      }
      if (path.endsWith("/events"))
        return route.fulfill({
          contentType: "text/event-stream",
          body: ": ping\n\n",
        });
      return route.fulfill({ json: [] });
    });

    async function openSetup() {
      const launch = page.getByRole("link", {
        name: "Workspace settings",
        exact: true,
      });
      if (
        !(await page.getByRole("region", { name: "Inbox setup" }).isVisible())
      ) {
        await launch.click();
        await page
          .getByRole("button", { name: "Continue setup", exact: true })
          .click();
      }
    }

    await page.goto("/");
    await openSetup();
    // Secondary, but recognisable as a control without hovering.
    await expect(
      page.getByRole("button", { name: "Advanced connection settings" }),
    ).toHaveAttribute("data-variant", "outline");
    if (order === "code first") {
      await page.evaluate(() =>
        Object.assign(window, { mockMetaOutcome: "blocked" }),
      );
      await page
        .getByRole("button", { name: "Connect WhatsApp", exact: true })
        .click();
      await expect(
        page.getByText("The Meta popup could not open.", { exact: false }),
      ).toBeVisible();
      await page.evaluate(() =>
        Object.assign(window, { mockMetaOutcome: "closed" }),
      );
      const [closed] = await Promise.all([
        page.waitForEvent("popup"),
        page
          .getByRole("button", { name: "Restart Meta signup", exact: true })
          .click(),
      ]);
      await expect(
        page.getByText("Meta signup was cancelled.", { exact: false }),
      ).toBeVisible();
      await closed.close();
      await page.evaluate(() =>
        Object.assign(window, { mockMetaOutcome: "cancelled" }),
      );
      const [cancelled] = await Promise.all([
        page.waitForEvent("popup"),
        page
          .getByRole("button", { name: "Restart Meta signup", exact: true })
          .click(),
      ]);
      await expect(
        page.getByText("Meta signup was cancelled.", { exact: false }),
      ).toBeVisible();
      await cancelled.close();
      attempt.state = "expired";
      await page.reload();
      await openSetup();
      await expect(
        page.getByText("This signup expired.", { exact: false }),
      ).toBeVisible();
    }
    const [popup] = await Promise.all([
      page.waitForEvent("popup"),
      page
        .getByRole("button", {
          name:
            order === "code first" ? "Restart Meta signup" : "Connect WhatsApp",
          exact: true,
        })
        .click(),
    ]);
    if (coexistence) {
      await expect(
        page.getByRole("heading", { name: "Receive a test message" }),
      ).toBeVisible();
      await expect(
        page.getByLabel("Six-digit WhatsApp verification PIN"),
      ).toHaveCount(0);
      await popup.close();
      return;
    }
    await expect(
      page.getByLabel("Six-digit WhatsApp verification PIN"),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Connect WhatsApp", exact: true }),
    ).toBeVisible();
    await popup.close();

    await page.reload();
    await openSetup();
    await expect(page.getByText("Meta setup complete")).toBeVisible();
    await expect(page.getByText("for +1 202-555-0199")).toBeVisible();
    await expect(
      page.getByText("Meta will guide you through setup.", { exact: false }),
    ).toHaveCount(0);
    await expect(page.getByText("Already using another provider?")).toHaveCount(
      0,
    );
    const pin = page.getByLabel("Six-digit WhatsApp verification PIN");
    await pin.fill("01a2");
    await expect(pin).toHaveValue("012");
    await page.getByRole("button", { name: "Register and connect" }).click();
    await expect(page.getByText("Enter all six digits.")).toBeVisible();
    await expect(pin).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show PIN" }).click();
    await expect(pin).toHaveAttribute("type", "text");
    await pin.fill("012345");
    await page.getByRole("button", { name: "Register and connect" }).click();
    await expect(
      page.getByRole("region", { name: "Inbox setup" }).getByRole("alert"),
    ).toContainText("Meta has not confirmed setup");
    await page.reload();
    await openSetup();
    await page
      .getByRole("button", { name: "Check registration", exact: true })
      .click();
    await expect(
      page.getByLabel("Six-digit WhatsApp verification PIN"),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Check registration", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Receive a test message" }),
    ).toBeVisible();
    await expect(
      page.getByText("Waiting for your test message", { exact: false }),
    ).toBeVisible();
  });
}
