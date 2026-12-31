import test from "node:test";
import assert from "node:assert/strict";
import { metaBillingUrl } from "./meta-billing.ts";

test("the billing link opens the workspace's own WhatsApp account", () => {
  const hub = "https://business.facebook.com/billing_hub/accounts/";
  assert.equal(
    metaBillingUrl("456"),
    `${hub}details/?account_type=whatsapp-business-account&asset_id=456`,
  );
  for (const waba of [undefined, "", "4&next=x"])
    assert.equal(metaBillingUrl(waba), hub);
});
