# Compact chat thread

**Intent:** show many more messages in the same height. Chosen mockup: option A, grouped.

**Design**
- Consecutive messages in the same direction form a group. The sender shows on the first only (kept for screen readers on the rest). An activity line ends a group.
- 2px between messages in a group, 10px between groups.
- Bubble padding 4px 8px. Time and delivery state sit at the end of the message text.
- A read message shows the double tick without the word. Other states keep their word.
- A private note's "Only your team can see this" moves onto its header line.

**Non-goals:** conversation list, composer, data or API changes.

**Approaches:** (A) grouped, chosen. (B) name on every message: fewer fit. (C) no names: fits most, but notes and customers are harder to tell apart.
