/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, expect, test } from "vitest";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { signBody } from "../convex/automationProtocol";
const modules = import.meta.glob("../convex/**/*.ts");
const secret = Buffer.alloc(32, 19).toString("base64"), keyId = "fixture", path = "/automation/events/claim";
const nonce = (n: number) => Buffer.alloc(16, n).toString("base64url");
const routes = ["/automation/events/claim", "/automation/events/mock", "/automation/events/result", "/automation/reminders/claim", "/automation/reminders/mock", "/automation/reminders/result"] as const;
afterEach(() => { delete process.env.N8N_TO_CONVEX_KEY_ID; delete process.env.N8N_TO_CONVEX_SECRET; delete process.env.N8N_TO_CONVEX_PREVIOUS_KEY_ID; delete process.env.N8N_TO_CONVEX_PREVIOUS_SECRET; delete process.env.CONVEX_TO_N8N_SECRET; });
async function signed(t: ReturnType<typeof convexTest>, path: string, payload: string, n: number) {
  const ts = String(Math.floor(Date.now() / 1000)), bytes = new TextEncoder().encode(payload);
  const signature = await signBody(secret, keyId, ts, nonce(n), path, bytes);
  return t.fetch(path, { method: "POST", headers: { "content-type": "application/json", "x-lendloop-version": "v1", "x-lendloop-key-id": keyId, "x-lendloop-timestamp": ts, "x-lendloop-nonce": nonce(n), "x-lendloop-signature": signature }, body: payload });
}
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

test("unsigned or misconfigured HTTP routes fail closed on every automation path", async () => {
  const t = convexTest(schema, modules);
  for (const route of routes) {
    expect((await t.fetch(route, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(503);
  }
  process.env.N8N_TO_CONVEX_KEY_ID = keyId; process.env.N8N_TO_CONVEX_SECRET = secret;
  for (const route of routes) {
    expect((await t.fetch(route, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await t.fetch(`${route}?x=1`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(401);
    expect((await t.fetch(route, { method: "GET" })).status).toBe(404);
  }
  process.env.CONVEX_TO_N8N_SECRET = secret;
  expect((await t.fetch("/automation/events/claim", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status).toBe(503);
});

test("signed HTTP claim, mock and result are idempotent with a fresh retry nonce", async () => {
  process.env.N8N_TO_CONVEX_KEY_ID = keyId; process.env.N8N_TO_CONVEX_SECRET = secret;
  const t = convexTest(schema, modules), owner = t.withIdentity({ issuer: "test", subject: "owner" }), borrower = t.withIdentity({ issuer: "test", subject: "borrower" });
  await owner.mutation(api.users.ensureCurrentUser, {}); await borrower.mutation(api.users.ensureCurrentUser, {});
  const toolId = await owner.mutation(api.tools.create, { name: "Drill", category: "Power tools", condition: "Good", description: "Tool" });
  const date = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const loanId = await borrower.mutation(api.loans.request, { toolId, startDate: date, endDate: date });
  const eventId = `${loanId}:created`, claimToken = nonce(11);
  expect((await signed(t, "/automation/events/claim", JSON.stringify({ eventId, inboundKeyId: "source", inboundNonce: nonce(12), claimToken }), 13)).status).toBe(200);
  expect((await signed(t, "/automation/events/mock", JSON.stringify({ eventId, claimToken, extra: true }), 14)).status).toBe(400);
  expect((await signed(t, "/automation/events/mock", JSON.stringify({ eventId, claimToken }), 15)).status).toBe(200);
  const result = await signed(t, "/automation/events/result", JSON.stringify({ eventId, claimToken, outcome: "sent" }), 16);
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ status: "sent" });
  const retry = await signed(t, "/automation/events/claim", JSON.stringify({ eventId, inboundKeyId: "source", inboundNonce: nonce(17), claimToken: nonce(18) }), 19);
  expect(retry.status).toBe(200);
  expect(await retry.json()).toEqual({ status: "sent" });
  expect((await t.run(async ctx => ctx.db.query("mockNotifications").collect()))).toHaveLength(1);
  const reminders = await signed(t, "/automation/reminders/claim", JSON.stringify({ cursor: null, limit: 1, claimToken: nonce(20) }), 21);
  expect(reminders.status).toBe(200);
  expect(await reminders.json()).toMatchObject({ claims: [], done: true });
});
