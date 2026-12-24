# Template experience: showing, creating and using templates

Date: 2026-12-24. Status: waiting for approval. No code has been written.

Replaces the list, starting screen, form layout and inbox picker described in `2026-12-23-template-builder-design.md`. Its limits, failure cases, deletion rules and delivery to Meta still apply.

## Why

The owner is not happy with how templates look today and wants creating and using them to be better than in competing products. Today people fill in a five-section form, meet `{{order_number}}`, and use a pop-up in the inbox that hides the conversation.

## Goals

- See any template exactly as a customer will, on every screen size.
- Create a good template without writing from nothing or seeing `{{ }}`.
- Send a template without losing sight of the conversation.

## Non-goals

AI writing, editing a template after it was sent to Meta, campaigns, carousels, saving order numbers or dates against a customer, and a bottom menu bar on mobile.

## Would make this a failure

- A half-filled template or a sample value reaches a customer.
- A template can be created that the inbox cannot send.
- Something the current builder can do is lost.

## Approaches

All were compared as working browser pages. Copies are in `template-experience-mockups/`; those pages also contain the options that were not chosen.

| Part | Chosen | Not chosen, and why |
|---|---|---|
| Templates screen | Names on the left, one phone on the right | A phone in every card: disliked. Full message on the left: repeats the phone. |
| Templates on mobile | List, with the message sliding up over it | Full-screen message: disliked. |
| New template | Two questions, then edit on the message | Ready-made list: more to remove by hand. AI: needs a paid service. |
| Use in a chat | Fill it in the reply box | Side panel: covers the chat on mobile. Pop-up: covers it everywhere. |

Editing on the message was turned down on 2026-12-23 because it is the most work. Choosing it now reverses that decision.

## 1. Templates screen

**Left:** template names only, grouped by purpose. A label appears only when a template is not approved. Status filters are coloured and show counts. Each template has a "⋯" menu with Duplicate and Delete. Rejected templates show **Fix** and drafts show **Edit** without opening the menu.

**Right:** one large phone with the selected message. It is a preview only. Above it are "See it as", which changes the customer's name, and a language switch when there is more than one language. There is no Send, Duplicate or Delete here.

| Screen | Layout |
|---|---|
| Desktop | Phone, names in 3 columns |
| Laptop, tablet sideways | Phone, names in 2 columns |
| Tablet upright | Phone, names in 1 column |
| Mobile | Rows of names. The message slides up over the list, with See it as, language, Duplicate, Delete and Fix or Edit. |

**Fix** shows Meta's reason and opens a copy with the wording filled in. The rejected one stays listed until someone deletes it.

## 2. New template

1. **When will you send this?** Moments grouped by purpose. "Start from blank" skips to step 3.
2. **What should it include?** Tick boxes. The message on the phone changes with each tick.
3. **Make it yours.** Click any part of the message and type.

In step 3:

- Words that change for each customer are highlighted and listed, each with a kind such as customer name, order number, date or amount. Select words and press **Make selected words change** to add one. The words selected become the example Meta needs.
- Picture, video, document, title, small print and buttons are added only when wanted.
- Pressing a button on the message opens its settings: reply, website, call or copy code, and its link or number. Links may end in a part that changes.
- Bold, italic, strikethrough and emoji stay available.
- Language is chosen beside the team name.
- Problems appear while typing. **Save draft** always works. **Send to Meta for review** waits until nothing blocks it.

The person types a normal name such as "Order shipped". Relay turns it into the form Meta requires.

## 3. Using a template in a chat

1. Press Templates, or type `/` in an empty reply box, and choose from a searchable list.
2. The message replaces the reply box, with gaps to type into. The customer's name fills itself in.
3. Tab or Enter moves to the next gap. **Send** stays off until every gap is filled, including any file, title, link or coupon gap.

Closing returns to the reply box with any typed reply still there.

**After 24 hours** the reply box is replaced by a short explanation, three suggested templates and See all. Suggestions are the workspace's most-sent approved templates. With no history, the first three approved ones are shown. Private notes stay available.

`/` already opens quick replies, even partway through a message. In an empty reply box the list has two sections: Quick replies and Templates. Partway through a message it shows quick replies only, because a template cannot be mixed with typed text.

## What has to change underneath

| Need | Today | Change |
|---|---|---|
| Group by purpose | Not stored | Save an optional purpose inside the draft's existing `definition` data. No database migration. Templates without one, including those made in WhatsApp Manager, go under Other. |
| Suggest the most-sent | Sent messages already record template name and language | A count limited to the workspace |
| Kinds of changing words | Variables are names made of letters and underscores | Each kind maps to a name. A second word of the same kind gets a different name, because Meta wants each used once. |
| Tick boxes | Starters are whole messages | Rewrite starters as pieces that can be switched on and off |
| Agents see groups | The inbox list has no purpose | Return purpose with it |

Older drafts and templates with numbered variables must keep working, including being opened, copied and sent.

## When things go wrong

| Case | What happens |
|---|---|
| Not connected, or Meta's list fails to load | Drafts stay visible with a clear message, as today |
| No templates yet | An invitation to create the first one |
| The team name has no English letters | Ask for a short English name for Meta |
| Message starts or ends with a changing word | Blocked, with the reason |
| Text pasted from elsewhere | Only plain text is kept |
| The template changed while being filled in | Nothing is sent; choose it again |
| Sending fails or the outcome is unknown | Values stay in place; the existing recovery flow applies |
| The agent opens another chat halfway | Values never carry over to another customer |

## Rules that do not change

Only owners and administrators create, edit and delete. Agents can send. Everything stays inside its workspace. Official Meta Cloud API only, no new paid service, and the local simulator covers every new behaviour. All of it works with a keyboard and a screen reader, including editing on the message.

## Delivery

Each part is useful alone and is merged separately.

1. **Templates screen**, with purpose stored.
2. **Using a template in a chat**, with suggestions after 24 hours.
3. **New template**, with editing on the message. Largest and riskiest, so it comes last. The current form stays until this replaces it.

## Checks

Tests for purpose, suggestions and workspace separation; every limit in the earlier design; typing, pasting, undo and Indian-language keyboards in the message editor; browser journeys on desktop, tablet and mobile. Approval by real Meta stays a separate manual step.

## Calls made for you

- Templates made outside Relay go under Other instead of having their purpose guessed.
- Fix makes a copy, because editing after submission is a non-goal.
- Ready-made wording is in English at first. People can write in any supported language themselves.
- `/` shows quick replies and templates together.
- The side menu stays as it is on mobile.
- Delivery order puts the biggest risk last.
