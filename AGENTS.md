# LendLoop engineering instructions

This directory is the project root. LendLoop is a three-day, production-minded take-home: “Borrow what you need. Lend what you don't.” Read `docs/ARCHITECTURE.md`, `docs/SECURITY.md`, and `docs/IMPLEMENTATION_PLAN.md` before implementation; record substantive deviations and unresolved issues there. The Phase 1 request authorizes planning only; do not start Phase 2 until the user approves it. Do not provision services, deploy, or create paid resources without approval.

## Required stack and product

Use Next.js App Router, strict TypeScript, Clerk, Convex, n8n, Docker Compose for local n8n, and Tailwind CSS. Choose compatible stable versions at initialization, pin them and commit a lockfile. Keep a modular monolith; favor Convex-native transactions and scheduling. Implement public name/category-only browsing; signed-in listing management, filtering, borrowing, lender decisions, returns and the three personal views; backend-enforced user/admin permissions, trusted lender marking, two n8n automations, and all specified documentation and tests. See the traceability checklist for details.

## Conventions

- Keep modules small and domain-oriented; prefer straightforward typed functions and explicit errors over abstractions. Validate all external inputs and bound lengths, pages, and date ranges. Use accessible, responsive UI and meaningful loading, empty and error states.
- Convex is the authorization and data-integrity boundary. Check verified identity, database-derived role, record ownership and state on every relevant function. Never trust a client user ID, role, price of authority, or UI visibility. Public functions return explicit projections, never whole records by default.
- Database writes governing a state transition, conflict checks, and outbox creation belong in one mutation. External network effects do not belong in mutations. Enforce date/overlap rules server-side, including concurrent approvals. Do not bypass rules in internal functions or HTTP handlers.
- Use structured, minimal logs and environment variables or n8n credentials for secrets. Never commit secrets, sensitive payloads, personal health information, live data, or unredacted execution history. Follow the documented signing, replay, idempotency and rotation protocol. Fail closed.
- No fake implementations, placeholder security, fabricated success, hardcoded secrets, silently skipped requirements, or tests that only assert mocked implementation details. The explicitly requested mock notification is allowed, must be labeled mock, and must actually emit a minimal observable event. Identify any limitation or incomplete requirement visibly.
- Treat workflow exports as source: remove credentials and secrets, document import/configuration, and test round trips. Check runtime and version assumptions against official docs; flag any unverified behavior instead of inventing an API.

## Testing and completion

Test validation, anonymous projections, authentication, IDOR/role escalation, ownership, every permitted and forbidden transition, concurrent overlap, dates/timezones, signatures, timestamps, replays, retries and duplicate reminder handling. Run appropriate lint, typecheck, automated tests, build and end-to-end workflow checks when configured; report exactly what ran and any failures or unavailable services. A task is done only when requirements, failure handling, security, tests, operational setup and documentation match reality, and no unresolved blocker is concealed. Never report unrun checks as passing.

<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

<!-- prettier-ignore -->
If your user has no Convex account, `npx convex dev` runs a backend on this
machine only. To put the app online without an account, follow
`node_modules/convex/docs/auth.md`.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
