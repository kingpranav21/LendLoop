/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { signBody } from "../convex/automationProtocol";
const modules = import.meta.glob("../convex/**/*.ts");
const secret = Buffer.alloc(32, 19).toString("base64"), keyId = "fixture", path = "/automation/events/claim";
const nonce = (n: number) => Buffer.alloc(16, n).toString("base64url");
afterEach(() => { delete process.env.N8N_TO_CONVEX_KEY_ID; delete process.env.N8N_TO_CONVEX_SECRET; delete process.env.N8N_TO_CONVEX_PREVIOUS_KEY_ID; delete process.env.N8N_TO_CONVEX_PREVIOUS_SECRET; });
test("signed endpoint rejects invalid signatures and replays; fresh retries reach idempotent claims", async () => {
  process.env.N8N_TO_CONVEX_KEY_ID = keyId; process.env.N8N_TO_CONVEX_SECRET = secret;
  const t = convexTest(schema, modules), owner = t.withIdentity({ issuer: "test", subject: "owner" }), borrower = t.withIdentity({ issuer: "test", subject: "borrower" });
  await owner.mutation(api.users.ensureCurrentUser, {}); await borrower.mutation(api.users.ensureCurrentUser, {});
  const toolId = await owner.mutation(api.tools.create, { name: "Drill", category: "Power tools", condition: "Good", description: "Tool" });
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: date, endDate: date });
  const payload = JSON.stringify({ eventId: `${loanId}:created`, inboundKeyId: "source", inboundNonce: nonce(8), claimToken: nonce(9) });
  const timestamp = String(Math.floor(Date.now() / 1000));
  async function send(n: number, options?: { omit?: boolean; invalid?: boolean; body?: string; time?: string }) {
    const bytes = new TextEncoder().encode(payload); const ts = options?.time ?? timestamp;
    const signature = await signBody(secret, keyId, ts, nonce(n), path, bytes);
    return t.fetch(path, { method: "POST", headers: { "content-type": "application/json", "x-lendloop-version": "v1", "x-lendloop-key-id": keyId, "x-lendloop-timestamp": ts, "x-lendloop-nonce": nonce(n), ...(!options?.omit ? { "x-lendloop-signature": options?.invalid ? "0".repeat(64) : signature } : {}) }, body: options?.body ?? payload });
  }
  expect((await send(1, { omit: true })).status).toBe(401);
  expect((await send(1, { invalid: true })).status).toBe(401);
  expect((await send(1, { body: payload + " " })).status).toBe(401);
  expect((await send(1, { time: String(Number(timestamp) - 301) })).status).toBe(401);
  expect((await send(1)).status).toBe(200);
  expect((await send(1)).status).toBe(409);
  expect((await send(2)).status).toBe(409); // fresh transport nonce, repeated inbound nonce
});

test("accepts a configured previous key during rotation and rejects unknown keys", async () => {
  process.env.N8N_TO_CONVEX_KEY_ID = keyId; process.env.N8N_TO_CONVEX_SECRET = secret;
  const oldKey = Buffer.alloc(32, 21).toString("base64");
  process.env.N8N_TO_CONVEX_PREVIOUS_KEY_ID = "previous"; process.env.N8N_TO_CONVEX_PREVIOUS_SECRET = oldKey;
  const t = convexTest(schema, modules), route = "/automation/reminders/claim";
  const payload = JSON.stringify({ cursor: null, limit: 1, claimToken: nonce(7) });
  const ts = String(Math.floor(Date.now() / 1000));
  const mac = await signBody(oldKey, "previous", ts, nonce(6), route, new TextEncoder().encode(payload));
  const headers = { "content-type": "application/json", "x-lendloop-version": "v1", "x-lendloop-key-id": "previous", "x-lendloop-timestamp": ts, "x-lendloop-nonce": nonce(6), "x-lendloop-signature": mac };
  expect((await t.fetch(route, { method: "POST", headers, body: payload })).status).toBe(200);
  expect((await t.fetch(route, { method: "POST", headers: { ...headers, "x-lendloop-key-id": "unknown" }, body: payload })).status).toBe(401);
});
