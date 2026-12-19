# Seven-phase implementation plan

Status: Phases 2–7 implementation and development verification are recorded below. Deployment has not been performed and still requires explicit approval. Timebox the implementation to approximately three days; security and correctness take precedence over decorative UI. A phase is accepted only after the listed evidence exists.

## 1. Architecture and planning

Inspect workspace; write agent instructions, architecture, security decisions and this plan; cross-review for feasibility, privacy and traceability. Verify framework assumptions in official documentation. Acceptance: all four documents exist, nonempty workspace and assumptions are disclosed, open questions and setup dependencies are visible, no application or service is created, and user receives the plan for approval.

## 2. Project initialization and authentication

Initialize Next.js App Router, TypeScript strict, Tailwind, Convex and Clerk; choose stable mutually compatible versions, pin a lockfile and document the Node version. Configure Convex auth provider and client integration, environment examples and a minimal authenticated shell. Obtain consent before creating external projects. Acceptance: reproducible install, lint/typecheck/build; anonymous/sign-in/sign-out flows work with real configured accounts, identity is verified by Convex, missing configuration fails clearly, and no credentials are committed. Record actual commands and results.

## 3. Core lending functionality

Implement schema/indexes, public and signed-in projections, categories and availability, own listing CRUD, requests, personal views and explicit state machine. Use atomic conflict checks with contention on the tool document, UTC dates and server validation; build simple accessible states and forms. Acceptance: users can exercise the full listing → request → approve/decline → return flow, public data is limited to name/category, deletion preserves integrity, and concurrent conflicting approvals cannot both succeed. Tests cover core state and date behavior.

## 4. Authorization and security hardening

Implement database-backed roles and safe operator bootstrap, all ownership and admin checks, trusted lender management, input limits, rate-limit strategy and privacy-safe logs. Acceptance: automated direct-function tests reject anonymous access to protected data, forged IDs/roles, cross-user access, illegal transitions and escalation; admin operations are limited to the specification; abuse controls and any infrastructure-dependent gaps are documented and tested where possible.

## 5. n8n automation and reliability

First run a focused compatibility spike on the pinned n8n container: raw body, timing-safe HMAC verification, secret access, persisted dedupe and signed calls. Implement both workflows, Convex outbox/sweeper, protected claim/result HTTP routes, directional signing, nonce checks, retries, reminders and failure visibility. Add Compose persistence and sanitized exports. Acceptance: import/activate both workflows in a fresh local setup; prove signed request created/status event and daily overdue mock reminder, idempotent result writes, replay rejection, bounded retries, expired lease recovery, and observable terminal failures. Explicitly demonstrate crash-window limits. Do not replace n8n or silently ship insecure fallbacks.

## 6. Testing and security audit

Add and run meaningful automated tests for validators, projections, ownership/RBAC, all transitions, concurrency, date boundaries, HMAC test vectors, stale/replayed/tampered requests, duplicate results, retries and reminders. Review dependencies, workflow exports, secrets, logs and authorization paths. Acceptance: lint, strict typecheck, tests, build and configured integration checks have actual recorded results; critical vulnerabilities fixed, gaps and unrun checks reported. Use isolated test identities/data; no fabricated results.

## 7. UI polish, documentation, and deployment

Improve responsive/accessibility basics and helpful loading/empty/error states. Complete README, architecture/security updates, examples, operator runbook, workflow import and manual verification instructions, production-readiness notes, and clean repository. Acceptance: a reviewer can reproduce setup and core flows, knows required accounts/tunnel/secrets and limitations, and sees a GitHub-ready repository with lockfile, Compose and both workflows. Document deployment steps; deploy only after explicit approval. Report actual checks and residual risks.

## Manual configuration and access

1. With user approval, create or select Clerk and Convex development projects; configure the documented Clerk–Convex integration and frontend provider keys, and set Convex's Clerk issuer configuration separately in the Convex environment.
2. Set local frontend/Convex deployment variables using example names; never commit secrets. Choose and provision two independent HMAC keys and key IDs in the appropriate Convex environment and n8n credentials/environment. Establish clock sync and secure storage.
3. Install a compatible Node runtime and Docker/Compose. Start n8n locally, create its local owner account, persist its encryption key and volume, import sanitized workflows, configure credentials, and activate workflows. Restrict UI access and execution-data retention.
4. With explicit approval choose a publicly reachable HTTPS ingress/tunnel so the hosted Convex action can reach local n8n. Configure its stable webhook URL and Convex `.convex.site` HTTP URL in the correct environments. Verify tunnel, path and exact body preservation; loopback inside one container is not reachable from hosted Convex.
5. Sign in once as the intended administrator; trusted operator grants the role by verified issuer/subject via deployment-only tooling and tests revocation. Set UTC scheduling, run a test request and reminder, inspect sanitized logs and exercise recovery. Real notification provider accounts are unnecessary for the mock.

## Requirement traceability checklist

All boxes remain unchecked until implemented and verified; Phase 1 planning is not implementation.

- [x] Next.js App Router, strict TypeScript, Clerk, Convex, n8n, Compose and Tailwind; stable compatible versions and lockfile (2, 5).
- [x] Landing branding, exact tagline, Clerk sign-in, Convex-backed public list exposing only available tool names/categories (2–3).
- [x] Signed-in create/edit/delete own listings with name, category, condition, short description (3–4).
- [x] Browse availability and category filters; date-range borrow requests (3).
- [x] Approve/decline incoming requests; mark returned; My Listings, My Requests and Incoming Requests (3).
- [x] Users manage only own tools and participant requests within state transitions; server-side ownership and role checks prevent IDOR/escalation (3–4).
- [x] Admin removes any listing under integrity rules, views all loans and marks Trusted Lenders; secure provisioning (4).
- [x] Request-created/status-changed signed Convex → n8n notification to appropriate user via clearly logged mock, minimum data (5).
- [x] Daily protected overdue fetch/claim, borrower mock reminders and Convex result write-back (5).
- [x] HMAC-SHA256 in both directions, timestamp validation, durable replay protection, runtime-compatible timing-safe verification and secret isolation (5–6).
- [x] Idempotent write-backs, duplicate reminder prevention within documented distributed crash limits, bounded retries, visible failures and structured privacy-safe logs (5–6).
- [x] Runtime input validation, atomic overlapping booking protection, explicit state machine, data minimization and appropriate rate limiting (3–6).
- [x] Optional automation history per loan, if time permits (5).
- [x] GitHub-ready repository, two sanitized workflow exports, Docker Compose, example environment variables and comprehensive README (5–7).
- [x] Architecture, security and privacy decisions, automated critical-functionality/authorization tests and production-readiness notes (1, 6–7).
- [x] No unapproved external provisioning, deployment or paid resources; report all actual tests and unresolved gaps (all phases).

## Production-readiness follow-up

Plan separate work for real notification delivery and provider idempotency, operational alerting and on-call, backup/restore drills, secret rotation, robust distributed rate limiting, accessible localization and neighborhood timezones, data retention/deletion policy, observability, capacity/load testing, privacy/legal review, and incident response. These are not claims of present readiness.

## Phase 2 work in progress (2026-12-20)

Phase 2 is **not accepted**. Workspace verification and document review were completed. Initial, unverified Convex schema, identity helpers, user provisioning and internal operator role mutation have been drafted; generated Convex types and all functional checks are still missing. The planned schema and bootstrap were brought forward from phases 3–4 at the user's explicit request; lending logic remains out of scope. Dependency registry access did not complete, the local npm cache lacks Clerk and Convex, and sandbox policy rejected creation of `.git`. No dependencies, lockfile or application shell have been installed or verified. Resolve registry and Git access before relying on these drafts; verify schema, concurrency and operator invocation with a configured development deployment. A separate operator-controlled audit record remains required for role changes.

### Phase 2 resumption (2026-12-20)

The requested lowercase path resolves to the existing project root on this filesystem. Git is initialized on `main` with no commits; the sandbox exposes `.git` read-only, so no commit has been made. npm registry access failed in the sandbox with `ENOTFOUND` and succeeded with approved network access. The initial installation was interrupted and restarted with project-local cache and temporary directories; the initial attempt used npm's default cache and may have written outside the project before interruption. The npm connectivity probe also used `/private/tmp/lendloop-npm-cache`; these are deviations from the requested project-only write boundary. No external project or deployment was created.

Pinned Next.js, React, Clerk, Convex, Tailwind, TypeScript and tooling were installed with `package-lock.json`; local runtime Node 24.15.0. The Next.js shell and Clerk/Convex provider wiring are drafted. `convex codegen --typecheck disable` failed because `CONVEX_DEPLOYMENT` is not configured. Generated Convex code is therefore absent, the existing Convex identity and operator drafts remain unverified against generated types and a real deployment, and TypeScript fails on the missing generated imports and consequent implicit types. Provisioning or selecting a Clerk application and Convex deployment requires separate user authorization. Sign-in/sign-out, verified backend identity, code generation, build and operator invocation cannot be accepted until configured and exercised. Role-change auditing remains unresolved. The installed ESLint 9 package reported end of support during install; compatibility and supported replacement need review. See README for setup. Phase 3 has not been started during this resumption.

Verification on resumption: `npm run lint` passed after fixing one warning. A standalone strict TypeScript check of `convex/schema.ts` and `convex/auth.config.ts` against the installed Convex package passed; this does not verify the remaining Convex functions or runtime behavior. Full `tsc --noEmit` failed due to absent generated Convex modules and consequent implicit types. `npm run build` failed resolving `convex/_generated/api`. npm's installation audit reported zero vulnerabilities at install time; no separate security audit or real authentication test was performed. `npm ci`, end-to-end tests, and operator invocation were not run. No checks imply Phase 2 acceptance.

### Phase 2 account setup (2026-12-20)

The user approved dedicated free-tier Clerk and Convex development projects named LendLoop. Interactive account login and dashboard configuration are pending; no project creation or deployment has been verified in this session. The installed Convex CLI documents `dev` as the supported setup and code-generation workflow. Once the user finishes login and configuration, repeat code generation, full checks, real authentication and operator-role verification before accepting Phase 2.

### Phase 2 development integration update

The user configured a dedicated Convex development deployment and Clerk issuer. `convex dev --once` generated the official files and synced successfully after switching to the installed Convex version's documented typed environment configuration. Full `npm run typecheck` and `npm run lint` passed before the subsequent Clerk UI compatibility fix. An unauthenticated `convex run users:me '{}'` was rejected with `Authentication required`. The installed Clerk Core 3 rejected the prior SignedIn/SignedOut components during build; these were replaced with Show and the provider moved inside body. `next build --webpack` then passed, including TypeScript. Default Turbopack build failed because its worker could not bind a local port even after requesting elevated execution. Real browser sign-in, user provisioning, verified identity, sign-out, role enforcement, operator bootstrap and reproducible `npm ci` remain unverified. Phase 2 is not accepted.

### Phase 2 authentication and role verification

A real user signed in through Clerk and reported the account-ready message after Convex authentication and profile initialization. An operator-only database query found one user with default `user` role and `trustedLender: false`. A role audit table and authenticated operator role mutation now write the role change and audit record atomically. Using the authenticated deployment CLI's test identity feature for the provisioned user, the ordinary user was denied the admin check, the operator granted admin, the check succeeded, the operator restored the role to user, and the check denied access again. An anonymous public Convex client could not find/invoke the internal role mutation. The CLI test identity is operator-supplied and is not a real JWT; the browser sign-in is the real Clerk integration check. The audit operator label is caller-supplied and is not independently authenticated: correlate it with provider/operator access records. The verification scripts were temporary local scripts and are not automated regression tests.

After these changes, `npm run lint`, `npm run typecheck`, and `next build --webpack` passed. The default Turbopack build remains blocked by worker port binding in this environment. A browser sign-out smoke test and reproducible `npm ci` remain outstanding, as does confirming Git write permission for a first commit. Phase 2 remains incomplete pending those checks and resolution or explicit acceptance of the default build limitation.

### Phase 2 final verification

The user confirmed browser sign-out returns to the sign-in button. A clean `npm ci --cache "$PWD/.cache/npm" --prefer-offline` succeeded, followed by passing `npm run lint`, `npm run typecheck`, and `npm run build`. The build script uses Next.js webpack; the default Turbopack worker could not bind a port in this sandbox, including an elevated retry. The installed ESLint 9.39.5 reported that it is unsupported; upgrade and verify compatibility as follow-up. `.env.local` is Git-ignored. The role audit uses an operator-supplied label and must be correlated with authenticated operator access records. Role checks used an operator-supplied CLI test identity; browser authentication used the real Clerk integration. Phase 2 functional checks are complete, subject to these disclosed limitations. At verification the repository had no commits; the initial commit includes the lockfile and generated code. Phase 3 has not started.

## Phase 3 implementation and verification

Implemented public name/category-only paginated browsing, authenticated listing CRUD, filtered browsing, borrower and lender views, the documented request state machine, and minimal administrator loan, listing-removal and trusted-lender operations. Listing deletion is soft and cancels pending requests atomically; approved unreturned loans prevent deletion. Requests use UTC inclusive dates, a maximum 31-day span, and a start within one year. A tool has a cap of 100 pending and approved requests combined; mutations contend on the tool document and approval rechecks overlapping and overdue unreturned loans. User-facing pages use reactive queries and refresh date-dependent views at least once per minute and on focus. Public queries expose only name/category per item plus the opaque pagination protocol.

Each request transition and deletion cancellation inserts a durable pending event in the same mutation. Dispatch scheduling, delivery, retries, n8n workflows and reminders remain Phase 5 work; no notification is emitted. The added Convex test library and Vitest are development-only dependencies for isolated function tests. The operator audit label limitation and unsupported ESLint version remain as documented. Transactional rate limits and anonymous edge protection are not implemented and remain Phase 4 work. The simulated test backend does not establish real-deployment concurrency behavior; run multi-client concurrency and browser end-to-end tests with isolated accounts before production.

Final checks on the Phase 3 changes: `npm run lint`, `npm run typecheck`, `npm test` (five isolated Convex-test cases), and `npm run build` passed. `convex dev --once` synchronized the development functions; an anonymous call to `tools:publicList` returned an empty page, and the existing local server returned HTTP 200. A browser end-to-end lending flow and a real multi-client overlap race have not been run. A credential-pattern scan of project source found no matches, and `.env.local` remains ignored. Test data stayed in the isolated test backend. No n8n integration was implemented.

## Phase 4 focused security hardening

Reviewed public and protected Convex functions, client projections, UTC date and state rules, event creation, environment usage, web headers and dependencies. Added per-user transactional fixed-window limits of 10 successful listings and 20 successful borrowing requests per hour; rejected attempts do not consume quota. Unauthorized cross-user listing and unrelated-loan operations no longer distinguish missing records. Added response headers without imposing an untested CSP. Expanded isolated negative tests, including privilege injection, anonymous access, event endpoint denial, inclusive date boundaries and quota reset. Production anonymous/failed-attempt throttling, HSTS and a tested CSP remain open; the local test backend does not prove real-deployment concurrency. Automation events remain pending with no n8n delivery.

Phase 4 verification: the updated functions synchronized to the existing development deployment; an unauthenticated public client was denied access to the internal role mutation. `npm run lint`, webpack `npm run build`, `npm run typecheck`, and `npm test` passed (nine isolated test cases). Both full and production-only `npm audit` reported zero advisories at the time of the check. A local HTTP response included the three configured security headers. Clerk browser authentication was not re-tested after the header change. An initial typecheck failed because Next.js development-generated type files disappeared during the check; the subsequent build and complete typecheck passed. No real multi-client concurrency test or n8n work was performed.

## Phase 5 implementation and verification

Pinned n8n 3.6.8 runs from Compose with persistent storage, a local encryption key and a loopback-only editor. Request-notification and daily-reminder workflows are exported under `n8n/workflows/`. Convex and n8n sign both directions with independent HMAC-SHA256 keys, timestamps and durable nonces. A default-deny path filter sits in front of a development Cloudflare Quick Tunnel so hosted Convex can reach only `POST /webhook/lendloop-events`.

A 15-second dispatcher timeout aborted real webhook deliveries while n8n was still completing the claim, mock and result round trip. Dispatch now waits 45 seconds, n8n HTTP calls wait 30 seconds, and a cancelled or created request was observed to reach `sent` on the first dispatch. Isolated tests cover signing, replay, idempotent write-back, returned-loan exclusion, reminder uniqueness and bounded delivery failure. Live checks rejected unsigned Convex HTTP calls, rejected unsigned/tampered/expired/replayed n8n webhook calls, accepted a fresh retry of an already-sent event, delivered a real request notification through the tunnel, ran the reminder workflow against a temporary overdue fixture, and confirmed a second reminder run created no additional reminder. Temporary fixture helpers and synthetic records were removed afterward. `ALLOW_DEVELOPMENT_FIXTURES` is unset, and the fixture functions are no longer present.

`npm test` (21 tests), `npm run lint`, `npm run typecheck` and `npm run build` passed after the timeout fix. Browser sign-in activity was not re-checked in this closeout; participant activity was verified through authorized Convex queries. n8n invalid webhook calls fail closed with a generic workflow error rather than a structured 401. There is no dedicated n8n error workflow. Quick Tunnel URLs are temporary. Phase 6 had not started at that closeout.

## Phase 6 testing and security audit

Isolated tests now cover remaining validators, public and signed-in projections, unprovisioned callers, lender returns, admin activity, role revocation, date-span and one-year start bounds, UTC overdue reminder eligibility, expired event-lease recovery, HMAC method/query/content-type/future-timestamp cases, unsigned and misconfigured HTTP routes, and signed claim/mock/result retries. Authorization review confirmed public Convex functions check identity and database role or ownership; role grants and automation write paths remain internal. Workflow exports contain `$env` references and no credential objects. Application logs are limited to mock notification operation ID, opaque recipient ID and type.

Verification on 2026-12-20: `npm run lint`, `npm test` (31 tests), `npm run typecheck` and `npm run build` passed. Full and production-only `npm audit` reported zero advisories. `.env.local` and `.env.n8n` remain Git-ignored. A credential-pattern scan of tracked source found no matches. Deployed function metadata listed 18 public functions, 13 internal functions, six POST automation HTTP routes, and no fixture helpers. Live anonymous `tools:publicList` returned only name and category. Live anonymous `users:me`, `admin:users`, `tools:browse` and `loans:mine` were rejected. Live unsigned POSTs to all six Convex HTTP routes returned 401, and GET returned 404. On `/automation/events/claim`, tampered, expired, query-string and oversized unsigned POSTs also returned 401. Local n8n and both workflows were active. An unsigned n8n webhook returned 500. The development tunnel rejected editor, REST and GET paths and forwarded only the webhook POST, which also failed closed unsigned.

No critical vulnerability requiring a code change was found. Remaining limitations: the public list filters unavailable tools after pagination, so a page can be shorter than requested; competing approvals were tested only in the isolated backend; a signed live n8n delivery and reminder rerun were not repeated in this audit; browser activity UI and Clerk sign-in were not re-checked; the internal role mutation was not re-invoked; n8n still returns a generic 500 for invalid webhooks; Quick Tunnel URLs remain temporary; admin member lists still show Convex IDs only; ESLint 9 remains unsupported. `npm ci` was not re-run. Phase 7 had not started at that audit.

## Phase 7 UI polish, documentation, and handoff

The signed-out and signed-in views now include a skip link, clearer loading and empty states, button types, stronger text contrast, and helper text for listing and date limits. When availability filtering shortens a public or personal listing page, the UI keeps requesting pages until it has a full page or the list is exhausted. Unused Phase 2 profile UI was removed. README, operator runbook, and deployment notes now describe setup, roles, n8n, verification, residual risks, and the fact that deployment was not performed.

Verification on 2026-12-20: `npm test` (32 tests), `npm run lint`, `npm run typecheck`, and `npm run build` passed. In the browser, the signed-out home page showed the tagline, Sign in, and the public tools Sauce Pan and Bosch Cordless drill with name and category only. The Clerk sign-in modal opened and closed. The skip-link target `#main` was present. A 390px-wide viewport stacked the landing layout without horizontal overflow. Signed-in listing, request, return, admin, and activity flows were not re-exercised in this browser session because the browser was signed out. `npm ci` was not re-run. No deployment, paid resource, or Git commit was made. Remaining limitations are the same as the Phase 6 audit, plus the signed-in browser flows not rechecked here.
