// Only the loopback smoke stack accepts a self-signed certificate. Live runtime
// and provider HTTP clients keep normal TLS verification enabled.
import https from "node:https";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

const origin = "https://localhost:18443";
let cookie = "";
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
assert.equal((await request("/")).status, 200);
const email = `live-smoke-${randomBytes(8).toString("hex")}@example.test`;
const password = randomBytes(24).toString("hex");
assert.equal(
  (await request("/api/v1/auth/signup", "POST", { email, password }, false))
    .status,
  403,
);
assert.equal(
  (await request("/api/v1/auth/signup", "POST", { email, password })).status,
  201,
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
const created = await request("/api/v1/workspaces", "POST", {
  name: "HTTPS acceptance smoke",
});
assert.equal(created.status, 201);
const base = `/api/v1/workspaces/${JSON.parse(created.text).id}`;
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
console.log(
  "Live infrastructure smoke passed: HTTPS, secure sessions, CSRF, private mode, webhook rejection and SSE. No Meta calls or real messages.",
);
