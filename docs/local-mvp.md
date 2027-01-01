# Run the local support MVP

No paid services, Meta credentials or real outbound messages are needed.
Start the app as described in [local development](local-development.md).

The left sidebar contains Team Inbox, Campaigns, Contacts and Automations. Automations is a planned feature; workflow editing and bot replies are not available in this local MVP.
Campaigns and Contacts currently show availability pages for planned features;
customer details remain available inside Team Inbox. Workspace settings and
connection setup are accessible at the bottom of the sidebar. On desktop the
sidebar is a fixed rail with a label under each icon. On upright tablets it shows
icons only. Phones have a bar at the bottom instead, with Inbox, Contacts,
Automations and **More**, which holds the remaining pages.
The top-right controls show WhatsApp connection status, workspace updates, inbox
help, settings and your avatar. Open the avatar menu to **Sign out**.
The top bar spans the page with the Relay logo on the left. Workspace switching
and creation are available in **Workspace settings**.
Dropdowns and navigation tooltips use Relay?s shared Base UI components,
with neutral light surfaces, keyboard navigation and visible focus.
Team Inbox fills the area below the header with a WATI-inspired layout. Wide
screens have a WhatsApp-only filter panel, a compact chat list, the conversation
and collapsible contact-info, attributes, tags and private-note sections. Use
**Search chats** to open search, and the **All**, **Open**, **Unread** and **Closed**
tabs, each with a count, to change the view. The **Team Inbox** menu item shows
unread messages in your chats and unassigned ones. Assignment filters remain available on smaller screens,
where **Contact details** opens the customer sections. Lists and history scroll
independently. Customer messages appear on the left and team replies appear on the right with
delivery status. Inset amber cards identify private notes in the same timeline.
Chats are ordered by the latest inbound or outbound message, including replies
and historical bot messages. Opening a chat, assignment, tags, status changes, private notes
and delivery receipts do not move it. Row previews and timestamps use the same
latest message. Pagination follows that message order and stays tenant scoped.
Choose **Reply** or **Private note** above the editor. Each mode keeps its own
text and attachment draft. Open **Message templates** from the composer toolbar.
On phones, Team Inbox uses the full page width. Opening a chat hides the top bar
and the bottom bar until you go back to the list.
Inbox dialogs keep their heading, close button and primary actions visible on
short screens. Their fields and history scroll independently, with room for focus
outlines. Quick-response close controls align with the modal title; sort, search
and Create sit in a separate toolbar below it.
New messages follow the bottom only while you are already reading the latest
messages. Reading older history or loading an earlier page preserves your place;
**Jump to latest** returns to the newest message. A pinned thread stays at its
latest message when the viewport or composer changes size.
The active chat has a compact header with customer actions, **Manage assignment**,
the actual remaining 24-hour reply window, an **Open/Closed** status selector,
more actions/history and a contact-panel toggle. The timer is capped at 24 hours;
an expired or missing inbound timestamp shows **Expired**. Backend rules remain
authoritative. Assignment and tag controls retain their existing permissions.
The reply box follows the reference with a borderless field. Type `/` at the start
of a reply or after whitespace to open a WATI-style list directly above the editor.
Continue typing a saved response name or content to filter. Use up/down and Enter
or Tab, or click a row, to replace the slash query with editable response text.
Escape dismisses the list. Selecting a response never sends it. Surrounding text
is preserved; a library-card selection replaces the draft and attachment.
The lightning **Quick replies** button opens the shared response library in the
inbox, with Most Used/name sorting and search. Owners/admins can create, duplicate,
edit and delete responses; agents can use them. The scrollable suggestion list
stays aligned to the composer on desktop and phones. The library uses the shared
sort, search and button controls. The create/edit form supports text
and workspace-owned PNG/JPEG/PDF attachments up to 5 MiB. Video is not supported.
Closing or backing out of a changed quick response keeps an in-memory draft in
that conversation's library. **Resume draft** continues it; **Discard draft**
removes it. Saving clears the draft. Reply and private-note text, attachments and
template parameters are kept separately when switching modes. Drafts clear on
conversation/workspace changes or page reload and never cross those boundaries.
Expired reply windows disable free-form sending and offer approved templates;
private notes stay available. The backend remains authoritative for send policy.
Simulator failures appear in the simulator dialog and retain the entered fields
for retry. Truncated response/assignment text exposes its full value on hover.

These UI changes need no migrations, dependencies or environment updates. Rollback
is an application redeploy; database rows and saved quick responses are unchanged.
Names are unique within a workspace, ignoring case. Most Used counts insertions,
not deliveries. `{{name}}`, `{{phone}}` and `{{operator.first_name}}` are substituted
when inserting; the operator value is the part of the signed-in email before `@`.
Missing/unknown variables produce an error; edit the saved response before using it.
The separate **Message templates** icon opens Meta-approved templates, which remain
required outside the 24-hour customer-service window. Quick replies use the existing
send path and cannot bypass connection, window or uncertain-delivery restrictions.
After the window expires, **Choose a template** opens the searchable inbox picker.
Search by template name or message text, choose a language variant, provide the
required values, and review the whole message before sending. **Use contact name**
fills a matching named field with a saved contact name that the agent can edit.
Closing the picker preserves its inputs and the free-form draft separately for
the current conversation. A new customer message reopens free-form replies.

Owners and admins manage templates under **Workspace settings → WhatsApp templates**.
Choose a starter or start from scratch, save an incomplete draft, and fill in
fictional examples before submitting. The simulator labels review and delivery
and approves drafts immediately. Use a name beginning with
`simulate_rejection_` to practice correcting a rejection with **Duplicate as draft**.
See [WhatsApp template API, acceptance and rollback](whatsapp-templates.md).
The moon icon switches between reply and note;
private-note mode stays yellow and shows a team-only reminder.
The selected chat has a soft full-row highlight. Unread chats show a green
timestamp and numbered badge (capped visually at 99+); opening a chat marks it
read and clears the badge after the server confirms the update.
Assignment, reassignment, unassignment and close/reopen activity appears alongside
messages with its timestamp. New assignment records retain the previous and next
teammate's email and the actor, persist across reloads, and remain tenant scoped.
The timeline loads the latest 100 activity entries independently of routine read
and delivery events. No schema or environment change is needed; rolling back the
app keeps these additive audit records, available through conversation history.
Emails use `support@example.test`; set `SMTP_FROM` before starting Compose to
choose another demo sender. Local capture sends no external email. Real TLS SMTP
configuration is documented in [email setup](live-infrastructure.md#configure-email-delivery).
Migrations run before the API starts. The API starts River workers; the optional
`worker` profile adds another worker process against the same durable queue.
Migration 000011 removes workflow drafts, published versions, execution state and
the conversation handover flag. Rollback recreates empty workflow tables; deleted
workflow data cannot be restored from that migration. Pending bot replies are
marked failed; agent replies and existing message history are preserved. Stop
the API and any optional workers and back up PostgreSQL before upgrading an
existing installation. Then run the migration and deploy the updated API/frontend.
There are no new environment variables; the React Flow dependency is removed.
PostgreSQL persists in the `postgres_data` named volume. All exposed ports bind
to loopback. This Compose configuration explicitly selects local simulation mode.

## Demo journey

Creating a workspace opens **Set up your WhatsApp inbox**. Owners and admins
can resume from **Finish setting up your inbox** in the sidebar or **Start guided
setup** in Workspace settings. Save the business profile and timezone, select
**A new dedicated number**, then connect simulated WhatsApp.
The Business app and other-provider choices save your selection and explain
their current availability; they do not perform migration or Coexistence.
Use **Simulate message** in the walkthrough, then **Open first conversation**
to reply in the existing inbox. Delivery appears in the conversation's setup
banner, which offers an optional teammate invitation after delivery.
Assignment continues through **Manage assignment** in the
conversation after the teammate accepts in a separate browser profile.

The three milestones use independent server evidence. Only `delivered` or
`read` receipts for a human reply after the first inbound in that same
conversation count as a delivered reply. Automated routing fallback replies,
queued, sending, sent, failed,
uncertain and manually confirmed outcomes do not certify delivery. Local
progress always says **Simulated** and never certifies live Meta acceptance.
Profile, number-path choice and message evidence survive refresh, sign-out and
workspace switching. Opening setup or refreshing status never replays a send
or simulated message. Setup evidence is owner/admin-only; agents retain their
existing team and conversation permissions.

Real connections show a WhatsApp contact link only when Meta supplies a
routable display number. A phone number ID is never used as a contact number.
Previously connected accounts without this display number can check their
number in WhatsApp Manager or reconnect through the existing advanced manual
setup. Administrator configuration remains in the settings diagnostics. Use the
[live WhatsApp walkthrough](meta-setup.md#live-acceptance-still-required) for
staging and see the [recorded live results](meta-setup.md#live-acceptance-results)
for issue #111.

Migration **000012_onboarding** adds `connections.display_phone` and message
connection-mode/phone attribution, plus an index for the first-message query.
The path is additive data in the existing workspace profile. Historical
unattributed messages remain readable but do not certify setup progress; no
backfill guesses whether an old message was simulated. No dependencies or
environment variables change. Before upgrade, stop API/optional workers and
back up PostgreSQL, apply migrations, then deploy the new API/frontend. To
roll back, stop API/workers, run `docker compose run --rm migrate down 1`, and
deploy the previous application. Message history survives; the attribution
and saved display number are removed. The older app ignores `connection_path`.

1. Create an account: enter your email, select **Verify email** in Mailpit and set a password (at least 8 characters with an uppercase letter, a lowercase letter and a number, and no character three times in a row), then create a workspace.
2. Open Workspace settings, save a business profile/timezone, and connect simulated WhatsApp.
   Expand **Prepare a real WhatsApp connection** to review the credential-free
   account/service checklist. Local mode keeps real credentials disabled; no
   Meta request is sent when viewing the checklist.
3. Invite an agent. Open the invitation in Mailpit. Set a password, or sign in, using the
   invited address in another browser session, then accept the single-use link.
   Use a separate browser profile or an incognito window for the agent: ordinary
   tabs share login cookies. Login/logout refreshes other tabs so their identity
   and permissions stay current; save drafts before changing accounts.
4. Open Team Inbox and Simulate message. Use the same customer phone for replies.
   The optional **Customer attachment** field accepts PNG/JPEG/PDF up to 5 MiB.
   Attach an invoice to exercise durable inbound attachment processing and download
   it from the resulting customer bubble. No provider credentials are involved.
5. Assign the conversation to the second agent, or use automatic assignment.
   The agent can reply, attach PNG/JPEG/PDF files, add private notes/tags, and
   close/reopen the conversation. Delivery progresses through the fake adapter.
6. Try `[retry]` in an agent reply: its first attempt fails, then retries.
   `[fail]` produces a visible terminal failure. A new reply is a new send.
   `[fail:131026]` fails with that Meta code, so the message shows its reason.
   `[payment]` acts as if Meta refused the message for a payment problem. Owners and
   admins see a banner on every screen and get one email in Mailpit. Agents see the
   reason on the message. Select **I've fixed it**, or send an approved template, to
   end the alert.
7. Select **order_update (en_US)** in the approved-template menu. Enter a customer
   name in value 1 and an order ID in value 2. Review the rendered preview, then
   send. The local adapter tracks delivery without contacting Meta. Real mode
   lists supported approved templates from the connected WABA instead of demo data.
8. Send `[uncertain]` in a local agent reply to simulate a lost provider response.
   The message becomes **Delivery uncertain** and further replies are blocked.
   Add a private note while checking, then open **Resolve delivery**, select the
   verified outcome and confirm the check. A recorded "not sent" outcome allows
   a new reply. This control is local-only and never sends through Meta.

Each workspace has its own membership, conversations, media and connection.
Workspace selection persists locally; onboarding profile and connection persist
on the server. Agents can participate in conversations and change their availability;
only owners/admins can invite people or change business settings/connections.

The selected thread stays current even when it leaves the active status/assignment
filter. Its details are fetched independently of the list. Late responses from an
older selection, filter or workspace are ignored, including history pagination and
attachment uploads. Switching threads clears the previous draft; an older send
completion does not erase the new thread's draft. Backend errors remain visible
with a retry action.
Business hours are Monday–Friday, 09:00–17:00 in the saved IANA timezone.

## Development and verification

See [local development](local-development.md) to run the app. With PostgreSQL running:

```sh
cd backend
# Use a PostgreSQL account allowed to create disposable databases:
TEST_DATABASE_URL=postgres://whatsapp:localdev_only_change_me@localhost:5432/whatsapp?sslmode=disable go test ./...
go vet ./...
cd ../frontend
npm test
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
npm run test:e2e
```

On PowerShell set `$env:TEST_DATABASE_URL='postgres://…'` before `go test`.
Each integration test creates a uniquely named database, applies migrations,
checks rollback/reapply and drops only that test database. Unit runs without
`TEST_DATABASE_URL` explicitly skip PostgreSQL integration tests.

`E2E_URL` and `MAILPIT_URL` override browser-test endpoints. The browser test creates
unique local accounts and a workspace; it does not require seed credentials.
It checks two-agent replies, media, tags, notes, retry/failure states, mobile
navigation, shared-tab session changes, and password reset through Mailpit.
`node scripts/openapi.mjs` regenerates the API contract, then validate using
`npx @redocly/cli@1.27.0 lint docs/openapi.yaml`.

Dependency updates must update package.json/package-lock.json together, run `npm ci`
on a clean install and the Linux Docker build, and pass all checks. Commit go.mod
and go.sum together. A PostCSS override retains a patched version under Next 15.

## Agent performance

Workspace owners and admins can open **Reports**, titled **Team performance**.
The default period includes today and the previous six calendar days in the
workspace timezone; **Today**, **30 days** and **Custom** change it. The live open count uses current assignments. Historical
metrics use the conversation team recorded when each event happened.

First-reply samples belong to assignments started in the selected period. The
timer begins at assignment or the first later customer message before the
reply. An assignment that moved on or closed without an accepted reply by the end of the
period appears under **Missed replies**; one still waiting does not. Close credit goes to the closer. For conversations
already open when reporting starts, the first post-deployment close counts as a
resolution, with unknown elapsed time and unknown prior reply status.

A focused chat samples activity every 15 seconds while the teammate has
used it in the past minute. The server credits consecutive samples from one
stream per workspace member and drops gaps and unobserved partial intervals.
Samples contain the conversation and stream identifiers and a sequence number.
The app discards interaction contents.

Migration `000115_agent_performance` starts event collection and adds the
reporting tables and message attribution. It requires no environment changes.
Stop the API and any standalone workers before rolling back. The down migration
removes the report history, activity data and sender attribution. Reapplying the
migration starts a fresh reporting window.

## Recovery

`docker compose restart api` restarts the embedded workers. Accepted webhook events,
outbound messages and River jobs remain in PostgreSQL. River retries
transient provider failures with bounded backoff (four send attempts); terminal
failures stay visible. Event jobs have eight attempts and River records their errors.
Use `docker compose logs api` and inspect `river_job` for discarded events. Fix the
cause before re-enqueueing; do not delete accepted webhook events to bypass dedup.

`docker compose down` stops the stack while preserving data. To undo application
schema changes, stop API/workers, back up the database, then run
`docker compose run --rm migrate down 1`. Reapply with `docker compose run --rm migrate up`.
Migration 000004 removes MVP data on rollback. River manages its own migration
history; it must be migrated separately with the matching River version if needed.
Never roll back while workers are running.

The queue and application persistence cannot guarantee exactly-once external Meta
sends. Live sends persist intent before the external request and stop automatic
resending after an unknown outcome. Matching signed callbacks or an audited human
confirmation resolve uncertainty. Local ordinary sends use deterministic provider
IDs; `[uncertain]` exercises the manual path. Live acceptance must still verify
actual callback correlation, timeout behavior and recipient checks.


## User Management and agent invitations

Owners and administrators open **Workspace settings > User Management**. The
**Users** tab lists members, roles, teams, working hours and status, and shows how
many of the 10 agent places are used. **Add users** takes one or many rows of name
and email, or rows pasted from a spreadsheet, with one role and team choice.
Agents get working hours (Monday to Saturday, 09:00 to 18:00 by default), either
the same for everyone or per person, or **Always available**. Each person gets a
single-use invitation valid for 48 hours. **Pending invitations** shows expiry and
supports Resend and Revoke. Resend replaces the old link after email succeeds;
email failure preserves the previous link. Duplicate members and outstanding
invitations are rejected.

A workspace holds at most 10 agents. Active agents and unexpired agent
invitations both count. Owners and administrators do not. A workspace that
already has more keeps them but cannot add agents.

The invitation email identifies the workspace and invited email address. Opening
its link shows the workspace name and prefills the invited email. A new teammate
creates a password; an existing teammate chooses **Already have an account? Sign
in**. After signing in with the invited email, **Accept invitation** joins and
selects that workspace and opens Team Inbox. No new workspace or WhatsApp
connection is needed. Used, revoked and expired links fail visibly; ask an admin
to resend. A signed-in user with a different email must sign out first. In local
Compose, invitation emails are captured at http://localhost:8025.

Use the **Teams** tab to create or rename a team. Assign users to one or more
teams through Add users or Edit user. Teams decide who can be given a chat: the
Default team's agents can take any chat, other agents only their teams' chats.
**Agents see only chats assigned to them.** Owners and administrators see every
chat. Team Inbox's **Manage assignment** includes an **Assign team** selector.
Moving a chat to a different team clears its assignee unless another eligible
agent is supplied.

Each person can **Go offline** from the account menu, until their next shift or
until a chosen date and time. Someone without shifts (always available) must
choose a date and time; the API rejects the request otherwise. New chats skip anyone who is offline or outside
their working hours; their open chats stay with them. Nobody can be online
outside their working hours.

Names, roles, teams and working hours can be edited after joining. Removing a user revokes
only that workspace membership and unassigns their conversations; it preserves
their account and other workspaces. Owners cannot be edited or removed, and users
cannot remove themselves. Access restrictions apply on the server to list pages,
direct conversation URLs, history, replies, notes, delivery resolution and media.
Attachments cannot be copied from an inaccessible thread into another chat.
Changes to invitations, membership and teams are audited without storing link
tokens in the audit. The local incoming-message simulator is owner/admin-only.

Migration **000010_user_management** adds names, teams, team membership, invitation
metadata, attachment ownership and conversation visibility checks. Existing users
are placed in their workspace's default team, preserving their current access.
Existing duplicate invitations for one email are reduced to the latest link.
There are no new environment variables or dependencies. Team access is available
in the local MVP without subscription limits; the connected WhatsApp number is
still workspace-wide.

Rollback requires stopping the API, deploying the previous application and
rolling back migration 000010 before restarting. It drops team routing,
memberships, names and assigned-only settings; the previous application restores
workspace-wide visibility. Existing messages, users and workspaces survive, but
team/access configuration is not recovered by reapplying the migration. Back up
the database before any rollback that needs to preserve that configuration.

Automated coverage includes disposable PostgreSQL invitation lifecycle, SMTP
failure/rollback, owner protection, role changes, team isolation, direct resource
access and attachment reuse tests. The browser journey in
`frontend/e2e/user-management.spec.ts` covers team creation, inviting, invited
signup/acceptance, access editing, mobile dialogs, resend, revoke and removal.
The flow is based on WATI's official [invitation guide](https://support.wati.io/en/articles/11462456-how-to-invite-your-team-members-to-wati)
and [chat visibility guide](https://support.wati.io/en/articles/11865694-how-to-manage-chat-visibility-to-restrict-access-to-assigned-conversations).

### Upgrading to availability and assigned-only visibility

Migration `000120_agent_availability` adds working hours and offline status.
`000121_agent_visibility` limits agents to their assigned chats. Stop the API and
workers, back up the database, run `docker compose run --rm migrate up`, then
start the new version. Existing agents get the default hours, so set each agent's
real hours afterwards, and they stop seeing unassigned chats. Team working hours
and **Skip away teammates** are no longer used.

To roll back, stop the API and workers, run `docker compose run --rm migrate down 1`
twice while schema version 121 is current, and deploy the previous application.
This loses working hours and offline times and restores team-wide visibility.

## Automatic inbound routing

Workspace owners and admins can open **Workspace settings → User Management → Teams → Routing**. Pick the policy for the team that already owns a conversation, or use the default team's policy for chats with no team. A team that never saved settings uses **Round robin** with a one-hour timeout; saved settings are not changed. Manual assignment and the inbox **Auto assign** button still work in every mode.

- **Team queue** keeps inbound chats unassigned in the team. Only owners and admins see them until they assign them, and the no-agent reply is sent when none of them is available. **Round robin** uses teammate UUID order and remembers its position. **Least open chats** counts open assignments across the workspace and breaks ties by teammate UUID.
- Individual routing requires membership in the selected team and workspace. **Include owners and admins** admits those roles if they belong to the team; a team with no agents uses them anyway. Only agents who are available receive chats. A capacity of zero is unlimited.
- Each person has their own working hours in the workspace timezone, with UTC as fallback. The start is inclusive and the end is exclusive.
- A new inbound message triggers routing on a new chat or when reopening a closed one. You can retain the previous assignee if they still qualify. An optional no-agent reply is sent once per open cycle when no eligible teammate is available with capacity. The reply follows the existing free-form WhatsApp messaging window.
- A sweep runs every minute. A customer message left unanswered for the timeout passes to the next eligible teammate, for first replies and follow-ups, in repeating rounds. With nobody else eligible the chat stays where it is. A chat stays with an assignee who is offline or off shift, and the timer restarts when their shift begins. A private note or the automatic message is not a reply.
- The sweep also hands out unassigned waiting chats, oldest first, to the previous agent if eligible and otherwise the least busy.
- A manual assignment or unassignment holds until the customer writes again. Closed chats, and assigned chats whose 24-hour reply window has closed, are not moved. Unassigned chats are still handed out for up to seven days.
- For owners and administrators the inbox opens on **Mine**. The same menu shows **Unassigned** and **Everyone**, a notice counts open unassigned chats, and waiting chats show how long the customer has waited.

### Migration and rollback

Migration `000116_inbound_routing` adds per-team settings and rotation cursors, per-conversation timeout state, and an index for open assignment counts. Apply it before starting the updated API and worker. It requires no new service or environment variable.

To roll back, stop the API and any separate worker that runs River jobs. With the workers stopped, remove pending routing jobs using `DELETE FROM river_job WHERE kind IN ('support_routing_timeout','support_routing_sweep');`. Run the migration tool with `down 1` when schema version 116 is current, then restart the prior API and worker. This removes routing settings, cursors, attempts, and the new index. Existing conversations, assignments, messages, audit history, and already-queued sends are preserved.
