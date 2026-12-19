// Protocol v1: sign the exact bytes, method, and route; never parse before verification.
const encoder = new TextEncoder();
export const MAX_BODY_BYTES = 16 * 1024;
const keyIdPattern = /^[A-Za-z0-9_-]{1,64}$/;
const noncePattern = /^[A-Za-z0-9_-]{22,86}$/;
const timestampPattern = /^(0|[1-9][0-9]{0,15})$/;
const signaturePattern = /^[a-f0-9]{64}$/;
const pathPattern = /^\/[A-Za-z0-9/_-]+$/;

function decodeBase64(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function nonceValid(nonce: string) {
  if (!noncePattern.test(nonce)) return false;
  try {
    const b64 = nonce.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = decodeBase64(b64 + "=".repeat((4 - b64.length % 4) % 4));
    const canonical = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return bytes.length >= 16 && bytes.length <= 64 && canonical === nonce;
  } catch { return false; }
}
function keyBytes(secret: string) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(secret)) throw new Error("Invalid signing configuration");
  const bytes = decodeBase64(secret);
  if (bytes.length < 32 || btoa(String.fromCharCode(...bytes)) !== secret) throw new Error("Invalid signing configuration");
  return bytes;
}
function prefix(keyId: string, timestamp: string, nonce: string, method: string, path: string) {
  if (!keyIdPattern.test(keyId) || !timestampPattern.test(timestamp) || !nonceValid(nonce) || method !== "POST" || !pathPattern.test(path)) throw new Error("Invalid signing input");
  return encoder.encode(`v1\n${keyId}\n${timestamp}\n${nonce}\n${method}\n${path}\n`);
}
function signedBytes(header: Uint8Array, body: Uint8Array) {
  const bytes = new Uint8Array(header.length + body.length); bytes.set(header); bytes.set(body, header.length); return bytes;
}
export async function signBody(secret: string, keyId: string, timestamp: string, nonce: string, path: string, body: Uint8Array) {
  if (body.length > MAX_BODY_BYTES) throw new Error("Body too large");
  const key = await crypto.subtle.importKey("raw", keyBytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, signedBytes(prefix(keyId, timestamp, nonce, "POST", path), body));
  return Array.from(new Uint8Array(signature), b => b.toString(16).padStart(2, "0")).join("");
}
export async function readBoundedBody(request: Request) {
  const length = request.headers.get("content-length");
  if (length && (!/^(0|[1-9][0-9]*)$/.test(length) || Number(length) > MAX_BODY_BYTES)) throw new Error("Body too large");
  const reader = request.body?.getReader(); if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = []; let total = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    total += value.length; if (total > MAX_BODY_BYTES) { await reader.cancel(); throw new Error("Body too large"); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}
export async function verifyRequest(request: Request, path: string, keyId: string, secret: string, now = Date.now()) {
  const url = new URL(request.url);
  if (request.method !== "POST" || url.pathname !== path || url.search || !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? "")) throw new Error("Invalid request");
  const version = request.headers.get("x-lendloop-version"), id = request.headers.get("x-lendloop-key-id");
  const timestamp = request.headers.get("x-lendloop-timestamp") ?? "", nonce = request.headers.get("x-lendloop-nonce") ?? "", signature = request.headers.get("x-lendloop-signature") ?? "";
  if (version !== "v1" || id !== keyId || !keyIdPattern.test(keyId) || !timestampPattern.test(timestamp) || !nonceValid(nonce) || !signaturePattern.test(signature) || Math.abs(Math.floor(now / 1000) - Number(timestamp)) > 300) throw new Error("Invalid authentication");
  const body = await readBoundedBody(request);
  const key = await crypto.subtle.importKey("raw", keyBytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const mac = new Uint8Array(signature.match(/../g)!.map(part => parseInt(part, 16)));
  if (!await crypto.subtle.verify("HMAC", key, mac, signedBytes(prefix(keyId, timestamp, nonce, "POST", path), body))) throw new Error("Invalid authentication");
  return { body, nonce, keyId };
}
