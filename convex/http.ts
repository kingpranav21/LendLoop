import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { verifyRequest } from "./automationProtocol";

const router = httpRouter();
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
function parse(body: Uint8Array, keys: string[]) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(body);
  const value: unknown = JSON.parse(text);
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid body");
  const obj = value as Record<string, unknown>;
  if (Object.keys(obj).sort().join(",") !== [...keys].sort().join(",")) throw new Error("Invalid fields");
  return obj;
}
function str(value: unknown, max = 256) { if (typeof value !== "string" || value.length < 1 || value.length > max) throw new Error("Invalid value"); return value; }

for (const path of ["/automation/events/claim", "/automation/events/mock", "/automation/events/result", "/automation/reminders/claim", "/automation/reminders/mock", "/automation/reminders/result"] as const) {
  router.route({ path, method: "POST", handler: httpAction(async (ctx, request) => {
    const currentId = process.env.N8N_TO_CONVEX_KEY_ID, currentSecret = process.env.N8N_TO_CONVEX_SECRET;
    const previousId = process.env.N8N_TO_CONVEX_PREVIOUS_KEY_ID, previousSecret = process.env.N8N_TO_CONVEX_PREVIOUS_SECRET;
    if (!currentId || !currentSecret || (!!previousId !== !!previousSecret) || (previousId && previousId === currentId) || currentSecret === process.env.CONVEX_TO_N8N_SECRET || (previousSecret && previousSecret === process.env.CONVEX_TO_N8N_SECRET)) return json({ error: "unavailable" }, 503);
    const requested = request.headers.get("x-lendloop-key-id");
    const keyId = requested === currentId ? currentId : requested === previousId ? previousId : undefined;
    const secret = keyId === currentId ? currentSecret : keyId === previousId ? previousSecret : undefined;
    if (!keyId || !secret) return json({ error: "unauthorized" }, 401);
    let verified;
    try { verified = await verifyRequest(request, path, keyId, secret); } catch { return json({ error: "unauthorized" }, 401); }
    try {
      const fresh = await ctx.runMutation(internal.automationReplay.consume, { direction: "n8n-to-convex", keyId: verified.keyId, nonce: verified.nonce });
      if (fresh === "replay") return json({ error: "conflict" }, 409);
      if (fresh === "limited") return json({ error: "rate limited" }, 429);
      if (path === "/automation/events/claim") {
        const obj = parse(verified.body, ["eventId", "inboundKeyId", "inboundNonce", "claimToken"]);
        const result = await ctx.runMutation(internal.automationStore.claimEvent, { eventId: str(obj.eventId, 160), inboundKeyId: str(obj.inboundKeyId, 64), inboundNonce: str(obj.inboundNonce, 86), claimToken: str(obj.claimToken, 86) });
        return result.status === "replay" || result.status === "busy" ? json({ error: "conflict" }, 409) : result.status === "missing" ? json({ error: "not found" }, 404) : json(result);
      }
      if (path === "/automation/events/mock") {
        const obj = parse(verified.body, ["eventId", "claimToken"]);
        return json(await ctx.runMutation(internal.automationStore.emitEventMock, { eventId: str(obj.eventId, 160), claimToken: str(obj.claimToken, 86) }));
      }
      if (path === "/automation/events/result") {
        const obj = parse(verified.body, ["eventId", "claimToken", "outcome"]);
        if (obj.outcome !== "sent" && obj.outcome !== "failed") throw new Error("Invalid outcome");
        return json(await ctx.runMutation(internal.automationStore.eventResult, { eventId: str(obj.eventId, 160), claimToken: str(obj.claimToken, 86), outcome: obj.outcome }));
      }
      if (path === "/automation/reminders/claim") {
        const obj = parse(verified.body, ["cursor", "limit", "claimToken"]);
        if ((obj.cursor !== null && typeof obj.cursor !== "string") || typeof obj.limit !== "number") throw new Error("Invalid batch");
        return json(await ctx.runMutation(internal.automationStore.claimReminders, { cursor: obj.cursor, limit: obj.limit, claimToken: str(obj.claimToken, 86) }));
      }
      if (path === "/automation/reminders/mock") {
        const obj = parse(verified.body, ["reminderId", "claimToken"]);
        return json(await ctx.runMutation(internal.automationStore.emitReminderMock, { reminderId: str(obj.reminderId, 128) as Id<"reminders">, claimToken: str(obj.claimToken, 86) }));
      }
      const obj = parse(verified.body, ["reminderId", "claimToken", "outcome"]);
      if (obj.outcome !== "sent" && obj.outcome !== "failed") throw new Error("Invalid outcome");
      return json(await ctx.runMutation(internal.automationStore.reminderResult, { reminderId: str(obj.reminderId, 128) as Id<"reminders">, claimToken: str(obj.claimToken, 86), outcome: obj.outcome }));
    } catch { return json({ error: "invalid request or conflict" }, 400); }
  }) });
}
export default router;
