import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

const direction = v.union(v.literal("n8n-to-convex"), v.literal("convex-to-n8n"));
// Invoke only after signature and freshness have been verified in the HTTP action.
export const consume = internalMutation({
  args: { direction, keyId: v.string(), nonce: v.string() },
  handler: async (ctx, args) => {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(args.keyId) || !/^[A-Za-z0-9_-]{22,86}$/.test(args.nonce)) throw new Error("Invalid nonce");
    const existing = await ctx.db.query("webhookNonces").withIndex("by_direction_key_nonce", q => q.eq("direction", args.direction).eq("keyId", args.keyId).eq("nonce", args.nonce)).unique();
    if (existing) return "replay" as const;
    const now = Date.now();
    const rate = await ctx.db.query("automationRateLimits").withIndex("by_key", q => q.eq("direction", args.direction).eq("keyId", args.keyId)).unique();
    const current = rate && now >= rate.start && now - rate.start < 60000 ? rate : null;
    if (current && current.count >= 240) return "limited" as const;
    if (rate) await ctx.db.patch("automationRateLimits", rate._id, { start: current?.start ?? now, count: (current?.count ?? 0) + 1 });
    else await ctx.db.insert("automationRateLimits", { direction: args.direction, keyId: args.keyId, start: now, count: 1 });
    await ctx.db.insert("webhookNonces", { ...args, expiresAt: now + 11 * 60 * 1000 });
    return "accepted" as const;
  },
});
export const cleanup = internalMutation({
  args: {},
  handler: async ctx => {
    const expired = await ctx.db.query("webhookNonces").withIndex("by_expiry", q => q.lt("expiresAt", Date.now())).take(100);
    for (const item of expired) await ctx.db.delete("webhookNonces", item._id);
    return expired.length;
  },
});
