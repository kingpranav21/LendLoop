import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireUser } from "./access";
import { conflicts, consumeRate, event, openLoans, pageSize, todayUTC, validateDates, OPEN_LIMIT } from "./domain";

async function project(ctx: QueryCtx, loan: Doc<"loans">) {
  const tool = await ctx.db.get("tools", loan.toolId);
  return { id: loan._id, toolName: tool?.name ?? "Removed tool", startDate: loan.startDate, endDate: loan.endDate, status: loan.status, createdAt: loan._creationTime, updatedAt: loan.updatedAt, returnedAt: loan.returnedAt };
}
export const mine = query({ args: { paginationOpts: paginationOptsValidator }, handler: async (ctx, { paginationOpts }) => {
  const user = await requireUser(ctx); pageSize(paginationOpts.numItems);
  const result = await ctx.db.query("loans").withIndex("by_borrower_status", q => q.eq("borrowerId", user._id)).order("desc").paginate(paginationOpts);
  return { ...result, page: await Promise.all(result.page.map(loan => project(ctx, loan))) };
} });
export const incoming = query({ args: { paginationOpts: paginationOptsValidator }, handler: async (ctx, { paginationOpts }) => {
  const user = await requireUser(ctx); pageSize(paginationOpts.numItems);
  const result = await ctx.db.query("loans").withIndex("by_lender_status", q => q.eq("lenderId", user._id)).order("desc").paginate(paginationOpts);
  return { ...result, page: await Promise.all(result.page.map(loan => project(ctx, loan))) };
} });
export const request = mutation({ args: { toolId: v.id("tools"), startDate: v.string(), endDate: v.string() }, handler: async (ctx, { toolId, startDate, endDate }) => {
  const user = await requireUser(ctx); validateDates(startDate, endDate);
  const tool = await ctx.db.get("tools", toolId); if (!tool || tool.deletedAt !== undefined) throw new Error("Listing not found");
  if (tool.ownerId === user._id) throw new Error("You cannot borrow your own tool");
  const pending = await openLoans(ctx, toolId, "pending"), approved = await openLoans(ctx, toolId, "approved");
  if (pending.length + approved.length >= OPEN_LIMIT) throw new Error("This tool has reached its open request limit");
  if (pending.some(l => l.borrowerId === user._id && l.startDate === startDate && l.endDate === endDate)) throw new Error("You already requested these dates");
  if (approved.some(l => conflicts(l, startDate, endDate, todayUTC()))) throw new Error("This tool is unavailable for those dates");
  await consumeRate(ctx, user, "requestRate");
  const loanId = await ctx.db.insert("loans", { toolId, lenderId: tool.ownerId, borrowerId: user._id, startDate, endDate, status: "pending", updatedAt: Date.now() });
  await ctx.db.patch("tools", toolId, { bookingVersion: tool.bookingVersion + 1 });
  await event(ctx, loanId, "created", tool.ownerId); return loanId;
} });
export const transition = mutation({ args: { loanId: v.id("loans"), action: v.union(v.literal("approve"), v.literal("decline"), v.literal("cancel"), v.literal("return")) }, handler: async (ctx, { loanId, action }) => {
  const user = await requireUser(ctx); const loan = await ctx.db.get("loans", loanId);
  if (!loan || (user._id !== loan.borrowerId && user._id !== loan.lenderId)) throw new Error("Request not found or access denied");
  const tool = await ctx.db.get("tools", loan.toolId); if (!tool) throw new Error("Listing not found");
  let status: "approved" | "declined" | "cancelled" | "returned";
  let recipient = loan.borrowerId;
  if (action === "approve" || action === "decline") {
    if (user._id !== loan.lenderId) throw new Error("Only the lender can decide this request");
    if (loan.status !== "pending" || tool.deletedAt !== undefined) throw new Error("This request is no longer pending");
    if (action === "approve") {
      validateDates(loan.startDate, loan.endDate);
      const approved = await openLoans(ctx, tool._id, "approved");
      if (approved.length > OPEN_LIMIT || approved.some(l => conflicts(l, loan.startDate, loan.endDate, todayUTC()))) throw new Error("This tool is no longer available for those dates");
    }
    status = action === "approve" ? "approved" : "declined";
  } else if (action === "cancel") {
    if (user._id !== loan.borrowerId) throw new Error("Only the borrower can cancel this request");
    if (loan.status !== "pending") throw new Error("Only pending requests can be cancelled");
    status = "cancelled"; recipient = loan.lenderId;
  } else {
    if (user._id !== loan.borrowerId && user._id !== loan.lenderId) throw new Error("Only the borrower or lender can mark a return");
    if (loan.status !== "approved") throw new Error("Only approved loans can be returned");
    status = "returned"; recipient = user._id === loan.borrowerId ? loan.lenderId : loan.borrowerId;
  }
  const now = Date.now(); await ctx.db.patch("loans", loanId, { status, updatedAt: now, ...(status === "returned" ? { returnedAt: now } : {}) });
  await ctx.db.patch("tools", tool._id, { bookingVersion: tool.bookingVersion + 1 });
  await event(ctx, loanId, status, recipient);
} });

// Participants see only summarized automation records for their own loan.
export const activity = query({ args: { loanId: v.id("loans") }, handler: async (ctx, { loanId }) => {
  const user = await requireUser(ctx); const loan = await ctx.db.get("loans", loanId);
  if (!loan || (loan.borrowerId !== user._id && loan.lenderId !== user._id && user.role !== "admin")) throw new Error("Request not found or access denied");
  const events = await ctx.db.query("automationEvents").withIndex("by_loan", q => q.eq("loanId", loanId)).order("desc").take(20);
  const reminders = await ctx.db.query("reminders").withIndex("by_loan_date", q => q.eq("loanId", loanId)).order("desc").take(20);
  return [
    ...events.map(e => ({ kind: e.type, status: e.status, at: e.updatedAt })),
    ...reminders.map(r => ({ kind: "reminder", status: r.status, at: r.updatedAt })),
  ].sort((a, b) => b.at - a.at).slice(0, 20);
} });
