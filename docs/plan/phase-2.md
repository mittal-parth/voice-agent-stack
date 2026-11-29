# Phase 2: integration and demo

Starts when tracks A–D and U have merged.

## Tasks

1. End-to-end flows across tracks: a callback passes the gate, the auditor reads takeover segments, keypad consent appears in the evidence record.
2. Per-language metrics: task success, wrong-language switches, drop-off.
3. Add Kannada to the demo agent; add Kannada sets to the evals.
4. Seed data for the demo: NBFC borrowers, a mix of DND and out-of-window contacts.
5. Deploy: Vercel for the web app, AWS for the bridge, `pg_cron` pointing at production.
6. Demo run-through on real phones, following the six steps in `voice-agent-ops-brief.md`. Fix whatever breaks.

## Done when

The full demo runs twice in a row on real phones with no manual fixes.
