# Phase 2: integration and demo

Starts when tracks A–D and U have merged.

## Tasks

1. End-to-end flows across tracks: a callback passes the gate, the auditor reads takeover segments, keypad consent appears in the evidence record.
2. Per-language metrics: task success, wrong-language switches, drop-off.
3. Add Kannada to the demo agent; add Kannada sets to the evals.
4. Seed data for the demo: NBFC borrowers, a mix of DND and out-of-window contacts.
5. Deploy the web app to Vercel and point `pg_cron` at production.
6. Deploy the Python bridge worker as a separate long-running service on AWS. Configure its secrets, restart behavior, and logs. Verify it can claim and complete a job in a test environment. Coordinate the production worker startup with enabling bridged Call now on Vercel, then verify one hosted phone call produces one call record.
7. Run through the demo on real phones, following the six steps in `voice-agent-ops-brief.md`. Fix whatever breaks.

## Done when

The full demo runs twice in a row on real phones with no manual fixes.
