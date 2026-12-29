# Creating a template the way WhatsApp Manager does

## Why
Owners found the two questions, typing on the phone and "Make selected words change" confusing. People who already use WhatsApp Manager should recognise Relay's editor.

## What was decided
- Choose a ready-made template first, or start from blank. No questions.
- Fields on one side and a phone that is a preview only.
- Variables are visible as `{{1}}` or `{{customer_name}}`. Both are allowed, not mixed, as at Meta. There is no field for the kind of variable, and no limit of Relay's own.
- Every variable needs a sample before submitting. A draft can be saved without.
- Problems appear only on Submit, all at once, each under its field. Required fields have an asterisk.
- Colours follow Relay.
- Location headers are added. WhatsApp call buttons, form buttons and login codes are not.

## Approaches
1. Keep the questions and simplify them. Rejected: still two steps before the message.
2. A screen of Relay's own for writing. Rejected by the owner.
3. **Chosen:** Meta's layout with Relay's ready-made templates in front.

## Left to the build
- The template of a location header holds no place, so an optional usual place is kept in the draft for the team. Meta does not receive it with the template.
- Inbox gaps for numbered variables show the sample as a placeholder, because a number does not say what to type.
- Not included: notices when Meta changes a status, and resubmitting a rejected template in place.
