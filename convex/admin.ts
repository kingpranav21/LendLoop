import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./access";
import { pageSize } from "./domain";
import { removeTool } from "./tools";

export const loans = query({ args: { paginationOpts: paginationOptsValidator }, handler: async (ctx, { paginationOpts }) => {
  await requireAdmin(ctx); pageSize(paginationOpts.numItems);
  const result = await ctx.db.query("loans").order("desc").paginate(paginationOpts);
  return { ...result, page: await Promise.all(result.page.map(async l => ({ id: l._id, toolName: (await ctx.db.get("tools", l.toolId))?.name ?? "Removed tool", startDate: l.startDate, endDate: l.endDate, status: l.status, updatedAt: l.updatedAt }))) };
} });
export const users = query({ args: { paginationOpts: paginationOptsValidator }, handler: async (ctx, { paginationOpts }) => {
  await requireAdmin(ctx); pageSize(paginationOpts.numItems);
  const result = await ctx.db.query("users").order("desc").paginate(paginationOpts);
  return { ...result, page: result.page.map(u => ({ id: u._id, trustedLender: u.trustedLender })) };
} });
export const setTrusted = mutation({ args: { userId: v.id("users"), trusted: v.boolean() }, handler: async (ctx, { userId, trusted }) => {
  await requireAdmin(ctx); if (!await ctx.db.get("users", userId)) throw new Error("User not found");
  await ctx.db.patch("users", userId, { trustedLender: trusted });
} });
export const removeListing = mutation({ args: { toolId: v.id("tools") }, handler: async (ctx, { toolId }) => {
  await requireAdmin(ctx); const tool = await ctx.db.get("tools", toolId); if (!tool) throw new Error("Listing not found"); await removeTool(ctx, tool);
} });
