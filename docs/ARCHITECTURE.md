# LendLoop architecture

Status: core lending, focused security controls, signed n8n mock automation, the Phase 6 audit, and Phase 7 handoff docs are implemented for local development. Deployment has not been performed. Scope is a small modular monolith, not an attempt at a full lending marketplace. Product and security decisions are shared with [SECURITY.md](SECURITY.md); execution and traceability are in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Operator steps are in [RUNBOOK.md](RUNBOOK.md); undeployed production notes are in [DEPLOYMENT.md](DEPLOYMENT.md).

## System and responsibilities

```mermaid
flowchart LR
  U[Browser] --> N[Next.js App Router + Tailwind]
  U --> C[Clerk authentication]
  N --> V[Convex queries, mutations and actions]
  C -. verified session JWT .-> V
  V --> D[(Convex database)]
  V -->|signed event| W[n8n request workflow]
  W --> M[Minimal mock notification log]
  S[n8n daily schedule] -->|signed requests| H[Convex HTTP actions]
  H --> D
  S --> M
  W -->|signed receipt| H
```

Next.js owns presentation and Clerk integration. Convex owns authorization, validation, state, indexed reads, transactionally durable event records, scheduling and protected automation endpoints. n8n orchestrates a request-event workflow and a daily reminder workflow; it emits explicitly mock notifications, not real messages. Docker Compose runs n8n with persistent storage for development. Clerk supplies verified identity, never application authorization from client claims. Only minimal data moves between systems.

Use Clerk's documented Convex integration and provider ordering. Convex's `ctx.auth.getUserIdentity()` provides verified identity; map its issuer and subject to a server-owned user row. A signed-in `ensureCurrentUser` mutation creates only the caller's default user profile. It cannot set role or trust. Every protected Convex operation independently checks identity and database role/ownership. Admin status is a database field provisioned by a trusted operator, not Clerk editable metadata. UI hiding is not authorization. Anonymous list query explicitly returns only `{name, category}` for currently available, non-deleted listings, with bounded pagination. Signed-in queries use separate, intentionally shaped projections.

## Proposed layout

```text
app/                 App Router pages and layout
components/          shared accessible UI
lib/                 UI helpers and validation shared where safe
convex/              schema, domain functions, auth helpers, HTTP routes, internal automation
convex/_generated/   Convex generated artifacts as prescribed by CLI
tests/               unit, integration and authorization tests
n8n/workflows/       two sanitized workflow JSON exports
docs/               architecture, security, implementation plan
compose.yaml        local n8n and persistent volume
.env.example        names and non-secret placeholders
README.md           setup, manual configuration, commands and tradeoffs
```

Use stable compatible versions selected and verified during Phase 2, lock versions, and record the Node runtime requirement. No speculative dependency pins are asserted here.

## Data model and indexes

All IDs below are Convex IDs unless stated otherwise. Creation timestamps are available from Convex; add explicit UTC millisecond timestamps for domain events. Set finite input lengths, reasonable request duration and bounded page sizes in the implementation. Indexes are non-unique: enforce any uniqueness with indexed reads and writes in the same mutation.

| Table | Key fields | Indexes / purpose |
| --- | --- | --- |
| `users` | issuer, subject, role `user/admin`, trustedLender boolean | `(issuer, subject)` identity lookup; provision/revoke role only through operator-controlled deployment tooling |
| `tools` | ownerId, name, category, condition, description, deletedAt optional, bookingVersion | `(ownerId)`, `(deletedAt, category)`; bookingVersion provides a shared transaction contention point for approvals/returns/deletion |
| `loans` | toolId, lenderId, borrowerId, startDate, endDate, status `pending/approved/declined/cancelled/returned`, updatedAt, returnedAt optional | `(toolId, status, startDate)`, `(borrowerId, status)`, `(lenderId, status)`, `(status, endDate)`; admin paginated list |
| `automationEvents` | eventId, type, loanId, recipientId, status, attempts, nextAttemptAt, leaseUntil, lastErrorCode, timestamps | `(eventId)`, `(status, nextAttemptAt)`; outbox and delivery state |
| `reminders` | loanId, reminderDate, status `claimed/sent/failed`, claimToken, leaseUntil, attempts, timestamps | `(loanId, reminderDate)`, `(status, leaseUntil)`; one durable reminder per loan per UTC day |
| `webhookNonces` | direction/keyId, nonce, expiresAt | `(direction, keyId, nonce)`, `(expiresAt)`; atomic replay check and bounded cleanup |

All status and role values are validated enums. Deletion is soft: hide from browsing immediately and preserve loan integrity. Disallow deleting a tool with an approved, not-yet-returned loan; atomically cancel its pending requests and create events, subject to bounded work. If pending count exceeds safe transaction limits, reject deletion with an actionable error and document limits; do not silently strand requests. Admin may remove any listing under the same integrity rules. Trusted status belongs to the lender user, not client input.

## Availability, dates and state transitions

A request uses inclusive calendar dates `YYYY-MM-DD` in the single configured application timezone UTC. Validate real dates, start >= today at creation, end >= start, and a bounded duration. Adjacent inclusive ranges overlap if `existing.startDate <= requested.endDate && requested.startDate <= existing.endDate`. A tool is unavailable today if an approved, unreturned loan covers today **or is overdue**; returned loans do not block future dates. Prevent approvals if any approved unreturned loan overlaps, and also block future approval while an earlier approved loan is overdue and unreturned (physical availability cannot be guaranteed). A returned loan ceases to block, including for early returns. A current or past requested start is rechecked at approval; no retroactive approvals. Public list reports only tools available today, while signed-in browsing shows status and optionally filtered category. Date-dependent views must refresh at UTC midnight; do not rely on passive time advancing to invalidate a reactive query.

The approval mutation checks owner, pending state, tool active, dates and all relevant approved loans, then updates both the loan and `tools.bookingVersion` in the same transaction. Competing approvals touch the same tool document, so Convex optimistic concurrency retries or rejects the conflicting transaction; retry rechecks availability. Never check overlap in an action followed by a separate write. Bound query work: enforce a per-tool cap on open requests/approved reservations and reject with a visible error at the cap; never treat a truncated conflict scan as safe. Tool updates affecting booking and deletion use the same contention point.

```mermaid
stateDiagram-v2
  [*] --> pending: borrower creates
  pending --> approved: owner approves, no conflict
  pending --> declined: owner declines
  pending --> cancelled: borrower cancels or tool removed
  approved --> returned: owner or borrower confirms return
```

A loan row represents the request and subsequent loan; `approved` is a reservation until its start and an active/overdue loan thereafter, derived from UTC date, not another mutable status. Only borrower creates/cancels their pending request; lender approves/declines; either party marks approved loan returned. Users cannot borrow their own tools. Repeated transition requests return a clear conflict or idempotent success only when explicitly designed; no arbitrary status updates. Competing pending requests can coexist and must be declined manually if no longer approvable. No transition out of declined/cancelled/returned. Each created or changed state atomically writes a notification event: creation to lender; approval/decline to borrower; borrower cancellation to lender; removal cancellation and return to the other party. For an admin removal, cancellation targets each borrower. Recipient IDs are opaque internal identifiers; no email or name is needed for the mock channel.

## Automation, protocol and failure behavior

```mermaid
sequenceDiagram
 participant B as Browser
 participant C as Convex
 participant N as n8n
 B->>C: create request / authorized transition
 C->>C: atomic state + outbox event
 C->>N: signed event (bounded retries)
 N->>N: verify and emit mock notification
 N->>C: signed receipt
 C->>C: idempotent event result
 Note over N,C: Daily: claim overdue reminders, emit mock, write result
```

Use UTF-8 JSON with exact raw body bytes. All service-to-service requests, including read/claim and receipt requests, are signed with distinct directional keys as specified in [SECURITY.md](SECURITY.md). HTTPS is required for non-loopback connections. The notification endpoint accepts only a validated signed event; n8n must acknowledge only after durable deduplication/acceptance. Exact durable n8n inbox implementation is a Phase 5 spike: n8n execution history or in-memory state is not assumed atomic. If n8n cannot safely persist a unique event, use an authenticated Convex internal inbox-claim/complete endpoint before emitting the mock, with stable event ID and a lease. For daily reminders, n8n calls the overdue claim endpoint until it returns no work or a documented run cap, emits mock, then writes the result. Claim selects approved unreturned loans with `endDate < UTC today`; returns a bounded batch and creates or reclaims per-loan/day reminder rows in a mutation. Valid signed calls still require nonce and domain checks.

Proposed endpoints (all request and response limits validated; opaque IDs):

| Caller → endpoint | Body / response | Behavior |
| --- | --- | --- |
| Convex → n8n `POST /webhook/lendloop-events` | `{eventId, type, loanId, recipientId}` → acceptance status | Signed; event types are documented state changes; idempotent durable claim before mock. A 2xx means accepted, not necessarily delivered. |
| n8n → Convex `POST /automation/events/claim` | `{eventId, inboundKeyId, inboundNonce, claimToken}` → claim token/status | Verifies the inbound webhook nonce, then atomically claims a known event; completed duplicates return prior status; active lease returns conflict. |
| n8n → Convex `POST /automation/events/mock` | `{eventId, claimToken}` → identifiers | Writes one durable mock notification keyed by event ID. |
| n8n → Convex `POST /automation/events/result` | `{eventId, claimToken, outcome}` → status | Verify claim; require the mock row before `sent`; idempotently record outcome. |
| n8n → Convex `POST /automation/reminders/claim` | `{cursor, limit, claimToken}` → `{claims, cursor, done}` | Server chooses UTC date; atomic eligibility and uniqueness; bounded batch and lease. |
| n8n → Convex `POST /automation/reminders/mock` | `{reminderId, claimToken}` → identifiers | Rechecks overdue eligibility, then writes one durable mock reminder. |
| n8n → Convex `POST /automation/reminders/result` | `{reminderId, claimToken, outcome}` → status | Atomic, idempotent write-back; stale tokens rejected. |

HTTP responses contain only needed results; TLS protects response transport. HMAC authenticates requests in both directions, not HTTP responses; if response authentication is required outside TLS, define and test it explicitly. Never place secrets or IDs in query strings. Error responses are generic externally; use 400 validation, 401 authentication, 409 replay/conflict, 429 throttling and 5xx temporary failures, without revealing sensitive detail. Re-sign each retry with a fresh nonce and timestamp but preserve event/reminder ID and claim token where applicable.

Outbox rows and scheduled dispatcher creation are committed with transitions; a periodic sweeper recovers expired leases and due events. Explicitly implement at most 3 attempts with exponential backoff, jitter where supported, request timeout and terminal `failed` status; scheduled actions are not automatically retried. Expose redacted operational failure information to an admin or documented operator query. A missed daily run can be manually rerun; it catches still-overdue loans for the current UTC day, not historical daily reminders. Retain and clean nonce and automation records on a documented schedule.

Exactly-once external effects are not generally possible across a crash between emitting a notification and recording completion. Claim and stable IDs prevent concurrent duplicate processing and repeat completed write-backs; the mock log must include its stable idempotency key, and uncertain crash outcomes may produce a duplicate after lease expiry. This is an explicit limitation; a real channel needs provider-supported idempotency or reconciliation before claiming duplicate-free delivery. After the mock emission, report success only after result write-back; persist terminal failure visibly. Recheck eligibility in claim transaction; a return racing after claim may still yield an outdated reminder—minimize this window and document it.

## Configuration and open questions

- User must supply/authorize Clerk and Convex development projects, an operator-selected admin identity, local Docker, n8n setup and a reachable HTTPS webhook ingress from Convex to local n8n (e.g. a user-approved tunnel). No provisioning or deployment in Phase 1.
- Verify pinned n8n version supports receiving *exact* raw bytes, accessing a secret securely and runtime-supported timing-safe verification with chosen execution mode, persistent workflow activation and durable deduplication; test actual import and round trip. Do not weaken signing or assume a Code node can import Node `crypto` or access environment variables. If not supported, select a supported n8n configuration or a minimal local verifier adapter only after documenting the tradeoff; n8n remains the workflow engine.
- Public listing today vs future availability and inclusive dates are product assumptions; confirm if another policy is desired. UTC simplifies a three-day assignment but is not neighborhood-local time. Decide exact caps and retention once tested against Convex limits.
- Validate actual version compatibility, accessible webhook ingress, scheduling, UTC-midnight refresh, rate-limiter behavior, and operator admin bootstrap on the chosen deployments. Production domains, alerting, backup/recovery, real notifications, consent, and scalable abuse protection remain future work.

## Sources consulted

- [Convex and Clerk integration](https://clerk.com/docs/guides/development/integrations/databases/convex); [Convex authentication in functions](https://docs.convex.dev/auth/functions-auth)
- [Convex runtimes](https://docs.convex.dev/functions/runtimes), [HTTP actions](https://docs.convex.dev/functions/http-actions), [scheduler guarantees](https://docs.convex.dev/api/interfaces/server.Scheduler), [actions and errors](https://docs.convex.dev/functions/actions), [validation](https://docs.convex.dev/functions/validation)
- [Convex optimistic concurrency](https://docs.convex.dev/database/advanced/occ), [n8n documentation](https://docs.n8n.io/)

## Phase 2 implementation status

The authentication shell and dependency lockfile are drafted, but have not been verified against a configured Clerk application or Convex deployment. Convex-generated types are absent because the CLI requires a configured deployment. The schema and operator code remain drafts and should not be treated as validated implementation. See the implementation plan for current results and blockers.

## Phase 3 implementation status

The core lending functions now use soft-deleted tools, UTC inclusive date ranges, a 100-open-request limit per tool, and the tool document as a shared contention point. Public paginated results contain only names and categories per listing; authenticated views use explicit projections. Admin operations enforce the stored role and the same deletion rules. State changes write pending outbox records atomically, but dispatch scheduling and all delivery remain unimplemented until Phase 5. The 31-day maximum duration and one-year start horizon are implementation choices. Real multi-client concurrency, the complete browser journey, and the planned abuse controls still require verification or later work.

## Phase 4 security update

The user record stores optional fixed-window counters for successful listing creation and borrowing requests. Limits and the corresponding business writes commit atomically; rejected operations do not consume quota. Anonymous and failed-request rate limiting are not provided by these counters. Reservation contention and pending outbox behavior are unchanged, and real multi-client concurrency has not been empirically verified.

## Phase 5 implementation status

Request transitions commit an outbox event and, when `AUTOMATION_DISPATCH_ENABLED=true`, schedule a signed dispatch to `POST /webhook/lendloop-events`. n8n verifies the Convex-to-n8n signature against the raw body, claims the event through a signed Convex HTTP call, writes a mock notification, and records the result. Daily reminders run at 09:00 UTC and can be started manually. Reminder claims are unique per loan and UTC date, skip returned loans, and page in batches of one with a run cap of 100.

Hosted Convex reaches local n8n through a development Cloudflare Quick Tunnel aimed at a default-deny path filter. The n8n editor remains on localhost. Dispatch waits up to 45 seconds for the full webhook round trip; n8n waits up to 30 seconds for each Convex HTTP call. A one-minute sweeper recovers due pending or processing events and expires reminder leases.

There is no separate n8n error workflow. Terminal failure is stored on the Convex event or reminder and shown in participant activity. n8n execution payloads are not retained. Exactly-once delivery is not claimed: a crash after mock emission and before result write-back can retry the mock step, while the mock table remains unique by operation ID. Temporary development fixture helpers used for overdue-reminder checks are not part of the submitted application.

## Phase 6 verification status

Automated tests cover validators, projections, authorization, state transitions, date bounds, signing, replay, retries and reminder uniqueness in an isolated backend. Live checks confirmed anonymous public projections, rejected unauthenticated protected queries, fail-closed Convex HTTP routes, active local workflows and the tunnel path filter. Real multi-client overlap and a full browser journey were not re-run in this phase. The anonymous public list still filters unavailable tools after pagination.

## Phase 7 handoff status

The UI keeps loading additional listing pages when availability or deletion filtering shortens a page. README, runbook, and deployment notes describe local setup and residual risks. The signed-out landing page was checked in the browser. Signed-in flows were not rechecked in the Phase 7 browser session. Deployment was documented only.
