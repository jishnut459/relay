# Relay application UI and UX guidelines

These standards apply to authentication, onboarding, settings, the inbox and
reports. Use them when designing a new screen or changing an existing one. Define
shared decisions in `frontend/app/globals.css` and the shadcn/ui primitives under
`frontend/components/ui/`. Use the [onboarding UI and UX rulebook](onboarding-ux-rulebook.md)
for first-run screens and the handoff to the inbox. The [UI audit](ui-audit.md)
records where the current application differs from these standards.

## Spacing and alignment

Use a 4 px spacing scale with the common values **4, 8, 12, 16, 24 and 32 px**.
Apply spacing to the component that owns the relationship. Layouts own gaps
between children. Controls own their internal padding.

| Relationship | Default |
| --- | --- |
| Page gutter | 16 px on phones, 24 px on tablets, 32 px on wide desktop |
| Gap between page sections | 24–32 px |
| Padding inside a panel or dialog | 16 px on phones, 24 px on wider screens |
| Heading to supporting copy | 8 px |
| Label to field, field to feedback | 8 px, 4–8 px respectively |
| Between related fields | 16 px |
| Between buttons in the same group | 8 px minimum. Use 12–16 px between distinct action groups. |
| Between an icon and its label | 8 px |

Align the left edges of titles, fields and controls. For action rows, use flex or
grid with `gap` and wrap the group when space runs out. Stack actions on narrow
screens when wrapping makes the order unclear. Keep the primary action in the
same logical keyboard and reading order as its visual position. Compact table
and inbox layouts can use less row padding while preserving readable line heights
and reachable actions.

## Typography

Use **Inter** as the application family. The root layout loads the bundled
Inter Variable 4.1 font with a system fallback and an included SIL Open Font
License. Verify what the browser renders when changing the font configuration.
Use type size, weight and whitespace to establish hierarchy. [Inter upstream](https://github.com/rsms/inter)

| Role | Size / line height | Weight |
| --- | --- | --- |
| Page title | 28 / 36 px on phones, 32 / 40 px on desktop | 600 |
| Section title | 20 / 28 px | 600 |
| Card, dialog or table section title | 16 / 24 px | 600 |
| Body and form instructions | 16 / 24 px | 400 |
| Labels, buttons, navigation and dense table text | 14 / 20 px | 400–500 |
| Secondary metadata | 12 / 16 px | 400 |

Use sentence case for UI labels and keep instructions near the controls they
describe. Use 16 px text in editable fields on phones. Keep errors readable at
body or label size and use tabular numerals for report columns with comparable
values. Use muted text for secondary information only where contrast is adequate.

## Controls and actions

- **Buttons.** Use the shared `Button` variants. Give each decision area one
  primary action, use outline or secondary for alternatives, and reserve the
  destructive treatment for actions that remove data or access. Use verb-led
  labels and give icon-only buttons accessible names. Use 40 px as the standard
  desktop control height and 44 px for touch-oriented controls. Use 32–36 px
  compact controls in dense desktop tables or inbox toolbars.
- **Forms.** Use persistent labels and consistent control heights. Keep help,
  invalid states and errors attached to the field. Preserve entered values after
  a failed save. Align save and cancel actions in a single spaced group.
- **Navigation and lists.** Give selected and current items a persistent visual
  treatment with a semantic state such as `aria-current` where applicable. Use
  text or a named icon alongside color. Keep row actions available to keyboard
  and touch users when the pointer is elsewhere.
- **Dialogs and menus.** Use shared Radix primitives. Keep dialog headings
  and actions visible around the scrollable content. Keep actions reachable at
  narrow widths, with long labels and with the on-screen keyboard open. Ensure
  Escape and focus restoration follow the component’s intended behavior.
- **Feedback.** Design for hover, pressed, focused, selected, disabled, loading
  and invalid states where applicable. Give loading controls a stable footprint
  and prevent duplicate submissions. State what happened and where to recover
  when an action fails. Announce meaningful asynchronous updates without moving
  the user away from the task.

## Keyboard focus and accessibility

Use a shared `:focus-visible` treatment across buttons, links, fields, menus,
navigation, conversation rows and the composer. Start with a 2 px solid ring
and 2 px offset. Use a surface-appropriate ring color or a contrasting two-tone
ring on tinted and dark surfaces. Show focus clearly on selected, invalid and
destructive controls. Remove a native outline only when the replacement is
visible, including in forced-colors mode. Sticky headers, footers and scroll
containers must leave the focused control visible.

Use WCAG 2.2 AA as the review baseline. Check keyboard order, text contrast,
control and state contrast, zoom and reflow, reduced motion, accessible names,
and accessible error and status messages. Aim for 44 px touch targets. If a
dense desktop control is smaller, check it against WCAG’s 24 × 24 CSS px
minimum and spacing rules. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) ·
[Target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) ·
[Focus visibility around overlays](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)

## UI review before merge

For changes to shared styles or controls, check their use in **sign-in,
onboarding, the inbox and composer, settings with a dialog open, and reports**.
For a screen-specific change, check the affected journey and any shared
component it changes.

- Review at 320 px and 390 px, a tablet width and a desktop width. Check long
  labels, long workspace names, empty states, errors and loading.
- Tab through the screen, open and close overlays by keyboard, and confirm
  that focus is visible, unclipped and restored. Verify the same actions are
  reachable by touch.
- Check that adjacent buttons have a visible gap and align to the same baseline,
  fields and panels follow the spacing scale, and type roles match across pages.
- Capture the relevant browser states alongside the normal frontend checks.
  Add targeted browser coverage when a behavior or a responsive regression
  needs it. Fix shared issues in the primitive or layout component that owns
  them so future screens inherit the correction.

## Support workspace design history

The user selected WATI as the visual reference and approved the first desktop
preview. Relay retains its name and existing shadcn/ui components. The reference
is WATI's [inbox navigation documentation](https://support.wati.io/en/articles/12889155-understanding-the-new-filters-and-navigation-experience-in-your-wati-team-inbox),
particularly clear navigation, compact conversation lists and separation of context
from the chat. No competitor assets, logos or interface code are included.

### Direction

- Mint navigation, emerald primary actions, neutral surfaces and subtle borders.
- Compact workspace header and account area, with clear active navigation.
- Dense conversation rows, distinct reply/note bubbles and a readable composer.
- Read-only customer overview at wide desktop widths (1440px and above), using
  actual contact, assignment, tags and conversation data.
- Accessible contact-details dialog at smaller widths. Tablets up to 1000px show
  the list or selected conversation with a back button; phones use a compact
  horizontal navigation bar. Existing actions remain in the conversation.
- Matching auth and onboarding/settings surfaces. Automations shows a planned
  feature page; the editor, publishing and simulator have been removed.

Global tokens/layout are in `frontend/app/globals.css`; reusable controls remain
shadcn/ui. This change adds no dependencies or backend/API/schema changes.

### Existing verification

The existing two-account Chromium journeys check onboarding, invitation,
the Automations availability page, agent replies, media, tags, notes, retries,
failures, session changes and password reset. Responsive checks additionally
assert no horizontal overflow, the desktop customer panel, and mobile dialog
open/close. Screenshots disable finite animations and await dialog dismissal.

Screenshots are saved under `frontend/test-results/`: sign-in, workspace,
desktop/tablet/mobile inbox and mobile contact details. CI uploads
them as browser acceptance artifacts. Review images at each target width before
merging, alongside required typecheck/lint/build and backend checks.
