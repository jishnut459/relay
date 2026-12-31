# Meta balance and alerts

Status: parked by the owner on 2026-12-29. Only the blocked-message alert goes ahead: see `2026-12-29-meta-payment-block-design.md`. Mockup: `meta-balance-mockups/meta-balance-v2.html`.

## Why
A business pays Meta directly for WhatsApp messages. When the money runs out, Meta refuses messages. Admins should see what is left and hear about it before that happens.

## Decided by the owner
- Relay does not handle payments. It shows the balance, guides and alerts.
- The balance is a pill in the top bar on every screen, for owners and admins only. It holds a number and no label.
- Clicking the pill opens the detailed page.
- A button opens Meta's own payment page.

## Limits from Meta
- Meta has no API or webhook for the balance, and none for adding funds. The balance is an estimate.
- `pricing_analytics` on the WhatsApp Business Account gives approximate cost by category, in the account's currency.
- Error `131042` means a payment eligibility problem. No funds is one cause, not the only one.
- Prepaid is only for accounts in India, in INR, funded by UPI. Accounts that pay by card have no balance.

## Behaviour
**Estimate.** An admin enters "Available funds" from Meta. Relay subtracts the spend since that moment, plus tax. It never shows less than zero. Entering a new amount restarts the count.

**Pill**

| Situation | Pill |
|---|---|
| Healthy | Amount, neutral |
| Below the admin's limit | Amount, yellow |
| Below a fifth of the limit, or Meta refuses messages | Amount, red |
| Balance not entered | `₹ –` |
| Pays by card, or no payment method | No pill |

Screen readers hear "Meta balance, about ₹489.60. Open Billing".

**Billing page.** A new section in Workspace settings, for owners and admins:
- balance, days left and how the estimate was made;
- alert limit (₹500 to start) and email on or off;
- sending status;
- this month's spend by category.

An admin says once whether the business pays Meta by UPI or by card. Card accounts see monthly spend and an alert at 80% of an amount they choose. This alert does not stop messages.

**Alerts.** Low, almost out, and refused each show a banner and send one email to owners and admins. An alert can be sent again only after its problem has cleared. A refusal clears when Meta next accepts a paid message, not when a balance is entered.

**Agents.** They see no amounts. When Meta refuses a message for payment, the chat says so and asks them to contact an admin.

**Going to Meta.** The button opens `https://business.facebook.com/billing_hub/accounts/details/?asset_id=<WhatsApp account ID>&account_type=whatsapp-business-account` in a new tab. This opened the right account when tested on 2026-12-29. Meta documents only `https://business.facebook.com/billing_hub/accounts/`, so that is the fallback. Relay then shows short steps and asks for the new balance.

**When Meta cannot be reached.** Keep the last estimate and show when it was updated. Never show zero because a request failed.

## Approaches
1. Spend and alerts only. No balance, so no early warning.
2. **Chosen:** an estimate the admin starts and Relay counts down.
3. Relay's own wallet. Exact, but Relay would take payments. Rejected by the owner.

For the pill, a label and days left were also shown. The owner chose the number alone.

## What it touches
- A migration for the entered balance, alert settings and alert state per workspace, with a rollback.
- A background job that reads spend, about every 30 minutes, for connected workspaces.
- The status webhook, which does not read Meta's error code today.
- Send errors, the existing mailer, the top bar, and Workspace settings.
- A simulated balance for local mode, where Meta requests are off.

Tests cover the estimate, each alert sent once, Meta being unreachable, agents refused by the API, and one workspace never seeing another's balance.

## To check before building
- `pricing_analytics` works with the access Relay already has, and how late its figures are.
- The tax rate. 18% is an assumption until compared with a real Meta bill.
- Whether Meta's `health_status` reports a missing payment method. If not, Relay learns of it only from a refused message.

## Not included
Taking payments, automatic top-ups, Relay's own subscription, and campaign cost estimates.
