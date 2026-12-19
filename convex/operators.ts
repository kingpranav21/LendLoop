import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

// Only authenticated deployment operators may invoke internal functions.
export const setRole = internalMutation({
  args: { issuer: v.string(), subject: v.string(), operator: v.string(), role: v.union(v.literal("user"), v.literal("admin")) },
  handler: async (ctx, args) => {
    if (!args.issuer || args.issuer.length > 512 || !args.subject || args.subject.length > 256 || !args.operator.trim() || args.operator.length > 128) {
      throw new Error("Invalid identity or operator label");
    }
    const user = await ctx.db.query("users").withIndex("by_identity", q =>
      q.eq("issuer", args.issuer).eq("subject", args.subject),
    ).unique();
    if (!user) throw new Error("User must sign in and be provisioned first");
    if (user.role === args.role) return;
    await ctx.db.patch("users", user._id, { role: args.role });
    await ctx.db.insert("roleAudit", { targetId: user._id, operator: args.operator.trim(), oldRole: user.role, newRole: args.role, changedAt: Date.now() });
  },
});
