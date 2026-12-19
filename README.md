# LendLoop

Borrow what you need. Lend what you don't.

Phase 2 provides the authentication shell and verified development integration. Lending functionality is not implemented. See [the implementation plan](docs/IMPLEMENTATION_PLAN.md) for current blockers and verification results.

## Prerequisites and setup

Use Node.js 20.9 or later (the local install used Node 24.15.0). Install the pinned dependencies with `npm ci`. Obtain authorization before creating any external project. Configure a Clerk application and a Convex development deployment following the [Convex Clerk integration guide](https://docs.convex.dev/auth/clerk). Copy `.env.example` to `.env.local` and fill in the Clerk keys and Convex URL. Set `CLERK_JWT_ISSUER_DOMAIN` in the Convex deployment environment to the Clerk frontend API URL, activate the Convex integration in Clerk, and run `npx convex dev` to synchronize functions and generate the required `convex/_generated` files. Never commit credentials. The CLI requires a configured deployment for code generation.

Run `npm run dev` to start locally, `npm run lint`, `npm run typecheck`, and `npm run build` for checks. Real development sign-in, sign-out, Convex identity verification and a temporary administrator grant and revocation have been checked. Do not use this draft in production. The operator role mutation requires a separately controlled audit record and a verified authenticated operator procedure before use.

## Current development verification

The Convex development sync and official code generation succeeded. Real sign-in and sign-out were confirmed, and anonymous access to the protected `users:me` query was rejected. A clean `npm ci`, lint, typecheck, and `npm run build` passed. The build uses webpack because Turbopack could not bind its worker port in this sandbox, even after an elevated retry. The installed ESLint 9 release reports that it is unsupported; plan a supported upgrade and compatibility verification. See the implementation plan for details.

## Development role administration

Role changes are possible only via an authenticated deployment operator invoking the internal `operators:setRole` mutation with the exact issuer and subject of an already provisioned user, the target `role` (`admin` or `user`), and an `operator` label. Use Convex's deployment-restricted CLI or dashboard tooling; never make the function public. The mutation records the target, old and new roles, time and operator-supplied label atomically. The label is not independently authenticated: correlate it with provider access records and maintain an access-controlled operator audit. Do not place identity details or credentials in shared logs or shell history. Verify the intended target and resulting role before use. The development test account was restored to `user` after bootstrap verification.
