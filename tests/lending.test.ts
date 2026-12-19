/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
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
    await expect(other.mutation(api.tools.update, { id, ...item })).rejects.toThrow("Resource access denied");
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
    await expect(other.mutation(api.loans.transition, { loanId: first, action: "approve" })).rejects.toThrow("Only the lender");
    await owner.mutation(api.loans.transition, { loanId: first, action: "approve" });
    await expect(owner.mutation(api.loans.transition, { loanId: second, action: "approve" })).rejects.toThrow("no longer available");
    await expect(borrower.mutation(api.loans.transition, { loanId: first, action: "cancel" })).rejects.toThrow("Only pending");
    await expect(owner.mutation(api.tools.remove, { id: toolId })).rejects.toThrow("approved loan");
    await expect(other.mutation(api.loans.transition, { loanId: first, action: "return" })).rejects.toThrow("Only the borrower or lender");
    await borrower.mutation(api.loans.transition, { loanId: first, action: "return" });
    await owner.mutation(api.loans.transition, { loanId: second, action: "approve" });
    await expect(owner.mutation(api.loans.transition, { loanId: first, action: "return" })).rejects.toThrow("Only approved");
    const events = await t.run(async ctx => await ctx.db.query("automationEvents").collect());
    expect(events.map(e => e.type)).toEqual(["created", "created", "approved", "returned", "approved"]);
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
    await expect(other.mutation(api.loans.transition, { loanId: first, action: "decline" })).rejects.toThrow("Only the lender");
    await owner.mutation(api.loans.transition, { loanId: first, action: "decline" });
    await expect(owner.mutation(api.loans.transition, { loanId: first, action: "approve" })).rejects.toThrow("no longer pending");
    const second = await borrower.mutation(api.loans.request, { toolId, startDate: day(3), endDate: day(3) });
    await expect(other.mutation(api.loans.transition, { loanId: second, action: "cancel" })).rejects.toThrow("Only the borrower");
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

});
