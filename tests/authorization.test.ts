/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = import.meta.glob("../convex/**/*.ts");
const item = { name: "Cordless drill", category: "Power tools", condition: "Good", description: "A handy drill." };
const opts = { paginationOpts: { numItems: 20, cursor: null } };
const utcDay = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const refresh = utcDay(0);

async function setup() {
  const t = convexTest(schema, modules);
  const owner = t.withIdentity({ issuer: "test", subject: "owner" });
  const borrower = t.withIdentity({ issuer: "test", subject: "borrower" });
  const other = t.withIdentity({ issuer: "test", subject: "other" });
  const admin = t.withIdentity({ issuer: "test", subject: "admin" });
  const unprovisioned = t.withIdentity({ issuer: "test", subject: "unprovisioned" });
  await owner.mutation(api.users.ensureCurrentUser, {});
  await borrower.mutation(api.users.ensureCurrentUser, {});
  await other.mutation(api.users.ensureCurrentUser, {});
  const adminId = await admin.mutation(api.users.ensureCurrentUser, {});
  await t.run(async ctx => { await ctx.db.patch("users", adminId, { role: "admin" }); });
  return { t, owner, borrower, other, admin, unprovisioned, adminId };
}

describe("authorization, projections and date bounds", () => {
  test("identity projections stay minimal and unprovisioned callers are denied", async () => {
    const { t, owner, admin, unprovisioned } = await setup();
    await expect(t.query(api.users.me, {})).rejects.toThrow("Authentication required");
    await expect(t.query(api.users.adminAccess, {})).rejects.toThrow("Authentication required");
    await expect(owner.query(api.users.adminAccess, {})).rejects.toThrow("Administrator access required");
    expect(await unprovisioned.query(api.users.me, {})).toBeNull();
    await expect(unprovisioned.query(api.tools.browse, { ...opts, refresh })).rejects.toThrow("User profile not provisioned");
    expect(await owner.query(api.users.me, {})).toEqual({ role: "user", trustedLender: false });
    expect(Object.keys(await owner.query(api.users.me, {}) as object).sort()).toEqual(["role", "trustedLender"]);
    expect(await admin.query(api.users.adminAccess, {})).toEqual({ authorized: true });
    const members = await admin.query(api.admin.users, opts);
    expect(members.page.length).toBeGreaterThan(0);
    for (const member of members.page) expect(Object.keys(member).sort()).toEqual(["id", "trustedLender"]);
  });

  test("public and signed-in listings hide identity and unavailable tools", async () => {
    const { t, owner, borrower, other, admin } = await setup();
    const powerId = await owner.mutation(api.tools.create, item);
    await owner.mutation(api.tools.create, { ...item, name: "Garden spade", category: "Garden" });
    expect(Object.keys((await t.query(api.tools.publicList, { ...opts, refresh })).page[0]).sort()).toEqual(["category", "name"]);
    const browsed = await other.query(api.tools.browse, { ...opts, refresh });
    expect(browsed.page.every(tool => !Object.hasOwn(tool, "lenderId") && !Object.hasOwn(tool, "ownerId"))).toBe(true);
    expect(browsed.page.map(tool => tool.name).sort()).toEqual(["Cordless drill", "Garden spade"]);
    expect((await other.query(api.tools.browse, { ...opts, refresh, category: "Garden" })).page.map(tool => tool.name)).toEqual(["Garden spade"]);
    await expect(other.query(api.tools.browse, { ...opts, refresh, category: "Invalid" })).rejects.toThrow("Invalid category");
    const adminView = await admin.query(api.tools.browse, { ...opts, refresh });
    expect(adminView.page.every(tool => Object.hasOwn(tool, "lenderId"))).toBe(true);
    const today = utcDay(0);
    const loanId = await borrower.mutation(api.loans.request, { toolId: powerId, startDate: today, endDate: today });
    await owner.mutation(api.loans.transition, { loanId, action: "approve" });
    expect((await t.query(api.tools.publicList, { ...opts, refresh })).page.map(tool => tool.name)).toEqual(["Garden spade"]);
    const listed = await owner.query(api.tools.mine, { ...opts, refresh });
    expect(listed.page.find(tool => tool.id === powerId)?.available).toBe(false);
    expect((await other.query(api.tools.mine, { ...opts, refresh })).page).toEqual([]);
  });

  test("rejects remaining validator bounds", async () => {
    const { owner, borrower } = await setup();
    await expect(owner.mutation(api.tools.create, { ...item, name: "x".repeat(81) })).rejects.toThrow("Name");
    await expect(owner.mutation(api.tools.create, { ...item, condition: "Broken" })).rejects.toThrow("valid condition");
    await expect(owner.query(api.tools.publicList, { ...opts, refresh: "today" })).rejects.toThrow("Invalid refresh date");
    const toolId = await owner.mutation(api.tools.create, item);
    await expect(borrower.mutation(api.loans.request, { toolId, startDate: utcDay(1), endDate: utcDay(32) })).rejects.toThrow("31 days");
    await expect(borrower.mutation(api.loans.request, { toolId, startDate: utcDay(366), endDate: utcDay(366) })).rejects.toThrow("within one year");
    const sameDay = await borrower.mutation(api.loans.request, { toolId, startDate: utcDay(0), endDate: utcDay(0) });
    expect((await borrower.query(api.loans.mine, opts)).page.find(loan => loan.id === sameDay)?.startDate).toBe(utcDay(0));
    const maxSpan = await borrower.mutation(api.loans.request, { toolId, startDate: utcDay(1), endDate: utcDay(31) });
    expect((await borrower.query(api.loans.mine, opts)).page.find(loan => loan.id === maxSpan)?.endDate).toBe(utcDay(31));
    const withinYear = await borrower.mutation(api.loans.request, { toolId, startDate: utcDay(365), endDate: utcDay(365) });
    expect(withinYear).toBeTruthy();
    expect(await owner.query(api.users.me, {})).toEqual({ role: "user", trustedLender: false });
  });

  test("lender can mark return, admin activity is scoped, and revocation is immediate", async () => {
    const { t, owner, borrower, other, admin, adminId } = await setup();
    const toolId = await owner.mutation(api.tools.create, item);
    const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: utcDay(1), endDate: utcDay(1) });
    await expect(borrower.mutation(api.loans.transition, { loanId, action: "decline" })).rejects.toThrow("Only the lender");
    await expect(owner.mutation(api.loans.transition, { loanId, action: "cancel" })).rejects.toThrow("Only the borrower");
    await owner.mutation(api.loans.transition, { loanId, action: "approve" });
    await owner.mutation(api.loans.transition, { loanId, action: "return" });
    expect((await borrower.query(api.loans.mine, opts)).page.find(loan => loan.id === loanId)?.status).toBe("returned");
    const lenderActivity = await owner.query(api.loans.activity, { loanId });
    expect(lenderActivity.map(row => row.kind).sort()).toEqual(["approved", "created", "returned"]);
    expect(lenderActivity.every(row => Object.keys(row).sort().join() === "at,kind,status")).toBe(true);
    const adminActivity = await admin.query(api.loans.activity, { loanId });
    expect(adminActivity).toHaveLength(3);
    await expect(other.query(api.loans.activity, { loanId })).rejects.toThrow("Request not found or access denied");
    const loans = await admin.query(api.admin.loans, opts);
    expect(Object.keys(loans.page[0]).sort()).toEqual(["endDate", "id", "startDate", "status", "toolName", "updatedAt"]);
    await t.run(async ctx => { await ctx.db.patch("users", adminId, { role: "user" }); });
    await expect(admin.query(api.admin.loans, opts)).rejects.toThrow("Administrator access required");
    await expect(admin.query(api.users.adminAccess, {})).rejects.toThrow("Administrator access required");
  });

  test("ordinary users cannot mark trusted lenders or view the admin loan list", async () => {
    const { owner, other } = await setup();
    const userId = await other.mutation(api.users.ensureCurrentUser, {});
    await expect(other.mutation(api.admin.setTrusted, { userId, trusted: true })).rejects.toThrow("Administrator access required");
    await expect(other.query(api.admin.loans, opts)).rejects.toThrow("Administrator access required");
    await expect(owner.query(api.admin.users, opts)).rejects.toThrow("Administrator access required");
    await expect(owner.mutation(api.admin.removeListing, { toolId: await owner.mutation(api.tools.create, item) })).rejects.toThrow("Administrator access required");
  });

  test("public list hides unavailable tools across paginated pages", async () => {
    const { t, owner, borrower } = await setup();
    const first = await owner.mutation(api.tools.create, { ...item, name: "Alpha drill" });
    await owner.mutation(api.tools.create, { ...item, name: "Beta drill" });
    const loanId = await borrower.mutation(api.loans.request, { toolId: first, startDate: utcDay(0), endDate: utcDay(0) });
    await owner.mutation(api.loans.transition, { loanId, action: "approve" });
    const names: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 10; i++) {
      const page: { page: Array<{ name: string; category: string }>; isDone: boolean; continueCursor: string } = await t.query(api.tools.publicList, { paginationOpts: { numItems: 1, cursor }, refresh });
      names.push(...page.page.map(tool => tool.name));
      expect(page.page.every(tool => Object.keys(tool).sort().join() === "category,name")).toBe(true);
      if (page.isDone) break;
      cursor = page.continueCursor;
    }
    expect(names).toEqual(["Beta drill"]);
  });
});
