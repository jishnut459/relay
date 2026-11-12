# Support workspace design

The user selected WATI as the visual reference and approved the first desktop
preview. Relay retains its name and existing shadcn/ui components. The reference
is WATI's [inbox navigation documentation](https://support.wati.io/en/articles/12889155-understanding-the-new-filters-and-navigation-experience-in-your-wati-team-inbox),
particularly clear navigation, compact conversation lists and separation of context
from the chat. No competitor assets, logos or interface code are included.

## Direction

- Mint navigation, emerald primary actions, neutral surfaces and subtle borders.
- Compact workspace header and account area, with clear active navigation.
- Dense conversation rows, distinct reply/note bubbles and a readable composer.
- Read-only customer overview at wide desktop widths (1440px and above), using
  actual contact, assignment, tags and conversation data.
- Accessible contact-details dialog at smaller widths. Tablets up to 1000px show
  the list or selected conversation with a back button; phones use a compact
  horizontal navigation bar. Existing actions remain in the conversation.
- Matching auth, onboarding/settings and automation surfaces. Workflow handles
  connect from left to right, while node measurements remain preserved.

Global tokens/layout are in `frontend/app/globals.css`; reusable controls remain
shadcn/ui. This change adds no dependencies or backend/API/schema changes.

## Review and verification

The existing two-account Chromium journeys check onboarding, invitation,
automation publishing/handover, agent replies, media, tags, notes, retries,
failures, session changes and password reset. Responsive checks additionally
assert no horizontal overflow, the desktop customer panel, and mobile dialog
open/close. Screenshots disable finite animations and await dialog dismissal.

Screenshots are saved under `frontend/test-results/`: sign-in, workspace,
automation, desktop/tablet/mobile inbox and mobile contact details. CI uploads
them as browser acceptance artifacts. Review images at each target width before
merging, alongside required typecheck/lint/build and backend checks.
