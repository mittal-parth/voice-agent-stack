# Next.js is the only backend, and its routes stay thin

API routes, webhooks and tool endpoints live in the Next.js app, but each route only parses the request, calls one function from `packages/*` and returns the result. A separate backend service (Hono) was rejected: one deploy keeps development fast. Keeping all logic in packages means it can be tested without HTTP, and a later move to a separate service would only change the routes.
