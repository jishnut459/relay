import { setTimeout } from "node:timers/promises";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";

const mailpit = process.env.MAILPIT_URL || "http://localhost:8025";
const origin = new URL(process.env.E2E_URL || "http://localhost:3000").origin;

/** The newest email sent to an address, read from local capture. */
/** Waits for the newest mail to an address, or the newest with this subject. */
export async function mailTo(
  request: APIRequestContext,
  email: string,
  subject?: string,
) {
  let id: string | undefined;
  await expect
    .poll(async () => {
      const { messages } = await (
        await request.get(`${mailpit}/api/v1/messages`)
      ).json();
      id = messages?.find(
        (message: { Subject: string; To: { Address: string }[] }) =>
          (subject === undefined || message.Subject === subject) &&
          message.To.some((recipient) => recipient.Address === email),
      )?.ID;
      return id;
    })
    .toBeTruthy();
  return (await request.get(`${mailpit}/api/v1/message/${id}`)).json();
}

export async function mailToken(
  request: APIRequestContext,
  email: string,
  param: "verify" | "invite",
): Promise<string> {
  const mail = await mailTo(request, email);
  const token = new RegExp(`${param}=([A-Za-z0-9_-]+)`).exec(mail.Text)?.[1];
  expect(token, `no ${param} link for ${email}`).toBeTruthy();
  return token!;
}

/** Signs up through the emailed link and leaves the request context signed in. */
export async function createAccount(
  request: APIRequestContext,
  email: string,
  password: string,
) {
  const post = async (path: string, data: unknown) => {
    const send = () =>
      request.post(`/api/v1/auth/${path}`, {
        headers: { Origin: origin, "X-CSRF": "1" },
        data,
      });
    let response = await send();
    // Every spec shares one address's sign-up limit.
    if (response.status() === 429) {
      const wait = Number(response.headers()["retry-after"]) * 1000;
      // The wait is as long as a whole test, so it must not use up its time.
      test.setTimeout(test.info().timeout + wait);
      await setTimeout(wait);
      response = await send();
    }
    expect(response.ok(), `${path} returned ${response.status()}`).toBeTruthy();
  };
  await post("signup", { email });
  const token = await mailToken(request, email, "verify");
  await post("signup/confirm", { token, password });
}

/** Signs up in the browser the way a new person does. */
export async function signUpThroughEmail(
  page: Page,
  email: string,
  password: string,
) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "New to Relay? Create an account" })
    .click();
  await page.getByLabel("Work email").fill(email);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Check your inbox" }),
  ).toBeVisible();
  const token = await mailToken(page.request, email, "verify");
  await page.goto(`/?verify=${token}`);
  await setPassword(page, password);
  await expect(
    page.getByText("Make room for great support", { exact: true }),
  ).toBeVisible();
}

export async function setPassword(page: Page, password: string) {
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
}
