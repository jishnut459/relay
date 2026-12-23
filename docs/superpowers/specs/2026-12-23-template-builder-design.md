# WhatsApp template builder

Date: 2026-12-23. Status: approved.

## Intent

Creating a WhatsApp template in Relay should work like it does in WATI, and be better where that is cheap. A small business owner should be able to build the messages they use daily (order updates with an invoice, appointment reminders, offers with a button), see exactly what the customer will see, and send them from the inbox.

## Goals

- A full-page builder: form on the left, live phone preview on the right (layout A). On narrow screens the preview sits below the form.
- Categories Utility and Marketing.
- Optional header: text, image, video or document.
- Body with bold, italic, strikethrough, emoji and named variables. Optional footer.
- Buttons: quick reply, website, phone call, copy code.
- Duplicate any template as a new draft. Delete a template.
- A starting screen with a larger starter library.
- Checks before submit that catch common rejection causes.
- Everything that can be created here can be sent from the inbox.

## Non-goals

Carousel, catalog, limited-time offer, location header, authentication templates, voice-call and flow buttons, AI writing, campaigns or bulk send, import and export, editing a template after submission.

## Anti-goals

- A template that Meta approves but the inbox cannot send.
- A customer receiving a sample file or sample value by accident.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. One page with live preview** (chosen) | Closest to WATI, quick for repeat use. A long form for a first-time user. |
| B. Step by step | Gentler at first, more clicks every time. |
| C. Type inside the message bubble | Best looking, most work, weak on phones. |

A was chosen from browser mock-ups.

## Behaviour

### Template list

The current card grid stays, with search and type and status filters. Each card gains **Duplicate** and **Delete**. **New template** opens the starting screen.

### Starting screen

"Start blank" plus our own starter texts, filtered by Orders, Appointments, Payments, Offers, Festivals and Feedback. Choosing one opens the builder filled in. Offers and Festivals start as Marketing.

### Builder

| Part | Limit |
|---|---|
| Name | lowercase letters, digits, underscores |
| Header text | 60 characters, at most one variable |
| Header media | one sample file: PNG or JPEG, MP4, or PDF |
| Body | 1024 characters, 20 variables |
| Footer | 60 characters, no variables |
| Buttons | 10 in total; quick reply up to 10, website up to 2, phone 1, copy code 1 |
| Button label | 40 characters |
| Website URL | 2000 characters, at most one variable, at the end |

Quick replies stay grouped together; the builder orders them, so an invalid mix cannot be made. A note appears when buttons will not show on WhatsApp desktop (four or more, or quick replies mixed with others).

Copy code is offered only for Marketing.

### Checks before submit

A list beside the Submit button. Blocking: missing name or body, a body that starts or ends with a variable, a missing sample, a missing header file, a URL that is not `https`, a limit exceeded. Warning only: promotional words ("offer", "sale", "discount", "% off") in a Utility template, because Meta may move it to Marketing.

**Save draft** always works, however incomplete.

### Sending from the inbox

The picker shows header, body, footer and buttons. The agent fills each variable, including header and URL variables, and the coupon code. For a media header the agent attaches a file each time. If the template was made in Relay, a **Use the sample file** button is offered; it is never preselected.

The timeline shows the sent file, the rendered text and the button labels.

A customer tapping a quick reply shows the button's text in the conversation. Today it would show `[button message]`, because template button replies arrive as type `button`, which is not handled.

### Delete

A confirmation names the template and language and says an approved name cannot be reused for 30 days. Only that language is deleted (by template ID, not by name). A draft that was never submitted is deleted locally with no Meta call.

### Failure cases

| Case | What happens |
|---|---|
| `META_APP_ID` not set | Media headers are disabled with a reason. Everything else works. |
| Sample upload to Meta fails | The draft is kept, nothing is submitted, the error is shown. |
| Meta rejects | Reason shown on the card; duplicate and resubmit. |
| Meta assigns a different category | Meta's category is shown. |
| Delete fails or times out | The template stays listed with the error; delete can be retried. |
| Header file too large or wrong type | Refused at upload with the allowed types and size. |
| Send with uncertain outcome | Existing reconciliation flow. |
| Template changed since the picker opened | Existing "choose again" behaviour; the version covers header and buttons too. |
| Template made in WhatsApp Manager with an unsupported part | Listed, marked not sendable, as today. |

Only owners and administrators create and delete. Everything stays scoped to the workspace, including header files.

## Constraints

- Official Cloud API only. Local simulator must cover every new behaviour.
- Sample files go to Meta through the Resumable Upload API (`POST /{app-id}/uploads`), which needs `META_APP_ID` and a token from that app.
- Current uploads allow PNG, JPEG and PDF up to 5 MiB. MP4 is added, up to 16 MiB.
- Templates already approved, drafts already saved and messages already queued keep working.

## Delivery

1. Builder page, starting screen and starters, Utility and Marketing, text header, footer, buttons, checks, inbox sending of these, quick-reply handling.
2. Image, video and document headers: upload, submit, preview, send.
3. Duplicate and delete.

## Verification

Tests for each limit and failure case, tenant isolation for drafts and header files, a browser journey on the simulator per delivery. Live Meta acceptance stays a separate manual step.

## Calls made without you

- Named variables only for new templates; positional ones still send.
- Video capped at 16 MiB and stored like other uploads.
- No preselected sample file at send time.
- Meta's own Template Library is left for a later round; our starters come first.

## To confirm while building

- The send format for the copy-code button and Meta's send-time media size limits were not on the pages read.
- Meta's components page is the source for the limits above: <https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/components>
