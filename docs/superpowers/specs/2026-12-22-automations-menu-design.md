# Automations menu: quick replies and templates

Status: awaiting approval.

## Intent
Templates are buried under Workspace settings. Quick replies and templates both
remove repeated work, and automatic sending is coming soon, so both live under
**Automations**.

## Goals
- Reach Templates and Quick replies from the left navigation.
- Leave room for automatic sending on the same screen later.

## Non-goals
- Building automatic sending, flows or bots.
- API, database or permission changes.
- Changing the inbox `/` shortcut or the template picker.

## Approaches
- **A. Sub-menus under Automations (chosen).** No new top-level item and ready for
  automatic sending. The name runs ahead of the product until that ships.
- **B. A new "Messages" item.** Accurate name today, one more nav item, and a
  second move when automatic sending arrives.
- **C. Under Campaigns.** Campaigns are bulk sends, which neither one is.

## Design
- Expanded sidebar: **Automations** shows two sub-items, **Quick replies** and
  **Templates**. Clicking Automations opens Quick replies.
- Both pages carry the same two tabs at the top, so the collapsed sidebar and
  mobile reach both.
- **Templates:** the existing template page, moved here. The card in Workspace
  settings and its "Back to workspace settings" button are removed.
- **Quick replies:** a full page to search, create, edit and delete, reusing the
  inbox library's form and rules. The inbox dialog stays.
- **Automatic sending:** one line, "Automatic sending is coming soon". No disabled
  controls.
- **Agents:** unchanged. No sub-items; Automations keeps its coming-soon page.
  They keep using both from the inbox.

## Checks
Browser tests: navigation to both pages (expanded, collapsed, mobile), agent view,
quick reply create/edit/delete from the new page including a failed save, and
the existing template tests through the new path.
