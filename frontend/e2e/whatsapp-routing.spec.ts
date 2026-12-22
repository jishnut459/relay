import { setTimeout } from "node:timers/promises";
import { expect, test, type APIRequestContext } from "@playwright/test";

test("team routing assigns simulated inbound chats and hands off on timeout", async ({
  browser,
  page,
  request,
}) => {
  // The suite shares the simulator's per-IP authentication limit.
  test.setTimeout(145_000);
  const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;
  const mailpit = process.env.MAILPIT_URL || "http://localhost:8025";
  const headers = { Origin: origin, "X-CSRF": "1" };
  const stamp = Date.now();
  const password = "Qa7-local-routing-test-password";
  async function api(
    client: APIRequestContext,
    path: string,
    method = "GET",
    data?: unknown,
  ) {
    const send = () =>
      client.fetch(`/api/v1${path}`, { method, headers, data });
    let response = await send();
    if (
      response.status() === 429 &&
      (path === "/auth/signup" || path === "/auth/login")
    ) {
      const retryAfter = Number(response.headers()["retry-after"]);
      expect(retryAfter).toBeGreaterThan(0);
      expect(retryAfter).toBeLessThanOrEqual(60);
      await setTimeout(retryAfter * 1000);
      response = await send();
    }
    expect(
      response.ok(),
      `${method} ${path} returned ${response.status()}`,
    ).toBeTruthy();
    const body = await response.text();
    return body ? JSON.parse(body) : undefined;
  }
  async function register(client: APIRequestContext, email: string) {
    await api(client, "/auth/signup", "POST", { email, password });
    await api(client, "/auth/login", "POST", { email, password });
    return (await api(client, "/auth/session")).id as string;
  }

  const owner = page.request;
  await register(owner, `routing-owner-${stamp}@example.test`);
  const workspace = await api(owner, "/workspaces", "POST", {
    name: "Routing simulator",
  });
  const base = `/workspaces/${workspace.id}`;
  await api(owner, `${base}/connection`, "PUT", { mode: "fake" });
  const [team] = await api(owner, `${base}/teams`);

  async function invite(label: string) {
    const email = `routing-${label.toLowerCase()}-${stamp}@example.test`;
    await api(owner, `${base}/invitations`, "POST", {
      email,
      name: label,
      role: "agent",
      team_ids: [team.id],
    });
    let mailID: string | undefined;
    await expect
      .poll(async () => {
        const { messages } = await (
          await request.get(`${mailpit}/api/v1/messages`)
        ).json();
        mailID = messages?.find((message: { To: { Address: string }[] }) =>
          message.To.some((recipient) => recipient.Address === email),
        )?.ID;
        return mailID;
      })
      .toBeTruthy();
    const mail = await (
      await request.get(`${mailpit}/api/v1/message/${mailID}`)
    ).json();
    const token = /invite=([A-Za-z0-9_-]+)/.exec(mail.Text)?.[1];
    expect(token).toBeTruthy();
    const context = await browser.newContext({ baseURL: origin });
    const id = await register(context.request, email);
    await api(context.request, "/invitations/accept", "POST", { token });
    return { id, email, context, label };
  }
  const agents = [await invite("Maya"), await invite("Sam")].sort((a, b) =>
    a.id.localeCompare(b.id),
  );
  const routeSettings = `${base}/teams/${team.id}/routing`;
  async function openRouting() {
    await page
      .getByRole("button", { name: "Routing for Default team" })
      .click();
    await expect(
      page.getByRole("combobox", { name: "Routing mode" }),
    ).toBeVisible();
  }
  await page.goto("/");
  await page
    .getByRole("button", { name: "Workspace settings", exact: true })
    .click();
  await page
    .getByRole("button", { name: "User Management", exact: true })
    .click();
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Teams", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const opener = page.getByRole("button", { name: "Routing for Default team" });
  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  await openRouting();
  const mode = page.getByRole("combobox", { name: "Routing mode" });
  await expect(mode).toHaveText("Disabled");
  await mode.click();
  await page.getByRole("option", { name: "Round robin" }).click();
  await expect(page.getByLabel("Skip away teammates")).toBeChecked();
  await page
    .getByLabel("No-agent reply (optional)")
    .fill("We will reply when a teammate is available.");
  await page.screenshot({ path: "test-results/inbound-routing-settings.png" });
  await page.getByRole("button", { name: "Save routing" }).click();
  await expect(page.getByRole("status")).toHaveText("Routing saved");
  await expect(opener).toBeFocused();
  expect((await api(owner, routeSettings)).mode).toBe("round_robin");

  async function inbound(phone: string, id = crypto.randomUUID()) {
    await api(owner, `${base}/fake/inbound`, "POST", {
      phone,
      id,
      name: `Routing customer ${phone}`,
      body: "Hello from the simulator",
    });
  }
  async function chat(phone: string) {
    return (await api(owner, `${base}/conversations`)).find(
      (row: { phone: string }) => row.phone === phone,
    );
  }
  for (const [index, phone] of ["91911401", "91911402", "91911403"].entries()) {
    await inbound(phone);
    await expect
      .poll(async () => (await chat(phone))?.assigned_to)
      .toBe(agents[index % 2].id);
    expect((await chat(phone)).team_id).toBe(team.id);
  }

  for (const { context } of agents) {
    await api(context.request, `${base}/availability`, "PATCH", {
      available: false,
    });
  }
  const awayPhone = "91911404";
  const delivery = crypto.randomUUID();
  await inbound(awayPhone, delivery);
  await inbound(awayPhone, delivery);
  await expect
    .poll(async () => (await chat(awayPhone))?.assigned_to)
    .toBeNull();
  const away = await chat(awayPhone);
  expect(away.team_id).toBe(team.id);
  const messages = (id: string) =>
    api(owner, `${base}/conversations/${id}/messages`);
  await expect
    .poll(
      async () =>
        (await messages(away.id)).filter(
          (message: { direction: string; state: string }) =>
            message.direction === "outbound" && message.state === "read",
        ).length,
    )
    .toBe(1);
  expect(await messages(away.id)).toHaveLength(2);

  for (const { context } of agents) {
    await api(context.request, `${base}/availability`, "PATCH", {
      available: true,
    });
  }
  await openRouting();
  await page.getByLabel("Handoff timeout in seconds (0 to turn off)").fill("8");
  await page.getByRole("button", { name: "Save routing" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const timedPhone = "91911405";
  await inbound(timedPhone);
  await expect
    .poll(async () => (await chat(timedPhone))?.assigned_to)
    .toBe(agents[1].id);
  await expect
    .poll(async () => (await chat(timedPhone))?.assigned_to, {
      timeout: 18_000,
    })
    .toBe(agents[0].id);
  await expect
    .poll(async () => (await chat(timedPhone))?.assigned_to, {
      timeout: 18_000,
    })
    .toBeNull();
  const timed = await chat(timedPhone);
  const history = await api(
    owner,
    `${base}/conversations/${timed.id}/audit?activity=true`,
  );
  expect(
    history.map(
      (event: { action: string }) => JSON.parse(event.action.slice(11)).reason,
    ),
  ).toEqual([
    "round-robin timeout: no remaining eligible teammate with capacity",
    "round-robin timeout handoff",
    "round robin",
  ]);
  await expect
    .poll(
      async () =>
        (await messages(timed.id)).filter(
          (message: { direction: string; state: string }) =>
            message.direction === "outbound" && message.state === "read",
        ).length,
    )
    .toBe(1);

  // Keep the existing rotation and fallback history while exercising a full
  // support conversation and checking how both agents appear in the report.
  const [firstAgent, nextAgent] = agents;
  const firstPhone = "91911401";
  const first = await chat(firstPhone);
  const firstPath = `${base}/conversations/${first.id}`;
  await api(owner, firstPath, "PATCH", { assigned_to: nextAgent.id });
  await api(nextAgent.context.request, `${firstPath}/messages`, "POST", {
    body: "I can help with that.",
    client_key: crypto.randomUUID(),
  });
  await expect
    .poll(async () =>
      (await messages(first.id)).some(
        (message: { direction: string; state: string }) =>
          message.direction === "outbound" && message.state === "read",
      ),
    )
    .toBe(true);
  await api(nextAgent.context.request, firstPath, "PATCH", {
    status: "closed",
  });
  await api(owner, routeSettings, "PUT", {
    ...(await api(owner, routeSettings)),
    timeout_seconds: 0,
    retain_assignee: true,
  });
  const reopen = crypto.randomUUID();
  await inbound(firstPhone, reopen);
  await inbound(firstPhone, reopen);
  await expect.poll(async () => (await chat(firstPhone))?.status).toBe("open");
  expect((await chat(firstPhone)).assigned_to).toBe(nextAgent.id);

  await page.getByRole("button", { name: "Reports", exact: true }).click();
  await expect(page.getByText("Simulator data")).toBeVisible();
  await page.getByRole("button", { name: "Show all metrics" }).click();
  const filteredReport = page.waitForResponse(
    (response) =>
      response.ok() &&
      response.url().includes("/reports/agent-performance?") &&
      new URL(response.url()).searchParams.get("team") === team.id,
  );
  await page.getByRole("combobox", { name: "Team" }).click();
  await page.getByRole("option", { name: "Default team", exact: true }).click();
  await filteredReport;
  const report = page.getByRole("region", {
    name: "Agent performance metrics",
  });
  await expect(report).toHaveAttribute("aria-busy", "false");
  const firstRow = report.getByRole("row", {
    name: new RegExp(firstAgent.label),
  });
  const nextRow = report.getByRole("row", {
    name: new RegExp(nextAgent.label),
  });
  await expect(firstRow.getByRole("cell")).toHaveText([
    "0.0 min",
    "3",
    "1",
    "0",
    "0",
    "0",
    "—",
    "0",
    "3",
    "—",
  ]);
  await expect(nextRow.getByRole("cell")).toHaveText([
    "0.0 min",
    "4",
    "2",
    "1",
    "1",
    "0",
    /^\d+s$/,
    "1",
    "3",
    /^\d+s$/,
  ]);
  await page.screenshot({ path: "test-results/routing-agent-performance.png" });
  await Promise.all(agents.map(({ context }) => context.close()));
});
