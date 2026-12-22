# Templates page: card grid and single "New template" button

## Intent
The templates page is confusing: the starter buttons look like filters, and large
cards and stacked controls push templates below the fold. Make creating and
browsing templates obvious.

## Goals
- One "New template" button that offers Blank, Order update and Appointment
  reminder, each with a one-line preview.
- Templates shown in a grid where every card is the same size.
- Less space above the first template.

## Non-goals
- No backend or API changes.
- No changes to the template editor or submission rules.

## Approaches
- **A. One button, compact list:** shows the most templates, but hides message text.
- **B. Card grid:** readable at a glance, but long messages give uneven rows.
- **C. Tidy the current page:** smallest change, but the list stays long.

Chosen: A's header with B's grid, with all cards the same size. This keeps
messages readable and removes the uneven rows.

## Design
- Header row: page title, then "Refresh from Meta" (icon button) and "New template".
- Toolbar row: search, language filter, status filter.
- Grid: 1, 2 or 3 columns by width, with one fixed card height.
- Card: name (one line, truncated), status badge, category and language, message
  clamped to a fixed number of lines, one short note line (rejection or
  unsupported), and actions pinned to the bottom.
- Clicking a card opens a dialog with the full message, footer, notes and actions.
  Nothing clipped on the card is lost.
- Remove the "Automatic sending is coming soon" line.
- Keep the Quick replies / Templates tabs and remove the duplicate sidebar
  sub-links. The sub-links are hidden when the sidebar is collapsed, so the tabs
  are the navigation that always works.
- Quick replies uses the same header pattern. Its list layout does not change.

## Left to the builder
Exact card height, line count, breakpoints and test updates.
