import http from "node:http";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { createProxy } from "../scripts/webhook-proxy.mjs";
let proxy: http.Server, upstream: http.Server, origin: string;
describe("webhook path filter", () => {
  beforeAll(async () => {
    upstream = http.createServer((req, res) => { req.pipe(res); });
    await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
    const port = (upstream.address() as { port: number }).port;
    proxy = createProxy(`http://127.0.0.1:${port}`);
    await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(proxy.address() as { port: number }).port}`;
  });
  afterAll(() => { proxy?.close(); upstream?.close(); });
  test("forwards only the exact POST path and preserves bytes", async () => {
    const body = '{ "hello": "café" }';
    const response = await fetch(`${origin}/webhook/lendloop-events`, { method: "POST", body });
    expect(response.status).toBe(200); expect(await response.text()).toBe(body);
  });
  test("denies editor, API, test hooks, other methods, query strings, and large payloads", async () => {
    for (const path of ["/", "/rest/login", "/webhook-test/lendloop-events", "/webhook/lendloop-events?x=1", "/webhook/other"]) expect((await fetch(origin + path, { method: "POST" })).status).toBe(404);
    expect((await fetch(`${origin}/webhook/lendloop-events`)).status).toBe(404);
    expect((await fetch(`${origin}/webhook/lendloop-events`, { method: "POST", body: "x".repeat(16385) })).status).toBe(413);
  });
});
