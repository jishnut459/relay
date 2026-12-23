# Add users dialog polish

**Intent:** fix spacing, alignment and control consistency in the Add users dialog, and replace typed time fields with a pick list.

**Changes**
- Role: label above the dropdown with a gap.
- Teams: checkbox vertically centred with the team name.
- People: a "People" heading; delete button is a bordered 40px square matching the input height; "+ Add another" is a plain left-aligned text button under the rows.
- Spacing: two values only. 8px inside a section (label to control, day buttons to time dropdowns, between rows), 16px between sections.
- Working hours: start and end use the existing `Select` component in 30-minute steps, so every dropdown has the same chevron. A saved time that is not on a half hour stays in its list and is not rounded.
- "Apply to everyone" becomes "Use the same hours for everyone", placed under Working hours. When unticked, each person's hours show under their row, marked by a thin left border so it is clear whose hours they are.

**Scope:** `add-users.tsx`, `working-hours.tsx`, and their tests. `WorkingHours` is shared, so the edit-user dialog in `user-management.tsx` gets the new time dropdowns too.

**Non-goals:** no API, data or validation changes.

**Approaches:** (A) dropdown list: no typing, matches Role. Chosen. (B) preset shifts: fewer clicks, but adds a second mode. (C) range slider: hard to set exactly on a phone.

**Mockup:** `.superpowers/brainstorm/767-1798000002/content/add-users-v5.html`
