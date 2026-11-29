# Track U: UI

Owns how the console looks and feels, so tracks A–D only assemble pages.

**Owns:** `packages/ui/`, `apps/web/app/(console)/layout.tsx`, the home overview, agent setup screens, settings, sign-in, the gallery.

## Tasks

1. Carry on from the Phase 0 UI step: theme tokens (pastel green, square corners, 1px outlines, mono for data), shell, kit.
2. Add components when tracks ask, with gallery entries and screenshot tests.
3. Home overview: live calls, callbacks due, compliance flags, today's numbers.
4. Agent setup screens: create from template, link existing, capability toggles, install checklist.
5. Consistency pass on every track's pages before Phase 2: spacing, empty, loading and error states, keyboard access.

## Tests

- Playwright screenshot tests for every kit component and shell state.
- Accessibility checks (axe) on every page.
