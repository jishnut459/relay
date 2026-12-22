# Automatic assignment by default, and a simpler Team Inbox

## Intent
A new chat should land with an agent without anyone watching a queue, and should
not stall if that agent does not answer. Agents mostly look only at their own chats.

## Goals
- Round robin is the default routing mode.
- An unanswered chat moves on after 1 hour of working time.
- Unassigned chats are handed out automatically.
- The inbox shows "Mine" first, and never hides waiting unassigned chats.

## Non-goals
- No change to channel support. Instagram and Facebook come later.
- No owner-defined agent ranking.

## Approaches
Inbox: (A) remove the side column, one assignee dropdown; (B) slimmer column;
(C) Mine / Unassigned / All tabs. Chosen: **A, defaulting to Mine**.

Timers: (1) extend the current one-job-per-chat timeout; (2) one periodic sweep
that checks every waiting chat. Builder's choice. The behaviour below must hold.

## Assignment rules
- New or reopened chat, inside working hours: round robin among available agents.
- Outside working hours, or nobody eligible: unassigned. The automatic message
  stays off unless the owner sets one.
- Assigned agent has not replied 1 hour after the customer's message: pass to the
  next agent. This applies to the first reply **and to follow-ups**.
- Everyone tried: start another round, until someone replies.
- No other eligible agent: the chat stays with the current one.
- Working hours end: assigned chats stay put and timers pause. The 1 hour starts
  again when hours resume.
- Unassigned chats, once hours start or an agent becomes available: oldest waiting
  first, to the previous agent if eligible, otherwise to the least busy.
- A reply to the customer stops the timer. A private note or automatic message
  does not.
- A manual assignment stops the timer. The customer's next unanswered message
  starts it again. A chat someone unassigns by hand stays unassigned until the
  customer writes again.
- Rotation stops when the 24-hour reply window closes, because a free reply is no
  longer possible. (My call.)
- Closed chats never rotate.

## Defaults and setup
- Mode: round robin. Timeout: 1 hour. Skip away agents: yes. Chat limit: none.
- Guided setup asks for working hours, prefilled Monday to Saturday, 9:00 to
  18:00, in the workspace timezone.
- A team with no working hours set counts as always open, as today.
- Teams where the owner saved routing settings are not changed.

## Confirmed
- Owners and admins receive chats only when the team has no agents.
- The new default applies to existing workspaces that never saved settings.

## Team Inbox
- Remove the side column, including the Channel block.
- Header: title and one dropdown: Mine (default), Unassigned, Everyone.
- Status chips stay: Open, Unread, Closed, All.
- "N unassigned" notice above the list when open unassigned chats exist and the
  view is Mine. Clicking it shows Unassigned.
- Chats waiting for our reply show how long they have waited.

## Constraints and testing
Tenant isolation as today. No schema migration. Go tests run against a local
PostgreSQL and the browser tests against a local API, frontend and mail stand-in;
CI repeats both with the Compose stack, then the behaviour is checked on staging.
