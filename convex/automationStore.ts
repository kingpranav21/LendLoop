import { v } from "convex/values";
import { internalMutation } from "./_generated/server";

const token = (value: string) => { if (!/^[A-Za-z0-9_-]{22,86}$/.test(value)) throw new Error("Invalid token"); };
const eventIdValid = (value: string) => { if (value.length < 1 || value.length > 160) throw new Error("Invalid event"); };
const LEASE_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 3;

// These internal entry points are called only after the HTTP action verifies the signed caller.
export const claimEvent = internalMutation({
  args: { eventId: v.string(), inboundKeyId: v.string(), inboundNonce: v.string(), claimToken: v.string() },
  handler: async (ctx, args) => {
    eventIdValid(args.eventId); token(args.claimToken); token(args.inboundNonce);
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(args.inboundKeyId)) throw new Error("Invalid key ID");
    const prior = await ctx.db.query("webhookNonces").withIndex("by_direction_key_nonce", q => q.eq("direction", "convex-to-n8n").eq("keyId", args.inboundKeyId).eq("nonce", args.inboundNonce)).unique();
    if (prior) return { status: "replay" as const };
    const row = await ctx.db.query("automationEvents").withIndex("by_event_id", q => q.eq("eventId", args.eventId)).unique();
    if (!row) return { status: "missing" as const };
    const now = Date.now();
    await ctx.db.insert("webhookNonces", { direction: "convex-to-n8n", keyId: args.inboundKeyId, nonce: args.inboundNonce, expiresAt: now + 11 * 60 * 1000 });
    if (row.status === "sent") return { status: "sent" as const };
    if (row.status === "failed") return { status: "failed" as const };
    if (row.status === "processing" && (row.leaseUntil ?? 0) > now) return { status: "busy" as const };
    if (row.attempts >= MAX_ATTEMPTS) { await ctx.db.patch("automationEvents", row._id, { status: "failed", lastErrorCode: "attempt_limit", updatedAt: now }); return { status: "failed" as const }; }
    await ctx.db.patch("automationEvents", row._id, { status: "processing", claimToken: args.claimToken, leaseUntil: now + LEASE_MS, attempts: row.attempts + 1, updatedAt: now });
    return { status: "claimed" as const, eventId: row.eventId, type: row.type, loanId: row.loanId, recipientId: row.recipientId, claimToken: args.claimToken };
  },
});
export const eventResult = internalMutation({
  args: { eventId: v.string(), claimToken: v.string(), outcome: v.union(v.literal("sent"), v.literal("failed")) },
  handler: async (ctx, args) => {
    eventIdValid(args.eventId); token(args.claimToken);
    const row = await ctx.db.query("automationEvents").withIndex("by_event_id", q => q.eq("eventId", args.eventId)).unique();
    if (!row || row.claimToken !== args.claimToken) throw new Error("Invalid claim");
    if (row.status === "sent" && args.outcome === "sent") return { status: "sent" as const };
    if (row.status !== "processing" || (row.leaseUntil ?? 0) <= Date.now()) throw new Error("Invalid claim");
    const now = Date.now();
    if (args.outcome === "sent" && !await ctx.db.query("mockNotifications").withIndex("by_operation", q => q.eq("operationId", `event:${row.eventId}`)).unique()) throw new Error("Mock notification not emitted");
    if (args.outcome === "sent") { await ctx.db.patch("automationEvents", row._id, { status: "sent", leaseUntil: undefined, lastErrorCode: undefined, updatedAt: now }); return { status: "sent" as const }; }
    const failed = row.attempts >= MAX_ATTEMPTS;
    await ctx.db.patch("automationEvents", row._id, { status: failed ? "failed" : "pending", claimToken: undefined, leaseUntil: undefined, nextAttemptAt: now + 30000 * 2 ** (row.attempts - 1), lastErrorCode: "mock_failed", updatedAt: now });
    return { status: failed ? "failed" as const : "pending" as const };
  },
});

export const claimReminders = internalMutation({
  args: { cursor: v.union(v.string(), v.null()), limit: v.number(), claimToken: v.string() },
  handler: async (ctx, { cursor, limit, claimToken }) => {
    token(claimToken);
    if (!Number.isInteger(limit) || limit < 1 || limit > 20 || (cursor && cursor.length > 4096)) throw new Error("Invalid batch");
    const today = new Date().toISOString().slice(0, 10), now = Date.now();
    const page = await ctx.db.query("loans").withIndex("by_status_end", q => q.eq("status", "approved").lt("endDate", today)).paginate({ numItems: limit, cursor });
    const claims: Array<{ reminderId: string; loanId: string; borrowerId: string; dueDate: string; claimToken: string }> = [];
    for (const loan of page.page) {
      const previous = await ctx.db.query("reminders").withIndex("by_loan_date", q => q.eq("loanId", loan._id).eq("reminderDate", today)).unique();
      if (previous && (previous.status === "sent" || previous.attempts >= MAX_ATTEMPTS || (previous.status === "claimed" && previous.leaseUntil > now))) continue;
      let reminderId;
      if (previous) {
        reminderId = previous._id;
        await ctx.db.patch("reminders", reminderId, { status: "claimed", claimToken, leaseUntil: now + LEASE_MS, attempts: previous.attempts + 1, updatedAt: now });
      } else {
        reminderId = await ctx.db.insert("reminders", { loanId: loan._id, reminderDate: today, status: "claimed", claimToken, leaseUntil: now + LEASE_MS, attempts: 1, createdAt: now, updatedAt: now });
      }
      claims.push({ reminderId, loanId: loan._id, borrowerId: loan.borrowerId, dueDate: loan.endDate, claimToken });
    }
    return { claims, cursor: page.continueCursor, done: page.isDone };
  },
});
export const reminderResult = internalMutation({
  args: { reminderId: v.id("reminders"), claimToken: v.string(), outcome: v.union(v.literal("sent"), v.literal("failed")) },
  handler: async (ctx, { reminderId, claimToken, outcome }) => {
    token(claimToken); const row = await ctx.db.get("reminders", reminderId);
    if (!row || row.claimToken !== claimToken) throw new Error("Invalid claim");
    if (row.status === "sent" && outcome === "sent") return { status: "sent" as const };
    if (row.status !== "claimed" || row.leaseUntil <= Date.now()) throw new Error("Invalid claim");
    if (outcome === "sent" && !await ctx.db.query("mockNotifications").withIndex("by_operation", q => q.eq("operationId", `reminder:${reminderId}`)).unique()) throw new Error("Mock notification not emitted");
    const status = outcome === "sent" ? "sent" as const : "failed" as const;
    await ctx.db.patch("reminders", reminderId, { status, leaseUntil: 0, updatedAt: Date.now() }); return { status };
  },
});

// This is an observable mock event, not a real message or email.
export const emitEventMock = internalMutation({
  args: { eventId: v.string(), claimToken: v.string() },
  handler: async (ctx, { eventId, claimToken }) => {
    eventIdValid(eventId); token(claimToken);
    const row = await ctx.db.query("automationEvents").withIndex("by_event_id", q => q.eq("eventId", eventId)).unique();
    if (!row || row.claimToken !== claimToken || row.status !== "processing" || (row.leaseUntil ?? 0) <= Date.now()) throw new Error("Invalid claim");
    const operationId = `event:${eventId}`;
    const existing = await ctx.db.query("mockNotifications").withIndex("by_operation", q => q.eq("operationId", operationId)).unique();
    if (!existing) {
      await ctx.db.insert("mockNotifications", { operationId, recipientId: row.recipientId, type: row.type, emittedAt: Date.now() });
      console.log(JSON.stringify({ event: "mock_notification", operationId, recipientId: row.recipientId, type: row.type }));
    }
    return { eventId, claimToken };
  },
});
export const emitReminderMock = internalMutation({
  args: { reminderId: v.id("reminders"), claimToken: v.string() },
  handler: async (ctx, { reminderId, claimToken }) => {
    token(claimToken); const row = await ctx.db.get("reminders", reminderId);
    if (!row || row.claimToken !== claimToken || row.status !== "claimed" || row.leaseUntil <= Date.now()) throw new Error("Invalid claim");
    const loan = await ctx.db.get("loans", row.loanId);
    if (!loan || loan.status !== "approved" || loan.endDate >= new Date().toISOString().slice(0, 10)) throw new Error("Reminder no longer eligible");
    const operationId = `reminder:${reminderId}`;
    const existing = await ctx.db.query("mockNotifications").withIndex("by_operation", q => q.eq("operationId", operationId)).unique();
    if (!existing) {
      await ctx.db.insert("mockNotifications", { operationId, recipientId: loan.borrowerId, type: "reminder", emittedAt: Date.now() });
      console.log(JSON.stringify({ event: "mock_notification", operationId, recipientId: loan.borrowerId, type: "reminder" }));
    }
    return { reminderId, claimToken };
  },
});
