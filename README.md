# LendLoop

Borrow what you need. Lend what you don't.

LendLoop provides a development authentication integration, the core tool-lending flows, and signed n8n mock notifications. See [the implementation plan](docs/IMPLEMENTATION_PLAN.md) for verification results and remaining limitations.

## Prerequisites and setup

Use Node.js 20.9 or later (the local install used Node 24.15.0). Install the pinned dependencies with `npm ci`. Obtain authorization before creating any external project. Configure a Clerk application and a Convex development deployment following the [Convex Clerk integration guide](https://docs.convex.dev/auth/clerk). Copy `.env.example` to `.env.local` and fill in the Clerk keys and Convex URL. Set `CLERK_JWT_ISSUER_DOMAIN` in the Convex deployment environment to the Clerk frontend API URL, activate the Convex integration in Clerk, and run `npx convex dev` to synchronize functions and generate the required `convex/_generated` files. Never commit credentials. The CLI requires a configured deployment for code generation.

Run `npm run dev` to start locally, `npm run lint`, `npm run typecheck`, and `npm run build` for checks. Real development sign-in, sign-out, Convex identity verification and a temporary administrator grant and revocation have been checked. Do not use this draft in production. The operator role mutation requires a separately controlled audit record and a verified authenticated operator procedure before use.

## Current development verification

The Convex development sync and official code generation succeeded. Real sign-in and sign-out were confirmed, and anonymous access to the protected `users:me` query was rejected. A clean `npm ci`, lint, typecheck, and `npm run build` passed. The build uses webpack because Turbopack could not bind its worker port in this sandbox, even after an elevated retry. The installed ESLint 9 release reports that it is unsupported; plan a supported upgrade and compatibility verification. See the implementation plan for details.

## Development role administration

Role changes are possible only via an authenticated deployment operator invoking the internal `operators:setRole` mutation with the exact issuer and subject of an already provisioned user, the target `role` (`admin` or `user`), and an `operator` label. Use Convex's deployment-restricted CLI or dashboard tooling; never make the function public. The mutation records the target, old and new roles, time and operator-supplied label atomically. The label is not independently authenticated: correlate it with provider access records and maintain an access-controlled operator audit. Do not place identity details or credentials in shared logs or shell history. Verify the intended target and resulting role before use. The development test account was restored to `user` after bootstrap verification.

## Using the lending app

Run `npm run dev`, open <http://localhost:3000>, and sign in. List a tool from the header; another signed-in account can request it from Browse Tools. Lenders decide requests in Incoming Requests. Borrowers can cancel pending requests in My Requests, and either participant can mark an approved loan returned. Listings with an approved loan cannot be removed; removing a listing cancels its pending requests and preserves history. Dates are inclusive UTC calendar dates, up to 31 days long, and the start must be within the next year. Each tool is limited to 100 combined pending and approved requests.

Administrators see the Admin control after an operator grants their database role. The Admin view displays account IDs for trusted-lender management and all loans; an administrator can remove listings in Browse Tools. Browse shows lender IDs only to administrators so they can match a listing to an account. Role grants remain operator-only. Use `npm test` for isolated Convex function tests; they use a test backend and do not create data in the development deployment.

Authenticated creation is limited to 10 listings and 20 borrowing requests per account per fixed hour; only committed operations count. Anonymous edge protection and limits on rejected attempts remain production work. The production build uses webpack because Turbopack worker port binding failed in the sandbox. The existing unsupported ESLint 9 version remains a maintenance item.

Each request transition writes a durable automation event. After dispatch is enabled, Convex sends that event to n8n, n8n records a clearly labeled mock notification, and participants can open **View activity** on My Requests or Incoming Requests. Activity shows only kind, status and time.

Security review details, abuse-control limitations, and the healthcare-context note are in [SECURITY.md](docs/SECURITY.md).

## n8n automation setup

LendLoop uses self-hosted n8n 3.6.8 for two workflows:

- Request notifications, triggered by a signed Convex webhook.
- Daily overdue reminders, scheduled for 09:00 UTC, with a manual trigger for demos.

Notifications are mock records in Convex plus a structured Convex log line. No email, SMS or Slack provider is configured.

### Docker and n8n

Install Docker Desktop and wait until the engine is running. Copy `.env.n8n.example` to `.env.n8n`. Generate independent values locally:

```sh
openssl rand -hex 32   # N8N_ENCRYPTION_KEY
openssl rand -base64 32
```

Use one base64 value for `CONVEX_TO_N8N_SECRET` and a different base64 value for `N8N_TO_CONVEX_SECRET`. Set non-secret key IDs such as `convex-v1` and `n8n-v1`. Set `CONVEX_SITE_URL` to the deployment `https://<deployment>.convex.site` URL. Do not commit `.env.n8n`. Keep `N8N_ENCRYPTION_KEY` stable; losing it makes stored n8n credentials unreadable.

Start n8n:

```sh
docker compose --env-file .env.n8n up -d
```

The editor is bound to <http://127.0.0.1:5678>. Create the local owner account and keep those credentials private. Local HTTP uses `N8N_SECURE_COOKIE=false`; do not publish port 5678. Stop with `docker compose --env-file .env.n8n stop`. Avoid deleting the `n8n_data` volume unless you intend to reset n8n.

Compose also enables Node `crypto` in Code nodes and allows those trusted local workflows to read the signing environment variables. That is acceptable only because the editor stays on localhost and the owner account is trusted.

### Convex environment

Set these on the Convex development deployment, never in `NEXT_PUBLIC_` variables:

- `CONVEX_TO_N8N_KEY_ID` and `CONVEX_TO_N8N_SECRET`
- `N8N_TO_CONVEX_KEY_ID` and `N8N_TO_CONVEX_SECRET`
- optional `N8N_TO_CONVEX_PREVIOUS_KEY_ID` and `N8N_TO_CONVEX_PREVIOUS_SECRET` during rotation
- `CONVEX_TO_N8N_WEBHOOK_URL=https://<public-host>/webhook/lendloop-events`
- `AUTOMATION_DISPATCH_ENABLED=true`

The two directional secrets must differ. Hosted Convex cannot call `localhost`, so the webhook URL must be a public HTTPS address.

### Workflow import, credentials and activation

Import the sanitized exports:

```sh
docker compose --env-file .env.n8n exec -T n8n n8n import:workflow --input=/tmp/request-notifications.json
```

Copy files into the container first with `docker cp`, for example:

```sh
docker cp n8n/workflows/request-notifications.json lendloop-n8n-1:/tmp/request-notifications.json
docker cp n8n/workflows/daily-reminders.json lendloop-n8n-1:/tmp/daily-reminders.json
docker compose --env-file .env.n8n exec -T n8n n8n import:workflow --input=/tmp/request-notifications.json
docker compose --env-file .env.n8n exec -T n8n n8n import:workflow --input=/tmp/daily-reminders.json
docker compose --env-file .env.n8n exec -T n8n n8n list:workflow
```

The exports contain no credentials. Signing secrets come from the n8n container environment. After import, publish/activate each workflow:

```sh
docker compose --env-file .env.n8n exec -T n8n n8n publish:workflow --id=<workflow-id>
```

Imported workflows start inactive. Confirm both appear as active before testing. If you reimport or republish, restart n8n so the production webhook loads the new version:

```sh
docker compose --env-file .env.n8n restart n8n
```

### Webhook connectivity

For local development with hosted Convex, expose only `POST /webhook/lendloop-events`:

```sh
docker compose --env-file .env.n8n --profile tunnel up -d webhook-filter
docker run -d --name lendloop-quick-tunnel --network lendloop_default \
  cloudflare/cloudflared:2026.12.2 tunnel --no-autoupdate --url http://webhook-filter:5688
docker logs lendloop-quick-tunnel
```

Cloudflare Quick Tunnels need no account and are for development only. Copy the generated `https://*.trycloudflare.com` URL into `CONVEX_TO_N8N_WEBHOOK_URL` with path `/webhook/lendloop-events`. Do not commit that URL. The path filter forwards only that POST route and rejects the editor, REST API, test webhooks, other methods and oversized bodies.

Stop the tunnel with `docker stop lendloop-quick-tunnel && docker rm lendloop-quick-tunnel`. Restarting the tunnel usually creates a new URL; update Convex afterward. Do not point a tunnel at port 5678.

### Manual demonstration

1. Start the Next.js app, n8n, the path filter and the tunnel.
2. Sign in as two accounts. Create a listing, request it, then approve, decline, cancel or return it.
3. Open **View activity** on the loan. A successful run shows the notification as `sent`.
4. Trigger reminders without waiting for 09:00 UTC: in the n8n editor open **LendLoop daily overdue reminders** and use **Manual test**, or run:

```sh
docker compose --env-file .env.n8n exec -T -e N8N_RUNNERS_BROKER_PORT=5680 n8n n8n execute --id=<reminder-workflow-id>
```

A loan is overdue only when it is still `approved` and its inclusive UTC `endDate` is before today. Returned loans are excluded. A second run on the same UTC day does not create another reminder for that loan.

Overdue dates cannot be created through the normal request form, because start dates cannot be in the past. Use existing overdue loans, or wait until an approved loan's end date has passed.

### Retry and idempotency

Convex dispatches each event after the lending transaction commits. Delivery is attempted at most three times with exponential backoff starting at 30 seconds. The webhook waits for n8n to claim the event, write the mock record and store the result, so the dispatcher timeout is 45 seconds. Each retry uses a new timestamp and nonce. Event IDs and reminder `(loan, UTC date)` pairs stay stable, so a completed notification is not processed twice. Failed events become `failed` and remain visible in activity.

This is at-least-once processing with idempotent write-back. It is not exactly-once delivery. If n8n records the mock and then crashes before the result write, a later retry can emit the mock path again; the mock table is keyed by operation ID, so the durable mock row is not duplicated.

### Troubleshooting

- Unsigned, tampered, expired or replayed webhook calls fail closed. The n8n webhook currently returns a generic workflow error rather than a structured 401/409. Convex HTTP routes return 401, 409 or 429.
- If activity stays `pending`, confirm `AUTOMATION_DISPATCH_ENABLED=true`, the tunnel URL, published workflows, matching secrets, and that n8n was restarted after the last import.
- A 15-second abort in tunnel logs means the dispatcher timed out before n8n finished. Current code waits 45 seconds.
- If the public tunnel URL opens the n8n editor, stop it. Only the path filter should be tunneled.
- `n8n execute` may warn that Python is unavailable. The workflows use JavaScript Code nodes only.

### Security and privacy

Directional HMAC-SHA256 signs version, key ID, timestamp, nonce, method, path and exact body bytes. Secrets stay in Convex environment variables and the local n8n environment. Workflow exports and Git must not contain those secrets, the encryption key, the tunnel URL or owner credentials. Mock logs include only operation ID, opaque recipient ID and type. Execution success/error payloads are not saved in n8n.

### Known limitations

Quick Tunnels are temporary and unauthenticated at the network edge; authenticity depends on HMAC verification. n8n Code nodes can read process secrets, so the editor must remain local and owner-only. There is no dedicated n8n error workflow; terminal failure is stored on the Convex event or reminder. Mock delivery is not a real messaging channel. UTC dates are used throughout. Production healthcare use would need a real provider with idempotency keys, private networking instead of a public tunnel, secret rotation, retained audit logs, access reviews, and a separate privacy assessment. This prototype is not a regulated healthcare system.
