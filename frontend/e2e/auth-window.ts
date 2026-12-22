import { test } from "@playwright/test";
import { setTimeout } from "node:timers/promises";

// The API allows 20 sign-ups and sign-ins a minute from one address, and every
// spec shares it. Specs that do not retry a 429 start with a fresh window.
export function freshAuthWindow() {
  test.beforeAll(async () => {
    test.setTimeout(90_000);
    await setTimeout(60_000);
  });
}
