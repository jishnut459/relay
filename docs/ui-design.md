# Relay application UI and UX guidelines

Use these standards for authentication, onboarding, Team Inbox, settings and
reports. Relay adopts the component stack and typographic roles documented by
Resend. Keep Relay's workspace layout, navigation, terminology and WhatsApp
workflows. The approved light inbox preview is the visual baseline for the app.
[Light inbox preview](https://github.com/jishnut459/whatsapp-saas/pull/136) ·
[Resend engineering stack](https://resend.com/handbook/engineering/what-is-our-tech-stack) ·
[Resend design update](https://resend.com/blog/rebranding-resend)

## Component stack

Use **Base UI** (`@base-ui/react`) for React interaction primitives, **Tailwind
CSS** for styling, and Relay-owned components and tokens for the visual system.
Base UI supplies behaviors for dialogs, menus, tabs, selects, popovers,
tooltips and other complex controls. Build shared wrappers in
`frontend/components/ui/` so screens use consistent variants, sizes, states and
accessible labels. Use semantic HTML for ordinary links, headings, forms and
tables. [Base UI quick start](https://base-ui.com/react/overview/quick-start) ·
[Base UI accessibility](https://base-ui.com/react/overview/accessibility)

Keep shared color, type, spacing, focus and elevation tokens in
`frontend/app/globals.css` and map them into Tailwind. Use Lucide for product
icons and Relay's WhatsApp mark to identify the channel. Give standalone icon
buttons an accessible name. Use tooltips for supplemental context.

Migrate the existing shadcn/ui and Radix controls behind their shared component
interfaces in small changes. Start with tokens and type, then migrate shared
overlays, form controls and navigation with their affected screens. Preserve
keyboard behavior, focus return, form semantics and mobile actions during each
change. Introduce Base UI for new shared interactive controls and avoid adding
new Radix dependencies. Let the backlog and GitHub issues determine rollout
sequence.

## Typography

Follow Resend's division of type roles. Use **Domaine** for editorial headlines,
**ABC Favorit** for application headings and subheadings, and **Inter** for
body copy, navigation, controls, tables, messages and metadata. Use the
application heading style for working screens such as Team Inbox and Settings.
Keep the editorial face for surfaces with an editorial headline.
[Resend typography](https://resend.com/blog/rebranding-resend#the-typography)

| Role | Family | Size / line height | Weight |
| --- | --- | --- | --- |
| Editorial headline | Domaine | 36 / 44 px on phones, 48 / 56 px on desktop | Regular |
| Application page title | ABC Favorit | 28 / 36 px on phones, 32 / 40 px on desktop | Medium |
| Section title | ABC Favorit | 20 / 28 px | Medium |
| Card, panel and dialog title | ABC Favorit | 16 / 24 px | Medium |
| Body copy and form instructions | Inter | 16 / 24 px | 400 |
| Labels, controls and dense table text | Inter | 14 / 20 px | 400–500 |
| Secondary metadata | Inter | 12 / 16 px | 400 |

Use Relay's bundled Inter Variable. For deployments and contributors without
licensed webfont assets, use Geist Sans for application headings and Georgia
with a generic serif fallback for editorial headlines. Enable self-hosted ABC
Favorit and Domaine only when Relay has the appropriate web licenses and asset
distribution rights. Keep font files with redistribution restrictions out of
the public repository. Verify the rendered font, line wrapping and layout
stability with both the licensed and fallback configurations where available.
[Inter](https://github.com/rsms/inter) · [Geist](https://github.com/vercel/geist-font) ·
[Dinamo licensing](https://abcdinamo.com/faq) · [Klim Domaine](https://klim.co.nz/fonts/domaine-display/)

Use sentence case. Keep editable text at least 16 px on phones. Make error copy
at least as readable as its field label. Use tabular numerals where users
compare times or report metrics.

## Color and surfaces

Use the neutral light palette from the approved preview. Give neutral actions
clear contrast and reserve hue for semantic feedback. Apply values through
tokens so changes reach shared components consistently.

| Token role | Light starting value |
| --- | --- |
| Canvas and quiet panels | `#FAFAFA` |
| Main surface | `#FFFFFF` |
| Divider and default border | `#E5E5E5` |
| Hover and secondary surfaces | `#F0F0F0` |
| Selected surface | `#EDEDED` |
| Primary text and primary action | `#171717` |
| Secondary text | `#595959` |
| Focus outline on light surfaces | `#404040` |

Use a near-black primary button with white text. Show navigation and
conversation selection with a gray surface and a clear marker. Team Inbox is
the exception described below. Use a solid
border to separate panels and a restrained shadow for overlays. Give
inbound messages a white surface, outbound messages a pale green surface and
private notes a distinct inset card with an amber border. Pair success,
warning and error colors with text or a named icon. Verify contrast on each
surface and keep disabled controls visually distinct.

## Team Inbox

- Left-align customer messages in white bubbles and show the customer?s name or **Customer**.
- Borrow WhatsApp's cues inside Team Inbox only: green `#0F7A5F` for actions, unread counts and selection, a warm `#F6F4F0` thread and blue read ticks.
- Right-align team replies in pale green (`#E2F5DA`) bubbles. Show **Team reply** and the delivery status when available.
- Place private notes in chronological order in an inset amber card. Use a lock, **Private note** and **Only your team can see this**. Preserve the distinction in grayscale and forced colors.
- Keep **Reply** and **Private note** visible above the editor, with **Send reply** or **Add note** as the corresponding action. Give note mode an amber accent and team-only helper text. Keep each mode?s text and attachment draft independent.

Use Lucide at 16 px for everyday controls and 20 px for navigation where the existing layout allows it. Keep the default 2 px stroke and use Relay?s WhatsApp mark for the channel. Keep touch targets independent from icon size.

## Layout, spacing and controls

Use a 4 px spacing scale. Common increments are 4, 8, 12, 16, 24 and 32 px.
Layouts own gaps between components. Components own their internal padding.

| Relationship | Default |
| --- | --- |
| Page gutter | 16 px on phones, 24 px on tablets, 32 px on wide desktop |
| Between page sections | 24–32 px |
| Panel or dialog padding | 16 px on phones, 24 px on wider screens |
| Heading to supporting copy | 8 px |
| Label to field and field to feedback | 8 px and 4–8 px respectively |
| Between related fields | 16 px |
| Between neighboring controls | 8 px minimum. Use 12–16 px between distinct groups. |
| Between an icon and its label | 8 px |

- **Workspace.** Keep the existing top bar, navigation rail, queue, thread,
  composer and customer details. The layout follows four ranges, defined in
  `frontend/lib/screen.ts` and set on the workspace shell as `data-screen`:
  - **Phone** (up to 720 px, or a touch screen up to 500 px tall and 1000 px
    wide whose device is at most 500 px on its shorter side): show either the
    queue or the selected thread with a clear back action. Open customer
    details as a full-screen sheet. Navigate with a bottom bar on every page:
    Inbox with its unread count, Contacts, Automations and More, which opens a
    sheet with the remaining pages. Hide the bar and the top bar while a chat
    is open. Keep controls clear of the notch and the home indicator with the
    safe-area values. The chat header is one row: Back, the customer's name with
    the reply time left, Resolve or Reopen, and More. The name opens customer
    details. More opens a sheet with assignment, customer details and
    conversation history. Use dialogs for these, not menus or popovers, so the
    device's Back closes them.
    The composer keeps Reply and Private note above one row with "+", the text
    box and Send. "+" opens a sheet with attachment, templates, quick replies
    and emoji. The text box grows to 160 px, then scrolls. Private note turns the
    whole composer amber. Held sideways above a keyboard, it is all one row.
  - **Tablet** (721–1000 px): show a 64 px icon rail with tooltips on every
    page, and a 270 px queue beside the thread.
  - **Laptop** (1001–1279 px): show the labelled rail, and a 280 px queue beside
    the thread. On tablets and laptops, customer details slide in from the right
    in a 340 px panel.
  - **Desktop** (1280 px and up): show customer details in their own column.

  Phones, tablets and touch screens of any width get 44 px controls, 16 px
  fields and list text of at least 12 px in Team Inbox and its dialogs. The one
  exception is the emoji picker's nine category buttons: they are 44 px high but
  about 30 px wide, as nine cannot be 44 px wide at 320 px. `useTouchSizes()`
  sets `data-touch` on the shell for this. A mouse on a wider screen keeps the
  compact sizes. An open chat and its dialogs follow `--viewport-height` and `--viewport-top`, which
  `useVisualViewport()` sets, because some keyboards cover the page without
  resizing it.

  Style the shell and inbox by `data-screen`, because width alone cannot tell a
  phone held sideways from a tablet. Use media queries on other pages.
- **Buttons.** Give each decision area one primary action and use neutral
  variants for alternatives. Reserve destructive styling for actions that
  remove data or access. Use 40 px standard desktop controls, 32–36 px compact
  controls for dense desktop toolbars, and aim for 44 px touch targets.
- **Forms.** Use persistent labels, put errors next to their fields, and
  preserve input after failed saves. Keep actions in the same order for visual,
  keyboard and screen reader use. Wrap action groups or stack them on phones.
- **Dialogs and navigation.** Keep dialog titles and actions visible around
  scrollable content, including with the mobile keyboard open. Use
  `aria-current`, tab state or pressed state where appropriate. Make row
  actions reachable without hovering.
- **Feedback.** Keep control size stable during loading and prevent duplicate
  submissions. An assignment menu that is saving stays focusable, dims its
  options and shows "Saving…". Explain what failed and provide the next action.
  Keep the last valid result visible during a refresh and announce important status
  changes without moving focus.

Apply the [onboarding rulebook](onboarding-ux-rulebook.md) for the next-task
flow, saved progress, Meta handoff, simulator labels and confirmed delivery.
Keep recipient, assignment and delivery states recognizable in Team Inbox.

## Accessibility and review

Use WCAG 2.2 AA as the baseline. Start with a 2 px solid `:focus-visible`
outline and a 2 px offset. Check visibility on selected, invalid and destructive
controls, including in forced colors. Keep focus clear of sticky headers,
footers and scroll boundaries. Verify initial dialog focus, Escape behavior
and focus return to the trigger or the next logical control. Honor reduced
motion and check smaller desktop targets against the 24 × 24 CSS px minimum
and spacing rules. [WCAG 2.2](https://www.w3.org/TR/WCAG22/) ·
[Target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) ·
[Focus visibility](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)

For a shared change, review sign-in, onboarding, the inbox and composer,
settings with an open dialog, and reports. For a screen-specific change,
review the affected journey and any shared control it changes.

- Check 320 px, 390 px, a tablet width and 1440 px. Review zoom, long names and
  labels, empty results, validation, loading, disabled and selected states.
- Use keyboard and touch to complete the primary action. Check focus,
  announcements, dialog dismissal and action order. Check the reply and
  private-note composers independently.
- Capture the relevant states for visual review and run the repository checks.
  Add targeted browser coverage for changed behavior and responsive risks.
  See the [UI audit](ui-audit.md) for the historical baseline.
