# We wrap Sarvam agents and set them up through Sarvam's MCP server

Sarvam stays the agent runtime. Our Agent is a Sarvam agent plus the capabilities switched on for it. Sarvam's REST API has no endpoints for agent configuration, so the console creates and edits agents through Sarvam's MCP server: a supervisor connects once with OAuth, and the console keeps the token and refreshes it. Rebuilding Sarvam's agent builder was rejected.

## Consequences

- The console writes only the fields it owns, so manual edits made in Sarvam survive.
- Knowledge base, tests and experiments stay in Sarvam, behind an "Open in Sarvam" link.
- If Sarvam's sign-in rejects our redirect URLs, fall back to copy-paste setup steps.
