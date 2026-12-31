# Alert when Meta blocks messages for payment

Status: approved by the owner on 2026-12-29, with the banner and email and no popup. Mockup: `meta-balance-mockups/payment-block.html`.

## Why
When a business has no balance or payment method at Meta, its messages fail. Today the chat shows "Meta returned HTTP 400" or "Meta reported a failed delivery", and no admin is told. Admins must know at once what is wrong and where to fix it.

## Behaviour
- **Trigger:** Meta refuses a message with error `131042`, either when Relay sends it or later in a delivery status.
- **Owners and admins:** a red banner on every screen, and one email each. Both link to Meta's billing page for the workspace's WhatsApp account.
- **Agents:** the failed message says "Not sent. Meta blocked it because of a payment problem." The chat asks them to tell an admin. They get no email.
- **Wording:** Meta uses one code for several payment problems. Relay says "payment problem, usually no balance or no payment method", not "your balance is zero".
- **Clearing:** the alert ends when Meta accepts a template sent after the block began, or when an admin selects "I've fixed it". A normal reply does not end it, because replies can be free while templates are blocked. Another refusal starts a new alert and a new email.
- **Failed messages** are not sent again automatically, because they may be out of date.
- Relay takes no payment and shows no balance.

## Approaches
1. Only a clearer error in the chat. Rejected: admins may not be in that chat.
2. **Chosen:** a clear chat error, a banner and an email.
3. Warn before the money runs out. Parked: Meta does not share the balance.

## What it touches
- Read the error code from delivery statuses. Relay ignores it today. Send errors already carry it.
- A migration that stores the open alert per workspace, with a rollback.
- The existing mailer, sent from a background job so that a mail failure never delays messages.
- The banner, the chat error, and an owner and admin action to clear the alert.
- A way to simulate the refusal in local mode.

Tests cover both ways Meta refuses, one email for many failures, other error codes raising no alert, late or repeated statuses not reopening a cleared alert, agents being unable to clear it, and workspace isolation.

## Not included
Balance, spend, low-balance warnings, and detecting a missing payment method before a message fails.
