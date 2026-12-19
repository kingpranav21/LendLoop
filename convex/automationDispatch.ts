import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { signBody } from "./automationProtocol";

function randomToken() { const bytes = crypto.getRandomValues(new Uint8Array(16)); return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
export const send = internalAction({
  args: { eventId: v.string() },
  handler: async (ctx, { eventId }) => {
    const dispatchToken = randomToken();
    const event = await ctx.runMutation(internal.automationDelivery.reserve, { eventId, dispatchToken });
    if (!event) return;
    let accepted = false;
    try {
      const url = process.env.CONVEX_TO_N8N_WEBHOOK_URL, keyId = process.env.CONVEX_TO_N8N_KEY_ID, secret = process.env.CONVEX_TO_N8N_SECRET;
      if (!url || !keyId || !secret || secret === process.env.N8N_TO_CONVEX_SECRET || secret === process.env.N8N_TO_CONVEX_PREVIOUS_SECRET) throw new Error("invalid_config");
      const target = new URL(url), path = "/webhook/lendloop-events";
      if (target.protocol !== "https:" || target.pathname !== path || target.search || target.hash || target.username || target.password) throw new Error("invalid_url");
      const body = new TextEncoder().encode(JSON.stringify(event));
      const timestamp = String(Math.floor(Date.now() / 1000)), nonce = randomToken();
      const signature = await signBody(secret, keyId, timestamp, nonce, path, body);
      const response = await fetch(target, { method: "POST", headers: { "content-type": "application/json", "x-lendloop-version": "v1", "x-lendloop-key-id": keyId, "x-lendloop-timestamp": timestamp, "x-lendloop-nonce": nonce, "x-lendloop-signature": signature }, body, signal: AbortSignal.timeout(45000), redirect: "error" });
      accepted = response.ok;
    } catch { accepted = false; }
    await ctx.runMutation(internal.automationDelivery.finish, { eventId, dispatchToken, accepted });
  },
});
