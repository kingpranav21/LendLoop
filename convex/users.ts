import { mutation, query } from "./_generated/server";
import { currentUser, requireAdmin, requireIdentity } from "./access";

// The identity comes exclusively from Convex's verified authentication context.
export const ensureCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await requireIdentity(ctx);
    const existing = await ctx.db.query("users").withIndex("by_identity", q =>
      q.eq("issuer", identity.issuer).eq("subject", identity.subject),
    ).unique();
    if (existing) return existing._id;
    return await ctx.db.insert("users", {
      issuer: identity.issuer, subject: identity.subject, role: "user", trustedLender: false,
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await currentUser(ctx);
    return user ? { role: user.role, trustedLender: user.trustedLender } : null;
  },
});

// A minimal authorization check for the authenticated shell and operational verification.
export const adminAccess = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    return { authorized: true };
  },
});
