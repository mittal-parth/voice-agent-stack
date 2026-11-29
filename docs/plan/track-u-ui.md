# Track U: UI

Owns how the console looks and feels, so tracks A–D only assemble pages.

**Owns:** `packages/ui/`, `apps/web/app/(console)/layout.tsx`, the home overview, agent setup screens, settings, sign-in, the gallery.

## Tasks

1. Carry on from the Phase 0 UI step: theme tokens (pastel green, shadcn component radii, subtle 1px borders, mono for data), shell, kit.
2. Add components when tracks ask, with gallery entries and screenshot tests.
3. Home overview: live calls, callbacks due, compliance flags, today's numbers.
4. Agent setup screens: create from template, link existing, capability toggles, install checklist.
5. Consistency pass on every track's pages before Phase 2: spacing, empty, loading and error states, keyboard access.

## Design handoff

Use the shadcn dashboard and authentication examples supplied in the design chat as the component and layout references. Start with a neutral workspace, a single labelled sidebar, a compact line of daily totals and a live call queue beside the selected transcript. Use pale sage for selected items, dark pine for emphasis and labelled amber states for overdue work. Use one recurring collectible postage stamp per agent across the overview, callback queue, compliance inbox and agent setup. Preserve the cream paper, perforations, engraved illustration, bilingual lettering and denomination. In the approved overview, Reminders has the green fern, Follow-up the blue relay tower and Support the terracotta telephone. Keep the agent name visible beside its stamp.

On desktop, split sign-in into equal panels. Use the postal sign-in concept as the visual reference: a pale sage brand panel with the wordmark and one large engraved listening-station stamp. Centre a narrow sign-in block on the white half with the heading “Sign in to your workspace” and the action “Continue with Google”. On mobile, bring the wordmark, heading and action into one column. Email and password fields appear only in development.

Use simple outline icons for controls. The records, timestamps and counts in the mocks are illustrative.

| Screen | Implementation reference |
| --- | --- |
| [Sign-in](ui-mocks/signin.png) | Keep the Google action on the white half of the desktop split. |
| [Overview](ui-mocks/overview.png) | Keep the selected call, its transcript and the listening action visible together. |
| [Callbacks](ui-mocks/callbacks.png) | Group by date. Show the caller’s original words beside the confirmed slot and time zone. |
| [Compliance](ui-mocks/compliance.png) | Put the flagged transcript excerpt beside the recorded outcome, with evidence export in reach. |
| [Agents](ui-mocks/agents.png) | Show the agent’s stamp, capability toggles and installation status together. |

### Live call controls

Keep the agent stamp in the call header through every state. Keep the header and supervisor control panel in fixed positions as the transcript grows. Use one primary audio action in that panel and omit the duplicate Listen control shown in the takeover mock.

1. [Listening](ui-mocks/listening.png). Show that the supervisor’s mic is off and the caller hears the agent. Offer **Take over call**.
2. [Supervisor speaking](ui-mocks/takeover.png). Once takeover succeeds, show **Your mic is live** and identify the muted agent. Timestamp the takeover in the transcript, label the supervisor’s turns **You**, and offer **Hand back to Reminders** using the actual agent name.
3. [Hand-back and resumed listening](ui-mocks/handback.png). Show **Returning to Reminders…** while the bridge reconnects the agent. Once the bridge confirms the agent has rejoined, mark the resume time, show the context passed and return to listening with the supervisor mic off. See the [bridge plan](track-d-bridge.md) for the call flow.

## Tests

- Playwright screenshot tests for every kit component and shell state.
- Accessibility checks (axe) on every page.
