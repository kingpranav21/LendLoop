/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
const modules = import.meta.glob("../convex/**/*.ts");
const token = (n: number) => Buffer.alloc(16, n).toString("base64url");
async function fixture() {
  const t = convexTest(schema, modules), lender = t.withIdentity({ issuer: "test", subject: "lender" }), borrower = t.withIdentity({ issuer: "test", subject: "borrower" });
  await lender.mutation(api.users.ensureCurrentUser, {}); await borrower.mutation(api.users.ensureCurrentUser, {});
  const toolId = await lender.mutation(api.tools.create, { name: "Drill", category: "Power tools", condition: "Good", description: "Test tool" });
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: tomorrow, endDate: tomorrow });
  return { t, lender, borrower, toolId, loanId };
}
test("event claim is replay-safe and write-back is idempotent", async () => {
  const { t, loanId } = await fixture(); const eventId = `${loanId}:created`;
  const args = { eventId, inboundKeyId: "test", inboundNonce: token(1), claimToken: token(2) };
  expect((await t.mutation(internal.automationStore.claimEvent, args)).status).toBe("claimed");
  expect((await t.mutation(internal.automationStore.claimEvent, args)).status).toBe("replay");
  expect((await t.mutation(internal.automationStore.claimEvent, { ...args, inboundNonce: token(3) })).status).toBe("busy");
  await expect(t.mutation(internal.automationStore.eventResult, { eventId, claimToken: token(2), outcome: "sent" })).rejects.toThrow("not emitted");
  await t.mutation(internal.automationStore.emitEventMock, { eventId, claimToken: token(2) });
  await t.mutation(internal.automationStore.emitEventMock, { eventId, claimToken: token(2) });
  expect((await t.run(async ctx => ctx.db.query("mockNotifications").collect()))).toHaveLength(1);
  expect((await t.mutation(internal.automationStore.eventResult, { eventId, claimToken: token(2), outcome: "sent" })).status).toBe("sent");
  expect((await t.mutation(internal.automationStore.eventResult, { eventId, claimToken: token(2), outcome: "sent" })).status).toBe("sent");
  await expect(t.mutation(internal.automationStore.eventResult, { eventId, claimToken: token(4), outcome: "sent" })).rejects.toThrow();
  expect((await t.mutation(internal.automationStore.claimEvent, { ...args, inboundNonce: token(5) })).status).toBe("sent");
});
test("reminders exclude returned loans and are unique per day", async () => {
  const { t, loanId } = await fixture();
  await t.run(async ctx => { await ctx.db.patch("loans", loanId, { status: "approved", startDate: "2020-01-01", endDate: "2020-01-02" }); });
  const batch = await t.mutation(internal.automationStore.claimReminders, { cursor: null, limit: 10, claimToken: token(1) });
  expect(batch.claims).toHaveLength(1);
  const id = batch.claims[0].reminderId as import("../convex/_generated/dataModel").Id<"reminders">;
  expect((await t.mutation(internal.automationStore.claimReminders, { cursor: null, limit: 10, claimToken: token(2) })).claims).toHaveLength(0);
  await expect(t.mutation(internal.automationStore.reminderResult, { reminderId: id, claimToken: token(1), outcome: "sent" })).rejects.toThrow("not emitted");
  await t.mutation(internal.automationStore.emitReminderMock, { reminderId: id, claimToken: token(1) });
  await t.mutation(internal.automationStore.reminderResult, { reminderId: id, claimToken: token(1), outcome: "sent" });
  await t.mutation(internal.automationStore.reminderResult, { reminderId: id, claimToken: token(1), outcome: "sent" });
  await t.run(async ctx => { await ctx.db.patch("loans", loanId, { status: "returned" }); });
  expect((await t.mutation(internal.automationStore.claimReminders, { cursor: null, limit: 10, claimToken: token(3) })).claims).toHaveLength(0);
});
test("delivery retries are bounded and terminal failure is visible", async () => {
  const { t, borrower, loanId } = await fixture(); const eventId = `${loanId}:created`;
  for (let i = 1; i <= 3; i++) {
    if (i > 1) await t.run(async ctx => { const row = await ctx.db.query("automationEvents").withIndex("by_event_id", q => q.eq("eventId", eventId)).unique(); if (!row) throw Error("Missing event"); await ctx.db.patch("automationEvents", row._id, { nextAttemptAt: 0 }); });
    expect(await t.mutation(internal.automationDelivery.reserve, { eventId, dispatchToken: token(i) })).not.toBeNull();
    await t.mutation(internal.automationDelivery.finish, { eventId, dispatchToken: token(i), accepted: false });
  }
  const activity = await borrower.query(api.loans.activity, { loanId });
  expect(activity[0].status).toBe("failed");
  expect(await t.mutation(internal.automationDelivery.reserve, { eventId, dispatchToken: token(4) })).toBeNull();
});
test("overdue reminders use UTC end dates and skip loans ending today", async () => {
  const { t, loanId } = await fixture();
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await t.run(async ctx => { await ctx.db.patch("loans", loanId, { status: "approved", startDate: yesterday, endDate: today }); });
  expect((await t.mutation(internal.automationStore.claimReminders, { cursor: null, limit: 10, claimToken: token(1) })).claims).toHaveLength(0);
  await t.run(async ctx => { await ctx.db.patch("loans", loanId, { endDate: yesterday }); });
  const batch = await t.mutation(internal.automationStore.claimReminders, { cursor: null, limit: 10, claimToken: token(2) });
  expect(batch.claims).toHaveLength(1);
  await t.run(async ctx => { await ctx.db.patch("loans", loanId, { status: "returned" }); });
  await expect(t.mutation(internal.automationStore.emitReminderMock, { reminderId: batch.claims[0].reminderId as import("../convex/_generated/dataModel").Id<"reminders">, claimToken: token(2) })).rejects.toThrow("no longer eligible");
});
test("expired event leases can be reclaimed and sent write-back stays idempotent", async () => {
  const { t, loanId } = await fixture(); const eventId = `${loanId}:created`;
  expect((await t.mutation(internal.automationStore.claimEvent, { eventId, inboundKeyId: "test", inboundNonce: token(1), claimToken: token(2) })).status).toBe("claimed");
  await t.run(async ctx => {
    const row = await ctx.db.query("automationEvents").withIndex("by_event_id", q => q.eq("eventId", eventId)).unique();
    if (!row) throw Error("Missing event");
    await ctx.db.patch("automationEvents", row._id, { leaseUntil: 0 });
  });
  expect((await t.mutation(internal.automationStore.claimEvent, { eventId, inboundKeyId: "test", inboundNonce: token(3), claimToken: token(4) })).status).toBe("claimed");
  await t.mutation(internal.automationStore.emitEventMock, { eventId, claimToken: token(4) });
  expect((await t.mutation(internal.automationStore.eventResult, { eventId, claimToken: token(4), outcome: "sent" })).status).toBe("sent");
  expect((await t.mutation(internal.automationStore.eventResult, { eventId, claimToken: token(4), outcome: "sent" })).status).toBe("sent");
});
