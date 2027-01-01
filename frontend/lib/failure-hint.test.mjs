import assert from "node:assert/strict";
import test from "node:test";
import { failureHint } from "./failure-hint.ts";

test("a reason in full sentences gets no second instruction", () => {
  const reason =
    "This customer blocked your business. Contact them another way.";
  assert.equal(failureHint("failed", reason, false), "");
});

test("a general failure says to send a new reply", () => {
  for (const reason of [
    "Meta reported a failed delivery",
    "Meta reported a failed delivery (code 131999)",
  ])
    assert.match(failureHint("failed", reason, false), /Send a new reply/);
});

test("a payment problem gives agents and admins different steps", () => {
  const reason = "Meta blocked this message because of a payment problem.";
  assert.match(failureHint("failed", reason, true), /Tell a workspace admin/);
  assert.match(failureHint("failed", reason, false), /Fix the payment/);
});

test("the state wins over the reason", () => {
  assert.match(failureHint("retrying", "Done.", false), /Retrying/);
  assert.match(failureHint("uncertain", "Done.", false), /Resolve delivery/);
});
