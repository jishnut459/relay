# Inbox counts, agent chat visibility and agent availability

Date: 2026-12-23. Status: approved. Branch: `feat/agent-availability`, from `main`.

## Why

Inbox counts cover only the loaded chats, and the Team Inbox menu icon shows no count. Agents can see chats that are not theirs. Working hours belong to a team, but they differ from agent to agent.

## Agent visibility

- Agents see only chats assigned to them. This applies to every agent, with no checkbox.
- Owners and admins see everything.
- A new migration changes `can_access_conversation`, so lists, messages, media, replies and counts all follow the same rule. The existing team condition stays.
- The **View only assigned conversations** checkbox is removed from Add user and Edit user. The API ignores `assigned_only`. The columns stay, so the migration rolls back without data loss.
- Agents do not see the Mine / Unassigned / Everyone dropdown or the unassigned notice.
- Consequence: an unassigned chat is visible only to owners and admins until routing or a person assigns it.

## Agent working hours

- Each agent has their own working hours, in the workspace timezone.
- An owner or admin sets them on Add user and can edit them later. The default is Monday to Saturday, 09:00 to 18:00. The form also offers **Always available**.
- The form is the current setup form: chosen days with one start and end time.
- Agents see their hours but cannot change them.
- Existing agents and pending invitations get the default hours.
- Guided setup no longer asks for working hours. Team working hours are removed from Routing settings.

## Availability

- An agent is available during their working hours unless they are offline. Outside their hours they are always offline.
- The profile menu shows the current status. **Go offline** lasts until the next shift starts by default, or until a chosen date and time.
- **Go online** ends it early, within working hours.
- If the chosen time falls outside working hours, the agent comes online at the next shift.
- The **Set yourself away** button in Workspace settings is removed.
- Owners and admins have no working hours. They are available unless they go offline, and **Go offline** then lasts until a chosen time or until they go online.
- Round robin and least open chats always skip offline people. The **Skip away teammates** setting is removed.
- When nobody is available, chats stay unassigned and the no-agent reply applies. The existing sweep assigns them when someone comes online.
- Going offline does not move chats the agent already has.

## Adding users in bulk

- **Add users** replaces Add user. It has one name and email row per person, with **Add another**. Pasting spreadsheet rows fills the list.
- Role and team apply to the whole batch.
- Working hours show for agents, with **Apply to everyone** ticked. Unticking it allows hours per person.
- Invalid emails, repeated rows, existing members and pending invitations are marked before sending.
- If an email fails, the others are still sent and the failed rows stay in the dialog to retry.

## Agent limit

- A workspace can have at most 10 agents. Active agents and unexpired pending agent invitations count. Owners and admins do not.
- The server enforces the limit on invite, resend, invitation acceptance and a role change to agent, with a workspace lock so parallel requests cannot pass it.
- Removing an agent or revoking an invitation frees a place.
- A workspace already above 10 keeps its agents but cannot add more.
- The dialog shows how many places are used and blocks a batch that does not fit.

## Counts and tabs

- One row of rectangular tabs: All, Open, Unread, Closed.
- The active tab shows its count at its top right corner. Other tabs show the count to the right of the label.
- Tab and chat unread badges are black with white text.
- Tab numbers count chats and follow the owner filter. Unread counts chats with unread messages.
- The server returns true totals, so counts do not depend on how many chats are loaded.
- The Unread tab is filtered by the server, so it finds chats beyond the first 50.
- The "N chats / N unread" header line and the "Showing N chats" line are removed, because the tabs carry the counts.
- The Team Inbox menu icon shows unread messages on every page, capped at 99+. It counts the user's own chats plus unassigned chats. For agents this means only their own.
- Counts refresh on the existing live update signal.

## Approaches

1. **Server totals (chosen).** One counts endpoint and a server-side unread filter. Correct at any size.
2. **Count in the browser.** No API change, but wrong past 50 chats, which is the current bug.

For visibility, the choices were assigned chats only (chosen), assigned plus unassigned team chats, and assigned plus previously replied chats.

For availability, the server stores an `offline_until` time and works out the status when it is needed. The alternative, timed jobs that flip the available flag, can drift if a job is missed.

## Delivery

One pull request for all changes.

## Not included

Notifications, sound, per-user unread state, voice notes and video.

## Tests

- An agent cannot list, open, reply to or download media from a chat that is unassigned or assigned to someone else.
- Access ends when a chat is reassigned.
- Owners and admins keep full access.
- Counts respect workspace and visibility isolation, and stay correct above 50 chats.
- Routing skips agents who are offline or outside their hours, including at the start and end of a shift.
- Go offline expires correctly for the next shift, a chosen time and a time outside hours.
- Only owners and admins can change working hours, within their own workspace.
- The agent limit holds for direct API calls and parallel requests, and is separate for each workspace.
- A batch with a failed email sends the others and reports the failure.
- Migration and rollback are documented.
- Browser specs that rely on agents seeing other chats are updated.
- `docs/local-mvp.md` and `docs/openapi.yaml` are updated.
