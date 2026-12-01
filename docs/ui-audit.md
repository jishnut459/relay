# Relay UI and UX audit

This baseline compares the existing application with the [UI and UX guidelines](ui-design.md)
and the [onboarding rulebook](onboarding-ux-rulebook.md). It combines source review
with Chromium checks in the local simulator at 390 px and 1440 px. The audit
used synthetic data and covered sign-in, onboarding, the inbox and composer,
team settings and the routing dialog, and agent performance. Browser findings
apply to the sampled screens and viewport sizes. This is a design audit of the
application before the fixes tracked in [#120](https://github.com/jishnut459/whatsapp-saas/issues/120).

## Shared foundations

| Finding | Evidence | Expected treatment |
| --- | --- | --- |
| **Keyboard focus varies by surface, and sign-in focus can disappear in forced colors.** | With forced colors active, the focused password field matched `:focus-visible` and computed to no outline and no shadow. Shared inputs use a shadow ring after removing the native outline. The inbox adds a separate solid outline through a container rule. [Shared input](../frontend/components/ui/input.tsx#L10) · [Inbox focus rule](../frontend/app/globals.css#L1670) | Use one visible focus treatment for shared controls, with a solid outline that survives forced colors. Check each surface for clipping and contrast. |
| **The font depends on the device.** | Sign-in rendered in Segoe UI Semibold in Chromium on Windows. The CSS names Inter first and the root layout supplies no Inter font. [Font stack](../frontend/app/globals.css#L41) · [Root layout](../frontend/app/layout.tsx) | Load Inter once and use the fallback stack only when needed. |
| **Standard controls render below the agreed heights.** | The default button and input are 36 px. On a 390 px screen, sign-in inputs and submit were 36 px, and **Forgot password?** was 32 px. Desktop report filters also measured 36 px. [Button sizes](../frontend/components/ui/button.tsx#L22) · [Input size](../frontend/components/ui/input.tsx#L10) · [Sign-in actions](../frontend/app/page.tsx#L790) | Use 40 px for standard desktop controls and 44 px for touch. Keep compact variants for dense desktop work. |
| **Padding and typography vary between screens with the same hierarchy.** | At 390 px the sign-in form uses 24 px side padding and the signed-in workspace uses 12 px. The default workspace content uses 28 px on desktop. Sign-in has a 30 px title, while onboarding and Reports use 20 px. [Auth form](../frontend/app/page.tsx#L710) · [Workspace padding](../frontend/app/globals.css#L264) · [Mobile workspace padding](../frontend/app/globals.css#L1476) · [Report title](../frontend/components/agent-performance.tsx#L139) | Apply the page gutter and heading scale through the shared shell. Retain deliberate density differences inside the inbox and tables. |

## Screen-specific findings

| Area | Issue and evidence | Expected treatment |
| --- | --- | --- |
| **Routing dialog** | Pressing Escape returned focus to `BODY` instead of the **Routing** button. The dialog opens from a separate button, and the dialog component does not explicitly restore focus to it. On mobile the close focus ring also overlaps the description, and **Save routing** was about 36 px high. [Opener](../frontend/components/user-management.tsx#L439) · [Routing dialog](../frontend/components/team-routing.tsx#L111) · [Shared dialog close control](../frontend/components/ui/dialog.tsx#L70) | Restore focus on Escape, cancel and successful save. Reserve a clear header area for the close control and give the footer action a touch-sized target. |
| **Inbox toolbar and composer** | At 390 px, **Manage assignment** measured 28 × 28 px and **Back to conversations** measured 32 × 32 px. Composer buttons had 44 px targets with **0 px** between them. The message editor was 13 px with 0 px internal padding, and message metadata was 11 px. [Header sizing](../frontend/app/globals.css#L609) · [Composer text](../frontend/app/globals.css#L701) · [Mobile action row](../frontend/app/globals.css#L1729) · [Metadata](../frontend/app/globals.css#L1645) | Enlarge frequent touch targets, keep an 8 px gap between actions, and use 16 px editor text with predictable inset. Keep timestamps at the metadata size. |
| **Team and user settings** | The **Routing / Edit** group measured a 4 px CSS gap on desktop. User-row Edit and Remove also use a 4 px gap in source. **Users / Teams** exposes no selected or pressed state even though it changes the visible panel. [View controls](../frontend/components/user-management.tsx#L177) · [User actions](../frontend/components/user-management.tsx#L287) · [Team actions](../frontend/components/user-management.tsx#L439) | Use the shared action-group spacing and expose the current view using tab semantics or a pressed state appropriate to the control. |
| **Onboarding** | On a 390 × 770 screen with business setup and inbound complete, **Open first conversation** was roughly 1,775 px from the top. Three milestone cards, completed business details and the number form precede it. Delivery guidance asks the owner to return to setup after replying. [Setup order and status](../frontend/components/onboarding.tsx#L136) · [Inbox handoff](../frontend/components/onboarding.tsx#L319) | Show the active task first, summarize previous steps, and surface delivery in the thread. |
| **Agent performance** | At 390 px, **Team** and **Apply filters** share a row, then **Refresh report** wraps alone. Labels are 4 px from fields, controls measure 36 px, and the wide metrics table requires horizontal scrolling within its container. On refresh, the report and search controls disappear until the request resolves because the request clears the loaded data. [Filter layout](../frontend/components/agent-performance.tsx#L144) · [Refresh state](../frontend/components/agent-performance.tsx#L106) · [Metrics container](../frontend/components/agent-performance.tsx#L234) | Keep filters and actions in clear groups, preserve the last report during refresh with a visible loading state, and give phone users a clear way to reach metrics beyond the first columns. |
| **Motion settings** | Shared buttons use `transition-all`, and dialogs apply zoom and fade animations with no reduced-motion override in those components. This finding comes from source review. [Button transitions](../frontend/components/ui/button.tsx#L7) · [Dialog transitions](../frontend/components/ui/dialog.tsx#L64) | Limit transitions to the properties that need them. Honor the operating system’s reduced-motion preference in the shared primitives. |

## Suggested repair order

1. **Shared primitives and tokens.** Fix keyboard focus, forced colors and
   dialog focus restoration. Load Inter and standardize control heights, action
   gaps and workspace gutters.
2. **First-use screens.** Apply the primitives to sign-in and redesign onboarding
   around its next action. Verify the mobile journey from sign-in through the
   first delivered reply.
3. **Dense workspaces.** Address mobile inbox controls, settings actions and
   report filter layout. Verify keyboard and touch use with long content and
   loading or failure states.
