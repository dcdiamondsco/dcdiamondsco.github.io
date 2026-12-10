// Local preview server with a fake account backend, so /account?start=design can be walked through offline.
// Run:  node dev-server.mjs   then open http://localhost:8000/account?start=design
import http from "http"; import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 8000;
const types = { ".html":"text/html; charset=utf-8", ".css":"text/css", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".webp":"image/webp", ".png":"image/png", ".jpg":"image/jpeg", ".jpeg":"image/jpeg", ".svg":"image/svg+xml", ".mp4":"video/mp4", ".ico":"image/x-icon", ".xml":"application/xml", ".txt":"text/plain", ".webmanifest":"application/manifest+json" };
const send = (res, code, body, type = "application/json") => { res.writeHead(code, { "content-type": type }); res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
let customer = { name: "", email: "preview@whatsapp.ladfox.invalid", phone: "", ringFor: "", ringName: "" };
http.createServer((req, res) => {
  const url = new URL(req.url, "http://x"); let p = decodeURIComponent(url.pathname);
  if (p.startsWith("/.netlify/functions/")) {
    const fn = p.split("/").pop(); let raw = "";
    req.on("data", (c) => raw += c); req.on("end", () => {
      let b = {}; try { b = JSON.parse(raw || "{}"); } catch {}
      if (fn === "account-auth") return send(res, 200, { ok: true, instant: true });
      if (fn === "account") {
        if (req.method === "POST" && b.action === "ring-for") { customer.ringFor = b.ringFor || ""; customer.ringName = b.ringName || ""; }
        if (req.method === "POST") return send(res, 200, { ok: true });
        return send(res, 200, { customer, projects: [] });
      }
      if (fn === "save-design") return send(res, 200, { ok: true, designs: [] });
      return send(res, 200, { ok: true });
    });
    return;
  }
  if (p.endsWith("/")) p += "index.html";
  let f = path.join(root, p);
  if (!f.startsWith(root)) return send(res, 403, "no", "text/plain");
  if (!fs.existsSync(f) && fs.existsSync(f + ".html")) f += ".html";
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, "Not found", "text/plain");
  send(res, 200, fs.readFileSync(f), types[path.extname(f).toLowerCase()] || "application/octet-stream");
}).listen(port, () => console.log("LADFOX preview on http://localhost:" + port));
