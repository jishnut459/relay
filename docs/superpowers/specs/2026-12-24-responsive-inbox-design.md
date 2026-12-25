# Responsive Team Inbox

Status: approved 2026-12-24

## Intent

Relay is comfortable only at laptop width and above. Teams should be able to answer customers comfortably from a phone or tablet too. Team Inbox goes first and sets the navigation and panel pattern for the other pages.

## Goals

- On a phone, messages get most of the screen, including with the keyboard open.
- On a tablet, switching chats takes one tap.
- Leaving a chat never loses unsent text or an attachment.
- Touch controls are at least 44 px, except the emoji picker's category buttons, which are 44 px high but about 30 px wide. Text fields use 16 px text and list text is at least 12 px.

## Not in scope

- Redesigning the content of Contacts, Automations, Reports, Settings, onboarding or sign-in. Phones do get the new bottom bar on the main pages.
- A native app, offline use, push notifications, swipe gestures, backend changes or new dependencies.
- Visual changes at 1280 px and above, apart from the ones listed under "Desktop changes".

## Layouts

| Range | Navigation | List and chat | Contact details |
|---|---|---|---|
| Phone: up to 720 px wide, or a touch screen up to 500 px tall and 1000 px wide | Bottom bar | One at a time | Full-screen sheet |
| Upright tablet: 721–1000 px | 64 px icon rail | 270 px list beside chat | 340 px panel sliding in from the right |
| Small laptop: 1001–1279 px | Labelled rail, as today | 280 px list beside chat, as today | 340 px panel sliding in from the right |
| Desktop: 1280 px and up | As today | As today | Column, as today |

The height rule keeps a phone held sideways on the phone layout. It applies only to touch screens, so a short desktop window is unaffected. The width cap stops a sideways tablet from switching layout when its keyboard opens. The device's shorter side must also be at most 500 px, so a small tablet's keyboard does not switch it either. The icon rail applies to every page at tablet width, so navigation does not change size between pages.

## Desktop changes

Everything else at 1280 px and above looks as it did.

- The list marks a chat with an unsent reply as "Draft".
- When the open chat becomes unavailable, the list says "This chat is no longer available to you."
- Changing page scrolls to the top.
- The assignment menus no longer dim while a change is saved, which kept dropping the keyboard focus. If opened meanwhile, they dim their options and show "Saving…".
- In forced colours, the open chat, the current page and Send are outlined.

## Phone navigation

- The bar has Inbox, Contacts, Automations and More, with the unread count on Inbox.
- More opens a sheet with Campaigns, Reports and Settings. Agents do not see Reports, as today. More is highlighted when one of its pages is open.
- The bar and the Relay top bar are hidden while a chat is open.
- The bar replaces the drawer on all pages. During WhatsApp setup it stays available, because the drawer is today's way out of setup.

## Phone chat

- **Header, one row:** Back, customer name with reply time left, Resolve or Reopen, More.
- Tapping the name opens contact details. More holds assignment, contact details and conversation history.
- **Composer:** Reply and Private note stay visible above one row with "+", the text box and Send. The text box grows with the text, then scrolls.
- Held sideways with the keyboard open, Reply, Private note, "+", the text box and Send share one row. Two rows would leave about 24 px for messages.
- "+" opens attachment, templates, quick replies and emoji. Typing `/` still suggests quick replies.
- The expired reply window, disconnected and uncertain-delivery messages stay visible above the text box.
- The chat resizes for the keyboard and respects the notch and home indicator.

## Behaviour changes

1. **Drafts.** Each chat keeps its reply, private note, attachments and selected mode while the user moves between chats and Relay pages. The list marks a chat with an unsent reply as "Draft". Drafts stay in memory only: a reload, sign-out or workspace change clears them. Customer text is not saved on the device.
2. **Device Back.** Where list and chat show one at a time, Back closes an open sheet first, then the chat, then leaves Relay as before. The on-screen Back arrow follows the same path. If the chat was closed another way, Back must not reopen it.
3. **Return key on touch keyboards adds a new line.** Today it sends, and phone keyboards have no practical Shift+Enter. The Send button sends. Physical keyboards are unchanged: Enter sends and Shift+Enter adds a line.
4. **Resizing or rotating** keeps the open chat, its draft and the reading position.

## Approaches

- **Phone navigation:** (A) bottom bar, chosen: main pages are one tap away and unread chats stay visible. (B) Today's drawer: less work, but navigation is hidden and takes two taps.
- **Upright tablet:** (A) side by side, chosen: one tap to switch chats. (B) One at a time: a wider chat, but two taps to switch.
- **How to build it:** adapt the existing inbox with shared width ranges, chosen. A separate mobile inbox would duplicate message and sending logic, and the two would drift apart.

## Failure and edge cases

- A failed send keeps the draft. A reply that finishes sending after the user has left the chat clears only that chat's draft.
- An upload that finishes after leaving a chat attaches to the chat where it began.
- If a chat becomes unavailable, for example after reassignment, the phone returns to the list and shows a short explanation.
- Long names shorten before they push Resolve or More off screen, down to 320 px.

## Builder's calls

- Reuse the existing dialog for sheets and side panels, so focus, Escape and focus return keep working.
- Reuse `ContactDetails`, `useInboxScroll` and `/preview/inbox`.
- Replace the overlapping inbox rules in `globals.css` rather than adding another layer.
- Update the layout rules in `docs/ui-design.md`.

## Delivery

Three pull requests, all referencing one new GitHub issue:

1. Drafts, device Back and the Return key.
2. Tablet panes, contact panel, icon rail and bottom bar.
3. Phone header, composer, keyboard and safe areas.

There are no data or environment changes. Each pull request can be reverted, newest first.

## Acceptance

- No sideways scrolling at 320, 390, 768, 820, 1024, 1180, 1280 and 1440 px, or at 844 × 390.
- Automated tests cover each behaviour change, the failure cases, and owner and agent navigation.
- Screenshots at 1280 and 1440 px match those taken before the work, apart from the changes listed under "Desktop changes".
- Keyboard-only use, 200% zoom and long names are checked.
- Sending a reply and a private note is checked on a real iPhone and Android phone on staging, with the keyboard open. The issue stays open until this is done.
