/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { makeFunctionReference } from "convex/server";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
const modules = import.meta.glob("../convex/**/*.ts");
const item = { name: "Cordless drill", category: "Power tools", condition: "Good", description: "A handy drill." };
const opts = { paginationOpts: { numItems: 20, cursor: null } };
const refresh = new Date().toISOString().slice(0, 10);
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ issuer: "test", subject: "owner" });
  const borrower = t.withIdentity({ issuer: "test", subject: "borrower" });
  const other = t.withIdentity({ issuer: "test", subject: "other" });
  const admin = t.withIdentity({ issuer: "test", subject: "admin" });
  await owner.mutation(api.users.ensureCurrentUser, {}); await borrower.mutation(api.users.ensureCurrentUser, {}); await other.mutation(api.users.ensureCurrentUser, {});
  const adminId = await admin.mutation(api.users.ensureCurrentUser, {});
  await t.run(async ctx => { await ctx.db.patch("users", adminId, { role: "admin" }); });
  return { t, owner, borrower, other, admin };
}
describe("lending authorization and transitions", () => {
  test("public projection, validation, and ownership", async () => {
    const { t, owner, other } = await setup();
    await expect(t.mutation(api.tools.create, item)).rejects.toThrow("Authentication required");
    await expect(owner.mutation(api.tools.create, { ...item, name: " " })).rejects.toThrow("Name");
    const id = await owner.mutation(api.tools.create, item);
    await expect(other.mutation(api.tools.update, { id, ...item })).rejects.toThrow("Listing not found or access denied");
    await owner.mutation(api.tools.update, { id, ...item, name: "Updated drill" });
    const result = await t.query(api.tools.publicList, { ...opts, refresh });
    expect(result.page).toEqual([{ name: "Updated drill", category: "Power tools" }]);
  });
  test("decisions, overlap, return and atomic outbox", async () => {
    const { t, owner, borrower, other } = await setup(); const toolId = await owner.mutation(api.tools.create, item);
    const dates = { startDate: day(1), endDate: day(2) };
    await expect(owner.mutation(api.loans.request, { toolId, ...dates })).rejects.toThrow("own tool");
    await expect(borrower.mutation(api.loans.request, { toolId, startDate: "2024-02-30", endDate: day(2) })).rejects.toThrow();
    const first = await borrower.mutation(api.loans.request, { toolId, ...dates });
    await expect(borrower.mutation(api.loans.request, { toolId, ...dates })).rejects.toThrow("already requested");
    const second = await other.mutation(api.loans.request, { toolId, ...dates });
    await expect(other.mutation(api.loans.transition, { loanId: first, action: "approve" })).rejects.toThrow("Request not found or access denied");
    await owner.mutation(api.loans.transition, { loanId: first, action: "approve" });
    await expect(owner.mutation(api.loans.transition, { loanId: second, action: "approve" })).rejects.toThrow("no longer available");
    await expect(borrower.mutation(api.loans.transition, { loanId: first, action: "cancel" })).rejects.toThrow("Only pending");
    await expect(owner.mutation(api.tools.remove, { id: toolId })).rejects.toThrow("approved loan");
    await expect(other.mutation(api.loans.transition, { loanId: first, action: "return" })).rejects.toThrow("Request not found or access denied");
    await borrower.mutation(api.loans.transition, { loanId: first, action: "return" });
    await owner.mutation(api.loans.transition, { loanId: second, action: "approve" });
    await expect(owner.mutation(api.loans.transition, { loanId: first, action: "return" })).rejects.toThrow("Only approved");
    const events = await t.run(async ctx => await ctx.db.query("automationEvents").collect());
    expect(events.map(e => e.type)).toEqual(["created", "created", "approved", "returned", "approved"]);
    expect(new Set(events.map(e => e.eventId)).size).toBe(events.length);
    expect(events.every(e => e.status === "pending" && e.attempts === 0)).toBe(true);
    expect(events.every(e => !Object.hasOwn(e, "email") && !Object.hasOwn(e, "description"))).toBe(true);
  });
  test("admin authorization, trusted lenders, and safe removal", async () => {
    const { t, owner, borrower, admin } = await setup(); const toolId = await owner.mutation(api.tools.create, item);
    const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(1) });
    const userId = await owner.mutation(api.users.ensureCurrentUser, {});
    await expect(owner.query(api.admin.loans, opts)).rejects.toThrow("Administrator access required");
    await expect(owner.mutation(api.admin.setTrusted, { userId, trusted: true })).rejects.toThrow("Administrator access required");
    await expect(owner.mutation(api.admin.removeListing, { toolId })).rejects.toThrow("Administrator access required");
    await admin.mutation(api.admin.setTrusted, { userId, trusted: true });
    expect((await borrower.query(api.tools.browse, { ...opts, refresh })).page[0].trusted).toBe(true);
    expect((await admin.query(api.admin.loans, opts)).page).toHaveLength(1);
    await admin.mutation(api.admin.removeListing, { toolId });
    expect((await t.query(api.tools.publicList, { ...opts, refresh })).page).toEqual([]);
    expect((await borrower.query(api.loans.mine, opts)).page.find(l => l.id === loanId)?.status).toBe("cancelled");
    await admin.mutation(api.admin.setTrusted, { userId, trusted: false });
  });
  test("decline, cancellation, deletion, and invalid dates", async () => {
    const { owner, borrower, other, t } = await setup();
    const toolId = await owner.mutation(api.tools.create, item);
    await expect(borrower.mutation(api.loans.request, { toolId, startDate: day(-1), endDate: day(1) })).rejects.toThrow("past");
    await expect(borrower.mutation(api.loans.request, { toolId, startDate: day(3), endDate: day(2) })).rejects.toThrow("on or after");
    const first = await borrower.mutation(api.loans.request, { toolId, startDate: day(2), endDate: day(2) });
    await expect(other.mutation(api.loans.transition, { loanId: first, action: "decline" })).rejects.toThrow("Request not found or access denied");
    await owner.mutation(api.loans.transition, { loanId: first, action: "decline" });
    await expect(owner.mutation(api.loans.transition, { loanId: first, action: "approve" })).rejects.toThrow("no longer pending");
    const second = await borrower.mutation(api.loans.request, { toolId, startDate: day(3), endDate: day(3) });
    await expect(other.mutation(api.loans.transition, { loanId: second, action: "cancel" })).rejects.toThrow("Request not found or access denied");
    await borrower.mutation(api.loans.transition, { loanId: second, action: "cancel" });
    const third = await borrower.mutation(api.loans.request, { toolId, startDate: day(4), endDate: day(4) });
    await owner.mutation(api.tools.remove, { id: toolId });
    expect((await borrower.query(api.loans.mine, opts)).page.find(x => x.id === third)?.status).toBe("cancelled");
    const events = await t.run(async ctx => await ctx.db.query("automationEvents").collect());
    expect(events.filter(e => e.loanId === third).map(e => e.type)).toEqual(["created", "cancelled"]);
  });

  test("competing approvals do not both succeed in the test backend", async () => {
    const { owner, borrower, other } = await setup();
    const toolId = await owner.mutation(api.tools.create, item);
    const dates = { startDate: day(2), endDate: day(3) };
    const a = await borrower.mutation(api.loans.request, { toolId, ...dates });
    const b = await other.mutation(api.loans.request, { toolId, ...dates });
    const results = await Promise.allSettled([
      owner.mutation(api.loans.transition, { loanId: a, action: "approve" }),
      owner.mutation(api.loans.transition, { loanId: b, action: "approve" }),
    ]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
  });

  test("anonymous and unrelated callers cannot access protected data or mutate event records", async () => {
    const { t, owner, borrower, other } = await setup();
    const toolId = await owner.mutation(api.tools.create, item);
    const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: day(2), endDate: day(2) });
    await expect(t.query(api.tools.browse, { ...opts, refresh })).rejects.toThrow("Authentication required");
    await expect(t.query(api.loans.mine, opts)).rejects.toThrow("Authentication required");
    await expect(t.query(api.admin.users, opts)).rejects.toThrow("Authentication required");
    await expect(borrower.mutation(api.loans.transition, { loanId, action: "approve" })).rejects.toThrow("Only the lender");
    await expect(other.mutation(api.loans.transition, { loanId, action: "return" })).rejects.toThrow("Request not found or access denied");
    await expect(other.mutation(api.tools.remove, { id: toolId })).rejects.toThrow("Listing not found or access denied");
    await expect(other.query(api.loans.activity, { loanId })).rejects.toThrow("Request not found or access denied");
    const activity = await borrower.query(api.loans.activity, { loanId });
    expect(activity).toHaveLength(1);
    expect(activity[0]).toMatchObject({ kind: "created", status: "pending" });
    expect(Object.keys(activity[0]).sort()).toEqual(["at", "kind", "status"]);
    expect((await other.query(api.loans.mine, opts)).page).toEqual([]);
    expect((await other.query(api.loans.incoming, opts)).page).toEqual([]);
    await expect(t.query(makeFunctionReference<"query">("automationEvents:list"), {})).rejects.toThrow();
    await expect(other.mutation(makeFunctionReference<"mutation">("automationEvents:insert"), {})).rejects.toThrow();
  });
  test("rejects role injection, invalid categories, oversized fields, and pagination", async () => {
    const { owner, other } = await setup();
    await expect(other.mutation(api.users.ensureCurrentUser, { role: "admin" } as never)).rejects.toThrow();
    await expect(other.mutation(api.tools.create, { ...item, trustedLender: true } as never)).rejects.toThrow();
    await expect(owner.mutation(api.tools.create, { ...item, category: "Invalid" })).rejects.toThrow("valid category");
    await expect(owner.mutation(api.tools.create, { ...item, description: "x".repeat(501) })).rejects.toThrow("Description");
    await expect(owner.query(api.tools.browse, { paginationOpts: { cursor: null, numItems: 51 }, refresh })).rejects.toThrow("page size");
  });
  test("creation limits count committed operations and reset after an hour", async () => {
    {
      const { t, owner, borrower } = await setup();
      await expect(owner.mutation(api.tools.create, { ...item, name: "" })).rejects.toThrow();
      const toolId = await owner.mutation(api.tools.create, item);
      for (let i = 1; i < 10; i++) await owner.mutation(api.tools.create, { ...item, name: `Tool ${i}` });
      await expect(owner.mutation(api.tools.create, item)).rejects.toThrow("Too many submissions");
      for (let i = 0; i < 20; i++) {
        const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(1) });
        await borrower.mutation(api.loans.transition, { loanId, action: "cancel" });
      }
      await expect(borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(1) })).rejects.toThrow("Too many submissions");
      await t.run(async ctx => {
        for (const subject of ["owner", "borrower"]) {
          const user = await ctx.db.query("users").withIndex("by_identity", q => q.eq("issuer", "test").eq("subject", subject)).unique();
          if (!user) throw new Error("Missing test user");
          if (user.listingRate) await ctx.db.patch("users", user._id, { listingRate: { ...user.listingRate, start: user.listingRate.start - 3600000 } });
          if (user.requestRate) await ctx.db.patch("users", user._id, { requestRate: { ...user.requestRate, start: user.requestRate.start - 3600000 } });
        }
      });
      await owner.mutation(api.tools.create, item);
      await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(1) });
    }
  });
  test("inclusive endpoints overlap, adjacent days do not, and invalid dates are rejected", async () => {
    const { owner, borrower, other } = await setup(); const toolId = await owner.mutation(api.tools.create, item);
    await expect(borrower.mutation(api.loans.request, { toolId, startDate: "2100-02-29", endDate: "2100-03-01" })).rejects.toThrow("valid dates");
    const first = await borrower.mutation(api.loans.request, { toolId, startDate: day(1), endDate: day(2) });
    const overlaps = await other.mutation(api.loans.request, { toolId, startDate: day(2), endDate: day(3) });
    const adjacent = await other.mutation(api.loans.request, { toolId, startDate: day(3), endDate: day(4) });
    await owner.mutation(api.loans.transition, { loanId: first, action: "approve" });
    await expect(owner.mutation(api.loans.transition, { loanId: overlaps, action: "approve" })).rejects.toThrow("no longer available");
    await owner.mutation(api.loans.transition, { loanId: adjacent, action: "approve" });
  });

});
