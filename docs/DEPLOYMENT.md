# Deployment notes

Deployment has not been performed. Do not provision paid resources, production Clerk or Convex projects, or a public n8n host without explicit approval.

These notes describe a future production-style deployment. They are not a claim that the current prototype is production-ready.

## What would be deployed

- Next.js app, for example on a Node host that can run `npm ci` and `npm run build`
- Convex production deployment with Clerk authentication
- Privately hosted n8n, not a public editor and not a Quick Tunnel
- The two sanitized workflows in `n8n/workflows/`

## Required configuration

Frontend, never committed:

- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`
- `CLERK_SECRET_KEY`
- `NEXT_PUBLIC_CONVEX_URL`

Convex:

- `CLERK_JWT_ISSUER_DOMAIN`
- directional HMAC key IDs and secrets
- `CONVEX_TO_N8N_WEBHOOK_URL`
- `AUTOMATION_DISPATCH_ENABLED=true` only after the webhook path is verified

n8n:

- persistent `N8N_ENCRYPTION_KEY`
- matching directional secrets
- `CONVEX_SITE_URL`
- execution payload retention disabled unless a reviewed audit need exists

Use distinct development and production secrets.

## Suggested sequence after approval

1. Create production Clerk and Convex projects.
2. Configure the Clerk-Convex integration and production frontend environment.
3. Deploy Convex functions and confirm anonymous public listing still returns only name and category.
4. Host n8n on a private network. Publish only `POST /webhook/lendloop-events` through authenticated HTTPS ingress.
5. Import, publish, and restart the workflows.
6. Grant the first administrator with `operators:setRole`.
7. Run one request notification and one reminder check.
8. Confirm unsigned webhook and Convex HTTP calls fail closed.

## Production gaps

A real deployment would still need a real notification provider with idempotency keys, private networking, secret rotation, retained audit logs, anonymous edge rate limits, backup and restore drills, monitoring, and a privacy review. Mock notifications and a development Quick Tunnel are not production delivery.
