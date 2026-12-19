import http from "node:http";
import { pathToFileURL } from "node:url";

const path = "/webhook/lendloop-events";
const maximumBytes = 16384;
export function createProxy(upstream = "http://127.0.0.1:5678") {
  return http.createServer((req, res) => {
    if (req.method !== "POST" || req.url !== path) { res.writeHead(404).end(); return; }
    const length = req.headers["content-length"];
    if (length && (!/^(0|[1-9][0-9]*)$/.test(length) || Number(length) > maximumBytes)) { res.writeHead(413).end(); return; }
    const chunks = []; let size = 0; let rejected = false;
    req.on("data", chunk => { size += chunk.length; if (size > maximumBytes) { rejected = true; res.writeHead(413).end(); req.destroy(); } else chunks.push(chunk); });
    req.on("end", () => {
      if (rejected) return;
      const body = Buffer.concat(chunks);
      const headers = { ...req.headers, host: new URL(upstream).host, "content-length": String(body.length) };
      delete headers["transfer-encoding"]; delete headers.connection;
      const out = http.request(new URL(path, upstream), { method: "POST", headers, timeout: 45000 }, response => {
        res.writeHead(response.statusCode ?? 502, { "content-type": response.headers["content-type"] ?? "application/json" });
        response.pipe(res);
      });
      out.on("timeout", () => out.destroy());
      out.on("error", () => { if (!res.headersSent) res.writeHead(502).end(); else res.destroy(); });
      out.end(body);
    });
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const host = process.env.LENDLOOP_LISTEN_HOST ?? "127.0.0.1";
  const upstream = process.env.LENDLOOP_N8N_UPSTREAM ?? "http://127.0.0.1:5678";
  createProxy(upstream).listen(5688, host, () => console.log("Webhook path filter listening on port 5688"));
}
