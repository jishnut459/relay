// Only the loopback smoke stack accepts a self-signed certificate. Live runtime
// and provider HTTP clients keep normal TLS verification enabled.
import https from "node:https";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const origin = "https://localhost:18443";
let cookie = "";
const exec = promisify(execFile);
function request(path, method = "GET", body, csrf = true) {
  return new Promise((resolve, reject) => {
    const req = https.request(
      origin + path,
      {
        rejectUnauthorized: false,
        method,
        headers: {
          "Content-Type": "application/json",
          Cookie: cookie,
          ...(csrf ? { Origin: origin, "X-CSRF": "1" } : {}),
        },
        timeout: 10000,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            text: Buffer.concat(chunks).toString(),
          }),
        );
        res.on("error", reject);
      },
    );
    req.on("error", reject);
    req.on("timeout", () => req.destroy(new Error("Smoke request timed out")));
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

assert.equal((await request("/healthz")).status, 200);
const frontend = await request("/");
assert.equal(frontend.status, 200);
const asset = frontend.text.match(/"(\/_next\/static\/[^"]+\.(?:css|js))"/)?.[1];
assert.ok(asset, "The frontend HTML must reference a static asset");
assert.equal((await request(asset)).status, 200);
const email = `live-smoke-${randomBytes(8).toString("hex")}@example.test`;
const newPassword = () => `Qa7-${randomBytes(24).toString("hex").replace(/(.)\1{2,}/g, "$1$1")}`;
const password = newPassword();
assert.equal(
  (await request("/api/v1/auth/signup", "POST", { email }, false)).status,
  403,
);
assert.equal(
  (await request("/api/v1/auth/signup", "POST", { email })).status,
  202,
);
const verifyMail = await capturedMail(email, "Verify your email");
const verifyToken = /verify=([A-Za-z0-9_-]+)/.exec(verifyMail.text)?.[1];
assert.ok(verifyToken);
assert.equal(
  (
    await request("/api/v1/auth/signup/confirm", "POST", {
      token: verifyToken,
      password,
    })
  ).status,
  204,
);
const login = await request("/api/v1/auth/login", "POST", { email, password });
assert.equal(login.status, 204);
const session = login.headers["set-cookie"]?.find((c) =>
  c.startsWith("session="),
);
assert.ok(session);
assert.match(session, /; Secure/i);
assert.match(session, /; HttpOnly/i);
assert.match(session, /; SameSite=Lax/i);
assert.ok(login.headers["strict-transport-security"]);
cookie = session.split(";")[0];
assert.equal((await request("/api/v1/auth/session")).status, 200);
// Mailpit remains private: inspect it from the frontend container over Docker's
// network, rather than exposing a mailbox or printing recovery tokens on the host.
async function capturedMail(to, subject) {
  const code = `
    const list = await (await fetch('http://mailpit:8025/api/v1/messages')).json();
    const found = list.messages.find(m => m.Subject === ${JSON.stringify(subject)} && m.To.some(t => t.Address === ${JSON.stringify(to)}));
    if (!found) throw new Error('Expected captured email was not found');
    const mail = await (await fetch('http://mailpit:8025/api/v1/message/' + found.ID)).json();
    console.log(JSON.stringify({from: mail.From, text: mail.Text}));
  `;
  const { stdout } = await exec(
    "docker",
    [
      "compose",
      "--env-file",
      "deploy/.env.live",
      "-f",
      "deploy/compose.live.yaml",
      ...(process.env.LIVE_IMAGES === "1" ? ["-f", "deploy/compose.images.yaml"] : []),
      "-f",
      "deploy/compose.smoke.yaml",
      "exec",
      "-T",
      "frontend",
      "node",
      "--input-type=module",
      "-e",
      code,
    ],
    { timeout: 15000 },
  );
  const mail = JSON.parse(stdout);
  assert.equal(mail.from.Address, "acceptance@example.test");
  assert.equal(mail.from.Name, "Acceptance Support");
  return mail;
}
const created = await request("/api/v1/workspaces", "POST", {
  name: "HTTPS acceptance smoke",
});
assert.equal(created.status, 201);
const base = `/api/v1/workspaces/${JSON.parse(created.text).id}`;
const invited = `invite-${randomBytes(8).toString("hex")}@example.test`;
assert.equal(
  (
    await request(`${base}/invitations`, "POST", {
      email: invited,
      role: "agent",
    })
  ).status,
  201,
);
const invitationMail = await capturedMail(invited, "You’re invited to join a workspace on Relay");
const inviteToken = /invite=([A-Za-z0-9_-]+)/.exec(invitationMail.text)?.[1];
assert.ok(inviteToken);
assert.ok(invitationMail.text.includes(origin + "/?invite=" + inviteToken));
const preview = await request("/api/v1/invitations/preview", "POST", {token: inviteToken});
assert.equal(preview.status, 200);
assert.equal(JSON.parse(preview.text).email, invited);
assert.equal(JSON.parse(preview.text).workspace, "HTTPS acceptance smoke");
const setup = await request(`${base}/connection/setup`);
assert.equal(setup.status, 200);
assert.equal(JSON.parse(setup.text).local, false);
assert.equal(JSON.parse(setup.text).ready, false); // No real Meta app secret.
assert.equal((await request(`${base}/fake/inbound`, "POST", {})).status, 404);
assert.equal(
  (await request(`${base}/connection`, "PUT", { mode: "fake" })).status,
  403,
);
assert.equal(
  (
    await request(
      "/webhooks/meta?hub.mode=subscribe&hub.verify_token=invalid&hub.challenge=test",
    )
  ).status,
  403,
);
assert.equal(
  (
    await request("/webhooks/meta", "POST", {
      object: "whatsapp_business_account",
    })
  ).status,
  401,
);

// The SSE preamble must be flushed through both Next.js and Caddy.
await new Promise((resolve, reject) => {
  const req = https.get(
    origin + base + "/events",
    { rejectUnauthorized: false, headers: { Cookie: cookie } },
    (res) => {
      assert.equal(res.statusCode, 200);
      assert.match(res.headers["content-type"], /text\/event-stream/);
      res.once("data", () => {
        req.destroy();
        resolve();
      });
      res.on("error", reject);
    },
  );
  req.setTimeout(10000, () =>
    req.destroy(new Error("SSE was buffered or unavailable")),
  );
  req.on("error", reject);
});
assert.equal((await request("/api/v1/auth/logout", "POST")).status, 204);
assert.equal((await request("/api/v1/auth/session")).status, 401);
assert.equal(
  (await request("/api/v1/auth/password-reset", "POST", { email })).status,
  202,
);
const resetMail = await capturedMail(email, "Reset your Relay password");
const token = /reset=([A-Za-z0-9_-]+)/.exec(resetMail.text)?.[1];
assert.ok(token);
assert.ok(resetMail.text.split(/\r?\n/).includes(origin + "/?reset=" + token));
assert.equal(
  (
    await request("/api/v1/auth/password-reset/confirm", "POST", {
      token,
      password: newPassword(),
    })
  ).status,
  204,
);
console.log(
  "Live infrastructure smoke passed: HTTPS, secure sessions, CSRF, private mode, webhook rejection, SSE and configured-sender invitation/password-reset capture. No Meta calls or external email.",
);
