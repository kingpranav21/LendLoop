import { createHmac } from "node:crypto";
import { describe, expect, test } from "vitest";
import { readBoundedBody, signBody, verifyRequest } from "../convex/automationProtocol";

const secret = Buffer.alloc(32, 42).toString("base64");
const timestamp = "1900000000", nonce = Buffer.alloc(16, 7).toString("base64url"), keyId = "test-key", path = "/automation/events/result";
const body = new TextEncoder().encode('{ "message": "café" }');
const now = Number(timestamp) * 1000;
async function request(options: { content?: Uint8Array; signature?: string; nonce?: string; timestamp?: string; path?: string; omit?: boolean } = {}) {
  const signature = options.signature ?? await signBody(secret, keyId, options.timestamp ?? timestamp, options.nonce ?? nonce, path, body);
  return new Request(`https://example.test${options.path ?? path}`, { method: "POST", headers: { "content-type": "application/json", "x-lendloop-version": "v1", "x-lendloop-key-id": keyId, "x-lendloop-timestamp": options.timestamp ?? timestamp, "x-lendloop-nonce": options.nonce ?? nonce, ...(!options.omit ? { "x-lendloop-signature": signature } : {}) }, body: new Uint8Array(options.content ?? body) });
}
describe("automation request signing", () => {
  test("matches an independent HMAC implementation for exact UTF-8 bytes", async () => {
    const expected = createHmac("sha256", Buffer.from(secret, "base64")).update(`v1\n${keyId}\n${timestamp}\n${nonce}\nPOST\n${path}\n`).update(body).digest("hex");
    expect(await signBody(secret, keyId, timestamp, nonce, path, body)).toBe(expected);
    expect((await verifyRequest(await request(), path, keyId, secret, now)).body).toEqual(body);
  });
  test("rejects missing or invalid signatures, changed bytes, route and stale timestamps", async () => {
    for (const candidate of [await request({ omit: true }), await request({ signature: "0".repeat(64) }), await request({ content: new TextEncoder().encode('{"message":"café"}') }), await request({ path: path + "/other" }), await request({ timestamp: String(Number(timestamp) - 301) })]) {
      await expect(verifyRequest(candidate, path, keyId, secret, now)).rejects.toThrow();
    }
  });
  test("rejects oversized bodies before parsing", async () => {
    await expect(readBoundedBody(new Request("https://example.test", { method: "POST", body: new Uint8Array(16385) }))).rejects.toThrow("Body too large");
  });
});
