# LendLoop

Borrow what you need. Lend what you don't.

LendLoop provides a development authentication integration and the core tool-lending flows. See [the implementation plan](docs/IMPLEMENTATION_PLAN.md) for current blockers and verification results.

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

Phase 3 records durable pending automation events with each request transition. Delivery, retries, n8n workflows, and reminder processing have not been implemented; no notification is sent yet. Authenticated creation is limited to 10 listings and 20 borrowing requests per account per fixed hour; only committed operations count. Anonymous edge protection and limits on rejected attempts remain production work. The production build uses webpack because Turbopack worker port binding failed in the sandbox. The existing unsupported ESLint 9 version remains a maintenance item.

Security review details, abuse-control limitations, and the healthcare-context note are in [SECURITY.md](docs/SECURITY.md). No notification delivery is implemented.
