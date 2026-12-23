# Team performance top tiles

**Intent:** tiles that show what needs action and whether the team is improving. Chosen mockup: set A.

**Tiles** (all follow the team filter)
1. Waiting for a reply now: open chats, assigned or not, whose last message is from the customer. Subtitle: longest wait. Amber when above zero.
2. Median first reply: team-wide, compared with the previous period of the same length.
3. Resolved: compared with the previous period.
4. Missed replies: assignments that moved on or closed with no reply.

No comparison is shown when the previous period starts before reporting began.

**Also:** the "Unanswered" column becomes "Missed replies". An assignment still waiting is no longer counted there; it shows under "Waiting for a reply now".

**API:** `GET reports/agent-performance` gains `team`: `waiting`, `longest_wait_seconds`, `first_reply_seconds`, `previous_first_reply_seconds`, `resolved`, `previous_resolved`. No migration.

**Approaches:** (A) act now and speed, chosen. (B) existing data only: quicker, no trend. (C) customer demand: less actionable.
