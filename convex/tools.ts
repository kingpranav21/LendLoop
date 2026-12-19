import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { mutation, query, type MutationCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { requireUser } from "./access";
import { blocksToday, consumeRate, event, listingInput, openLoans, pageSize, todayUTC, OPEN_LIMIT } from "./domain";

const fields = { name: v.string(), category: v.string(), condition: v.string(), description: v.string() };
async function available(ctx: Parameters<typeof openLoans>[0], tool: Doc<"tools">) {
  return !(await openLoans(ctx, tool._id, "approved")).some(l => blocksToday(l, todayUTC()));
}
export const publicList = query({
  args: { paginationOpts: paginationOptsValidator, refresh: v.string() },
  handler: async (ctx, { paginationOpts, refresh }) => {
    pageSize(paginationOpts.numItems);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(refresh)) throw new Error("Invalid refresh date");
    const result = await ctx.db.query("tools").withIndex("by_deleted_category", q => q.eq("deletedAt", undefined)).paginate(paginationOpts);
    const page = await Promise.all(result.page.map(async tool => await available(ctx, tool) ? { name: tool.name, category: tool.category } : null));
    return { ...result, page: page.filter((item): item is { name: string; category: string } => item !== null) };
  },
});
export const browse = query({
  args: { paginationOpts: paginationOptsValidator, category: v.optional(v.string()), refresh: v.string() },
  handler: async (ctx, { paginationOpts, category, refresh }) => {
    const user = await requireUser(ctx); pageSize(paginationOpts.numItems);
    if (category && !["Power tools", "Hand tools", "Garden", "Kitchen", "Camping", "Cleaning", "Other"].includes(category)) throw new Error("Invalid category");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(refresh)) throw new Error("Invalid refresh date");
    const result = await ctx.db.query("tools").withIndex("by_deleted_category", q => category ? q.eq("deletedAt", undefined).eq("category", category) : q.eq("deletedAt", undefined)).paginate(paginationOpts);
    const page = await Promise.all(result.page.map(async tool => {
      const owner = await ctx.db.get("users", tool.ownerId);
      return { id: tool._id, name: tool.name, category: tool.category, condition: tool.condition, description: tool.description, available: await available(ctx, tool), trusted: owner?.trustedLender ?? false, own: user._id === tool.ownerId, ...(user.role === "admin" ? { lenderId: tool.ownerId } : {}) };
    }));
    return { ...result, page };
  },
});
export const mine = query({
  args: { paginationOpts: paginationOptsValidator, refresh: v.string() },
  handler: async (ctx, { paginationOpts, refresh }) => {
    const user = await requireUser(ctx); pageSize(paginationOpts.numItems);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(refresh)) throw new Error("Invalid refresh date");
    const result = await ctx.db.query("tools").withIndex("by_owner", q => q.eq("ownerId", user._id)).order("desc").paginate(paginationOpts);
    const active = result.page.filter(t => t.deletedAt === undefined);
    return { ...result, page: await Promise.all(active.map(async tool => ({ id: tool._id, name: tool.name, category: tool.category, condition: tool.condition, description: tool.description, available: await available(ctx, tool), pending: (await openLoans(ctx, tool._id, "pending")).length }))) };
  },
});
export const create = mutation({ args: fields, handler: async (ctx, args) => {
  const user = await requireUser(ctx); const input = listingInput(args); await consumeRate(ctx, user, "listingRate"); return ctx.db.insert("tools", { ...input, ownerId: user._id, bookingVersion: 0 });
} });
export const update = mutation({ args: { id: v.id("tools"), ...fields }, handler: async (ctx, { id, ...input }) => {
  const user = await requireUser(ctx); const tool = await ctx.db.get("tools", id);
  if (!tool || tool.ownerId !== user._id || tool.deletedAt !== undefined) throw new Error("Listing not found or access denied");
  await ctx.db.patch("tools", id, { ...listingInput(input), bookingVersion: tool.bookingVersion + 1 });
} });
export async function removeTool(ctx: MutationCtx, tool: Doc<"tools">) {
  if (tool.deletedAt !== undefined) throw new Error("Listing not found");
  if ((await openLoans(ctx, tool._id, "approved")).length) throw new Error("This listing has an approved loan. Mark it returned before removing it.");
  const pending = await openLoans(ctx, tool._id, "pending");
  if (pending.length > OPEN_LIMIT) throw new Error("Too many pending requests to remove this listing safely");
  const now = Date.now();
  for (const loan of pending) {
    await ctx.db.patch("loans", loan._id, { status: "cancelled", updatedAt: now });
    await event(ctx, loan._id, "cancelled", loan.borrowerId);
  }
  await ctx.db.patch("tools", tool._id, { deletedAt: now, bookingVersion: tool.bookingVersion + 1 });
}
export const remove = mutation({ args: { id: v.id("tools") }, handler: async (ctx, { id }) => {
  const user = await requireUser(ctx); const tool = await ctx.db.get("tools", id);
  if (!tool || tool.ownerId !== user._id || tool.deletedAt !== undefined) throw new Error("Listing not found or access denied"); await removeTool(ctx, tool);
} });
