/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";
const modules = import.meta.glob("../convex/**/*.ts");
test("replay claims are scoped, durable and permit a fresh retry", async () => {
  const t = convexTest(schema, modules);
  const claim = { direction: "n8n-to-convex" as const, keyId: "key-1", nonce: "AAAAAAAAAAAAAAAAAAAAAA" };
  expect(await t.mutation(internal.automationReplay.consume, claim)).toBe("accepted");
  expect(await t.mutation(internal.automationReplay.consume, claim)).toBe("replay");
  expect(await t.mutation(internal.automationReplay.consume, { ...claim, nonce: "AQAAAAAAAAAAAAAAAAAAAA" })).toBe("accepted");
  expect(await t.mutation(internal.automationReplay.consume, { ...claim, direction: "convex-to-n8n" })).toBe("accepted");
  expect(await t.mutation(internal.automationReplay.cleanup, {})).toBe(0);
});
test("signed callers are limited per key without permitting replay", async () => {
  const t = convexTest(schema, modules), keyId = "limited";
  for (let i = 0; i < 240; i++) {
    const nonce = Buffer.from(`fixture-${String(i).padStart(16, "0")}`).toString("base64url");
    expect(await t.mutation(internal.automationReplay.consume, { direction: "n8n-to-convex", keyId, nonce })).toBe("accepted");
  }
  expect(await t.mutation(internal.automationReplay.consume, { direction: "n8n-to-convex", keyId, nonce: Buffer.from("fixture-over-limit-00000").toString("base64url") })).toBe("limited");
});
