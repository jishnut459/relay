# Product delivery backlog

This is the planning index for the WhatsApp SaaS implementation. The canonical work items are [GitHub issues](../../issues). GitHub issue numbers are not the same as the original planning IDs because pull requests also consume numbers.

## Delivery phases

| Phase | Focus | Original issues | Additional backlog |
|---|---|---|---|
| M0 | Foundation and test infrastructure | #1–#7 | #49–#50 |
| M1 | Identity, workspaces, onboarding, security | #8–#14 | #51–#53 |
| M2 | Official Meta integration and reliability | #15–#21 | #54–#56 |
| M3 | Inbox, agents, assignment | #22–#28 | #57–#58 |
| M4 | Chatbot builder and workflow engine | #29–#34 | #59–#60 |
| M5 | Contacts, consent, templates, campaigns | #35–#39 | #61–#62 |
| M6 | Billing, operations, launch | #40–#46 | #63–#71 |
| P1 / later | Optional advanced integrations and analytics | — | #72–#75 |

**Planning total:** 73 GitHub issues: 46 initial MVP issues plus 27 supplementary backlog issues. Pull requests #47 and #48 are not backlog issues.

## Current status (2026-11-10)
- #1 foundation: PR #47 merged into main after successful Go and frontend CI.
- #2 Docker Compose: draft PR #48; do not merge until verification.
- #3 onward: not started.
- The supplementary backlog is planning only; no implementation is implied.

## Recommended implementation order

1. Complete and verify #2, then #3, #4, #5, #6 and #7.
2. Address #49–#50 early so dependency installs and integration tests are reproducible.
3. Build the thin end-to-end path: #8–#12, #15–#24, #26, then #29–#34.
4. Implement contact consent and campaigns (#35–#39, #61–#62).
5. Complete subscription and production-readiness work (#40–#46, #63–#71).
6. Consider #72–#75 after customer feedback.

## Non-negotiable product boundaries
- Each customer owns/connects its own Meta WhatsApp Business Platform account and pays Meta usage charges directly.
- The SaaS subscription is separate from Meta charges.
- Guided self-service onboarding, with optional human support.
- Both templates and a visual workflow builder.
- Official Meta APIs only; no unofficial WhatsApp Web automation.
- Enforce tenant isolation, consent and safe webhook processing.

## MVP acceptance journey
A new business can register, create a workspace, connect WhatsApp using the official Meta flow, receive a customer message, see it in the shared inbox, assign an available agent, reply within Meta messaging rules, configure a basic chatbot and hand over to a human. Billing, support, monitoring and recovery are operational before launch.

## Deferred scope
Autonomous AI agents, native mobile apps, broad omnichannel inbox, advanced enterprise CRM, and complex distributed infrastructure are not MVP requirements. Additional future issues should be created when product validation supports them.

## Working agreement
Keep every change linked to an issue; require CI; use draft pull requests for unverified work; do not mark an issue complete until its acceptance criteria are met. This roadmap is a planning index, not a guarantee that every regulatory or Meta policy requirement has already been validated.
