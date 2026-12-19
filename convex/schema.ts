import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    issuer: v.string(), subject: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trustedLender: v.boolean(),
    listingRate: v.optional(v.object({ start: v.number(), count: v.number() })),
    requestRate: v.optional(v.object({ start: v.number(), count: v.number() })),
  }).index("by_identity", ["issuer", "subject"]),
  roleAudit: defineTable({
    targetId: v.id("users"), operator: v.string(), oldRole: v.union(v.literal("user"), v.literal("admin")),
    newRole: v.union(v.literal("user"), v.literal("admin")), changedAt: v.number(),
  }).index("by_target", ["targetId"]),
  tools: defineTable({
    ownerId: v.id("users"), name: v.string(), category: v.string(),
    condition: v.string(), description: v.string(), deletedAt: v.optional(v.number()),
    bookingVersion: v.number(),
  }).index("by_owner", ["ownerId"]).index("by_deleted_category", ["deletedAt", "category"]),
  loans: defineTable({
    toolId: v.id("tools"), lenderId: v.id("users"), borrowerId: v.id("users"),
    startDate: v.string(), endDate: v.string(),
    status: v.union(v.literal("pending"), v.literal("approved"), v.literal("declined"), v.literal("cancelled"), v.literal("returned")),
    updatedAt: v.number(), returnedAt: v.optional(v.number()),
  }).index("by_tool_status_start", ["toolId", "status", "startDate"])
    .index("by_borrower_status", ["borrowerId", "status"])
    .index("by_lender_status", ["lenderId", "status"])
    .index("by_status_end", ["status", "endDate"]),
  automationEvents: defineTable({
    eventId: v.string(), type: v.string(), loanId: v.id("loans"), recipientId: v.id("users"),
    status: v.union(v.literal("pending"), v.literal("processing"), v.literal("sent"), v.literal("failed")),
    attempts: v.number(), nextAttemptAt: v.optional(v.number()), leaseUntil: v.optional(v.number()),
    lastErrorCode: v.optional(v.string()), claimToken: v.optional(v.string()),
    dispatchAttempts: v.optional(v.number()), dispatchLeaseUntil: v.optional(v.number()), dispatchToken: v.optional(v.string()), createdAt: v.number(), updatedAt: v.number(),
  }).index("by_event_id", ["eventId"]).index("by_status_next_attempt", ["status", "nextAttemptAt"]).index("by_loan", ["loanId"]),
  reminders: defineTable({
    loanId: v.id("loans"), reminderDate: v.string(),
    status: v.union(v.literal("claimed"), v.literal("sent"), v.literal("failed")),
    claimToken: v.string(), leaseUntil: v.number(), attempts: v.number(), createdAt: v.number(), updatedAt: v.number(),
  }).index("by_loan_date", ["loanId", "reminderDate"]).index("by_status_lease", ["status", "leaseUntil"]),
  mockNotifications: defineTable({
    operationId: v.string(), recipientId: v.id("users"), type: v.string(), emittedAt: v.number(),
  }).index("by_operation", ["operationId"]),
  automationRateLimits: defineTable({ keyId: v.string(), direction: v.string(), start: v.number(), count: v.number() }).index("by_key", ["direction", "keyId"]),
  webhookNonces: defineTable({
    direction: v.string(), keyId: v.string(), nonce: v.string(), expiresAt: v.number(),
  }).index("by_direction_key_nonce", ["direction", "keyId", "nonce"]).index("by_expiry", ["expiresAt"]),
});
