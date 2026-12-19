import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";

type Context = QueryCtx | MutationCtx;

export async function requireIdentity(ctx: Context) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("Authentication required");
  return identity;
}

export async function currentUser(ctx: Context) {
  const identity = await requireIdentity(ctx);
  return await ctx.db.query("users").withIndex("by_identity", q =>
    q.eq("issuer", identity.issuer).eq("subject", identity.subject),
  ).unique();
}

export async function requireUser(ctx: Context) {
  const user = await currentUser(ctx);
  if (!user) throw new Error("User profile not provisioned");
  return user;
}

export async function requireAdmin(ctx: Context) {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new Error("Administrator access required");
  return user;
}

export function requireOwner(ownerId: Id<"users">, actorId: Id<"users">) {
  if (ownerId !== actorId) throw new Error("Resource access denied");
}
