import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { internal } from "./_generated/api";

export const categories = ["Power tools", "Hand tools", "Garden", "Kitchen", "Camping", "Cleaning", "Other"] as const;
export const conditions = ["Like new", "Good", "Fair", "Well used"] as const;
export const OPEN_LIMIT = 100;
type Ctx = QueryCtx | MutationCtx;

export function cleanText(value: string, label: string, max: number) {
  const cleaned = value.trim();
  if (!cleaned || cleaned.length > max) throw new Error(`${label} must be between 1 and ${max} characters`);
  return cleaned;
}
export function listingInput(input: { name: string; category: string; condition: string; description: string }) {
  const name = cleanText(input.name, "Name", 80);
  const description = cleanText(input.description, "Description", 500);
  if (!(categories as readonly string[]).includes(input.category)) throw new Error("Choose a valid category");
  if (!(conditions as readonly string[]).includes(input.condition)) throw new Error("Choose a valid condition");
  return { name, description, category: input.category, condition: input.condition };
}
export function todayUTC() { return new Date().toISOString().slice(0, 10); }
function parseDate(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Enter valid dates");
  const time = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) throw new Error("Enter valid dates");
  return time;
}
export function validateDates(start: string, end: string) {
  const a = parseDate(start), b = parseDate(end), now = parseDate(todayUTC());
  if (a < now) throw new Error("Start date cannot be in the past (UTC)");
  if (b < a) throw new Error("End date must be on or after the start date");
  if (b - a > 30 * 86400000) throw new Error("A request may span at most 31 days");
  if (a - now > 365 * 86400000) throw new Error("Start date must be within one year");
}
export function blocksToday(loan: Doc<"loans">, today: string) {
  return loan.status === "approved" && loan.startDate <= today;
}
export function conflicts(loan: Doc<"loans">, start: string, end: string, today: string) {
  return loan.status === "approved" && ((loan.startDate <= end && start <= loan.endDate) || loan.endDate < today);
}
export async function openLoans(ctx: Ctx, toolId: Id<"tools">, status: "pending" | "approved") {
  return ctx.db.query("loans").withIndex("by_tool_status_start", q => q.eq("toolId", toolId).eq("status", status)).take(OPEN_LIMIT + 1);
}
export async function event(ctx: MutationCtx, loanId: Id<"loans">, type: string, recipientId: Id<"users">) {
  const now = Date.now();
  const eventId = `${loanId}:${type}`;
  await ctx.db.insert("automationEvents", { eventId, type, loanId, recipientId, status: "pending", attempts: 0, nextAttemptAt: now, createdAt: now, updatedAt: now });
  if (process.env.AUTOMATION_DISPATCH_ENABLED === "true") await ctx.scheduler.runAfter(0, internal.automationDispatch.send, { eventId });
}
export function pageSize(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 50) throw new Error("Invalid page size");
}

// Counters and business writes commit together; rejected attempts do not increment.
export async function consumeRate(ctx: MutationCtx, user: Doc<"users">, kind: "listingRate" | "requestRate") {
  const now = Date.now();
  const limit = kind === "listingRate" ? 10 : 20;
  const old = user[kind];
  const current = old && now >= old.start && now - old.start < 3600000 ? old : { start: now, count: 0 };
  if (current.count >= limit) throw new Error("Too many submissions. Please try again later.");
  await ctx.db.patch("users", user._id, { [kind]: { start: current.start, count: current.count + 1 } });
}
