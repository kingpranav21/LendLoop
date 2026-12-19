import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";

const timeout = 90_000;
const backoff = (attempt: number) => 30_000 * 2 ** Math.max(0, attempt - 1);
export const reserve = internalMutation({
  args: { eventId: v.string(), dispatchToken: v.string() },
  handler: async (ctx, { eventId, dispatchToken }) => {
    if (eventId.length > 160 || !/^[A-Za-z0-9_-]{22,86}$/.test(dispatchToken)) throw new Error("Invalid delivery");
    const row = await ctx.db.query("automationEvents").withIndex("by_event_id", q => q.eq("eventId", eventId)).unique();
    const now = Date.now();
    if (!row || row.status === "sent" || row.status === "failed" || (row.dispatchLeaseUntil ?? 0) > now || (row.nextAttemptAt ?? 0) > now) return null;
    if (row.status === "processing" && (row.leaseUntil ?? 0) > now) {
      await ctx.scheduler.runAfter((row.leaseUntil ?? now) - now + 1000, internal.automationDispatch.send, { eventId }); return null;
    }
    const attempts = row.dispatchAttempts ?? 0;
    if (attempts >= 3) { await ctx.db.patch("automationEvents", row._id, { status: "failed", lastErrorCode: "delivery_exhausted", updatedAt: now }); return null; }
    await ctx.db.patch("automationEvents", row._id, { dispatchAttempts: attempts + 1, dispatchToken, dispatchLeaseUntil: now + timeout, nextAttemptAt: now + timeout, updatedAt: now });
    return { eventId: row.eventId, type: row.type, loanId: row.loanId, recipientId: row.recipientId };
  },
});
export const finish = internalMutation({
  args: { eventId: v.string(), dispatchToken: v.string(), accepted: v.boolean() },
  handler: async (ctx, { eventId, dispatchToken, accepted }) => {
    const row = await ctx.db.query("automationEvents").withIndex("by_event_id", q => q.eq("eventId", eventId)).unique();
    if (!row || row.dispatchToken !== dispatchToken || row.status === "sent" || row.status === "failed") return;
    const now = Date.now();
    const delay = row.status === "processing" && (row.leaseUntil ?? 0) > now ? (row.leaseUntil ?? now) - now + 1000 : backoff(row.dispatchAttempts ?? 1);
    const exhausted = (row.dispatchAttempts ?? 0) >= 3 && row.status !== "processing";
    await ctx.db.patch("automationEvents", row._id, { status: exhausted ? "failed" : row.status, dispatchToken: undefined, dispatchLeaseUntil: undefined, nextAttemptAt: now + delay, lastErrorCode: exhausted ? "delivery_exhausted" : accepted ? "awaiting_result" : "delivery_failed", updatedAt: now });
    if (!exhausted) await ctx.scheduler.runAfter(delay, internal.automationDispatch.send, { eventId });
  },
});

// Scheduled recovery for missed dispatch actions and stale delivery leases.
export const sweep = internalMutation({
  args: {},
  handler: async ctx => {
    if (process.env.AUTOMATION_DISPATCH_ENABLED !== "true") return;
    const now = Date.now();
    for (const status of ["pending", "processing"] as const) {
      const rows = await ctx.db.query("automationEvents").withIndex("by_status_next_attempt", q => q.eq("status", status).lte("nextAttemptAt", now)).take(50);
      for (const row of rows) {
        if ((row.dispatchLeaseUntil ?? 0) <= now) await ctx.scheduler.runAfter(0, internal.automationDispatch.send, { eventId: row.eventId });
      }
    }
    const expiredReminders = await ctx.db.query("reminders").withIndex("by_status_lease", q => q.eq("status", "claimed").lte("leaseUntil", now)).take(100);
    for (const reminder of expiredReminders) await ctx.db.patch("reminders", reminder._id, { status: "failed", leaseUntil: 0, updatedAt: now });
    const expired = await ctx.db.query("webhookNonces").withIndex("by_expiry", q => q.lt("expiresAt", now)).take(100);
    for (const item of expired) await ctx.db.delete("webhookNonces", item._id);
  },
});
