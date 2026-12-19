# LendLoop

Borrow what you need. Lend what you don't.

LendLoop is a neighborhood tool-lending app. Anyone can see the names and categories of tools that are available today. Signed-in neighbors can list tools, request loans, approve or decline requests, and mark returns. Administrators can review loans, remove listings, and mark trusted lenders. Request activity is delivered through signed n8n workflows as clearly labeled mock notifications.

This repository is a production-minded prototype. It is not deployed, and it is not a regulated healthcare system.

## What a reviewer can run

| Check | Command |
| --- | --- |
| Install pinned dependencies | `npm ci` |
| Isolated function tests | `npm test` |
| Lint | `npm run lint` |
| Strict typecheck | `npm run typecheck` |
| Production build | `npm run build` |
| Local app | `npm run dev` then open http://localhost:3000 |

Recorded verification lives in [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md). Security decisions are in [docs/SECURITY.md](docs/SECURITY.md). Architecture is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Operator tasks are in [docs/RUNBOOK.md](docs/RUNBOOK.md). Deployment steps are documented in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) and have not been executed.

## Prerequisites

- Node.js 20.9 or later. Local verification used Node 24.15.0.
- npm with the committed `package-lock.json`.
- A Clerk application and a Convex development deployment. Create these only with authorization.
- Docker Desktop, if you want the local n8n workflows.

Do not commit `.env.local`, `.env.n8n`, Clerk secrets, Convex deploy keys, HMAC secrets, the n8n encryption key, tunnel URLs, or n8n owner credentials.

## First-time setup

1. Install dependencies:

```sh
npm ci
```

2. Copy the example files and fill in real values locally:

```sh
cp .env.example .env.local
cp .env.n8n.example .env.n8n
```

3. Configure Clerk and Convex using the [Convex Clerk integration guide](https://docs.convex.dev/auth/clerk).
   - Put the Clerk publishable key, Clerk secret key, and Convex URL in `.env.local`.
   - Set `CLERK_JWT_ISSUER_DOMAIN` in the Convex deployment environment to the Clerk frontend API URL.
   - Activate the Convex integration in the Clerk dashboard.

4. Generate Convex types and sync functions:

```sh
npx convex dev
```

5. Start the app:

```sh
npm run dev
```

If `NEXT_PUBLIC_CONVEX_URL` is missing, the app shows a configuration error instead of a blank page.

## Using the app

1. Open http://localhost:3000. Signed-out visitors see available tool names and categories only.
2. Sign in. The first successful Convex session creates a default user account.
3. Use **List a tool** to share an item. Names can be up to 80 characters. Descriptions can be up to 500 characters. Do not enter sensitive personal or health information.
4. Another account can open **Browse Tools**, filter by category, and request a tool.
5. The lender uses **Incoming Requests** to approve or decline. The borrower can cancel a pending request in **My Requests**. Either participant can mark an approved loan returned.
6. **View activity** shows mock notification kind, status, and time.

Dates are inclusive UTC calendar dates. A request can span at most 31 days, and the start date must be within the next year. A listing with an approved loan cannot be removed. Removing a listing cancels its pending requests.

Administrators see an **Admin** control after an operator grants the database role. The Admin view lists member account IDs and all loans. Lender IDs appear on Browse Tools only for administrators. Role grants are operator-only.

Authenticated users can create 10 listings and 20 borrowing requests per account per hour. Only successful operations count.

## Accounts, roles, and admin access

There is no separate admin login and no email allow-list. After the intended administrator signs in once, an operator grants the role with the verified Clerk issuer and subject:

```sh
npx convex run operators:setRole '{"issuer":"https://<clerk-frontend-api>","subject":"user_...","operator":"<your-operator-label>","role":"admin"}'
```

Use the same mutation with `"role":"user"` to revoke admin. See [docs/RUNBOOK.md](docs/RUNBOOK.md). The operator label is stored for audit, but it is not independently authenticated. Correlate it with Convex or Clerk operator access records.

Trusted lender is a separate flag from admin. Administrators mark it in the Admin view.

## Tests

`npm test` runs Vitest against an isolated Convex test backend. The tests cover listing validation, public projections, ownership, admin checks, loan transitions, date bounds, competing approvals in the test backend, HMAC signing, replay protection, reminder uniqueness, and webhook path filtering.

These tests do not write to the development deployment. They also do not prove real multi-client races on the hosted Convex deployment.

## n8n mock notifications

LendLoop uses self-hosted n8n 3.6.8 for two workflows:

- Request notifications, triggered by a signed Convex webhook.
- Daily overdue reminders, scheduled for 09:00 UTC, with a manual trigger for demos.

Notifications are mock records in Convex plus a structured Convex log line. No email, SMS, or Slack provider is configured.

### Start n8n

Generate independent local secrets:

```sh
openssl rand -hex 32   # N8N_ENCRYPTION_KEY
openssl rand -base64 32
```

Use one base64 value for `CONVEX_TO_N8N_SECRET` and a different base64 value for `N8N_TO_CONVEX_SECRET`. Set non-secret key IDs such as `convex-v1` and `n8n-v1`. Set `CONVEX_SITE_URL` to `https://<deployment>.convex.site`. Keep `N8N_ENCRYPTION_KEY` stable.

```sh
docker compose --env-file .env.n8n up -d
```

The editor is bound to http://127.0.0.1:5678. Create the local owner account and keep those credentials private. Do not publish port 5678. Stop with `docker compose --env-file .env.n8n stop`. Avoid deleting the `n8n_data` volume unless you intend to reset n8n.

Compose enables Node `crypto` in Code nodes and lets those trusted local workflows read signing environment variables. That is acceptable only because the editor stays on localhost and the owner account is trusted.

### Convex automation environment

Set these on the Convex deployment, never in `NEXT_PUBLIC_` variables:

- `CONVEX_TO_N8N_KEY_ID` and `CONVEX_TO_N8N_SECRET`
- `N8N_TO_CONVEX_KEY_ID` and `N8N_TO_CONVEX_SECRET`
- optional `N8N_TO_CONVEX_PREVIOUS_KEY_ID` and `N8N_TO_CONVEX_PREVIOUS_SECRET` during rotation
- `CONVEX_TO_N8N_WEBHOOK_URL=https://<public-host>/webhook/lendloop-events`
- `AUTOMATION_DISPATCH_ENABLED=true`

The two directional secrets must differ. Hosted Convex cannot call `localhost`, so the webhook URL must be a public HTTPS address.

### Import and activate workflows

```sh
docker cp n8n/workflows/request-notifications.json lendloop-n8n-1:/tmp/request-notifications.json
docker cp n8n/workflows/daily-reminders.json lendloop-n8n-1:/tmp/daily-reminders.json
docker compose --env-file .env.n8n exec -T n8n n8n import:workflow --input=/tmp/request-notifications.json
docker compose --env-file .env.n8n exec -T n8n n8n import:workflow --input=/tmp/daily-reminders.json
docker compose --env-file .env.n8n exec -T n8n n8n list:workflow
docker compose --env-file .env.n8n exec -T n8n n8n publish:workflow --id=<workflow-id>
docker compose --env-file .env.n8n restart n8n
```

The exports contain no credentials. Imported workflows start inactive. Restart n8n after publishing so the production webhook loads the new version.

### Development tunnel

For local development with hosted Convex, expose only `POST /webhook/lendloop-events`:

```sh
docker compose --env-file .env.n8n --profile tunnel up -d webhook-filter
docker run -d --name lendloop-quick-tunnel --network lendloop_default \
  cloudflare/cloudflared:2026.12.2 tunnel --no-autoupdate --url http://webhook-filter:5688
docker logs lendloop-quick-tunnel
```

Cloudflare Quick Tunnels need no account and are for development only. Copy the generated `https://*.trycloudflare.com` URL into `CONVEX_TO_N8N_WEBHOOK_URL` with path `/webhook/lendloop-events`. Do not commit that URL. Restarting the tunnel usually creates a new URL.

Stop the tunnel with `docker stop lendloop-quick-tunnel && docker rm lendloop-quick-tunnel`. Do not point a tunnel at port 5678.

### Manual demonstration

1. Start the Next.js app, n8n, the path filter, and the tunnel.
2. Sign in as two accounts. Create a listing, request it, then approve, decline, cancel, or return it.
3. Open **View activity**. A successful run shows the notification as `sent`.
4. Trigger reminders without waiting for 09:00 UTC:

```sh
docker compose --env-file .env.n8n exec -T -e N8N_RUNNERS_BROKER_PORT=5680 n8n n8n execute --id=<reminder-workflow-id>
```

A loan is overdue only when it is still `approved` and its inclusive UTC `endDate` is before today. A second run on the same UTC day does not create another reminder for that loan. Overdue dates cannot be created through the normal request form.

## Retry and idempotency

Convex dispatches each event after the lending transaction commits. Delivery is attempted at most three times with exponential backoff starting at 30 seconds. The dispatcher waits 45 seconds for the webhook round trip. n8n waits 30 seconds for each Convex HTTP call. Each retry uses a new timestamp and nonce. Event IDs and reminder `(loan, UTC date)` pairs stay stable.

This is at-least-once processing with idempotent write-back. If n8n records the mock and then crashes before the result write, a later retry can emit the mock path again. The mock table is keyed by operation ID, so the durable mock row is not duplicated.

## Troubleshooting

- Unsigned, tampered, expired, or replayed webhook calls fail closed. The n8n webhook currently returns a generic workflow error rather than a structured 401/409. Convex HTTP routes return 401, 409, or 429.
- If activity stays `pending`, confirm `AUTOMATION_DISPATCH_ENABLED=true`, the tunnel URL, published workflows, matching secrets, and that n8n was restarted after the last import.
- If the public tunnel URL opens the n8n editor, stop it. Only the path filter should be tunneled.
- `n8n execute` may warn that Python is unavailable. The workflows use JavaScript Code nodes only.
- The production build uses webpack because Turbopack could not bind a worker port in the original sandbox.

## Known limitations

- Quick Tunnels are temporary and unauthenticated at the network edge. Authenticity depends on HMAC verification.
- n8n Code nodes can read process secrets, so the editor must remain local and owner-only.
- There is no dedicated n8n error workflow. Terminal failure is stored on the Convex event or reminder.
- Mock delivery is not a real messaging channel.
- Admin member lists show Convex account IDs, not names or emails.
- Dates are UTC throughout.
- Anonymous and failed-attempt rate limiting still need an edge or platform control.
- ESLint 9.39.5 reports that it is unsupported.
- The public list hides unavailable tools after pagination. The UI keeps loading until it has a full page or the list is exhausted.
- Production healthcare use would need a real provider, private networking, secret rotation, retained audit logs, access reviews, and a separate privacy assessment.

## Repository contents

- `app/` and `components/`: Next.js App Router UI
- `convex/`: schema, authorization, lending, and signed automation endpoints
- `n8n/workflows/`: sanitized workflow exports
- `compose.yaml`: local n8n and webhook path filter
- `tests/`: isolated automated tests
- `docs/`: architecture, security, plan, runbook, and deployment notes
