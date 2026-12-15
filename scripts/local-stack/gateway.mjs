// 로컬 테스트용 '작은 Supabase' 입구(:54321).
// /auth/v1 → GoTrue, /rest/v1 → PostgREST, /storage/v1 → 아래의 아주 단순한 파일 저장소 흉내(서명 주소만).
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import http from "node:http";
import { dirname, join } from "node:path";

const routes = [["/auth/v1", 9999], ["/rest/v1", 3001]];
const DIR = join(process.env.STACK_DIR || "/tmp/mes-stack", "storage");
const tokens = new Map(); // token → { kind: "upload"|"download", key }
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

const send = (res, code, body, headers = {}) => {
  res.writeHead(code, { "content-type": "application/json", ...cors, ...headers });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const readBody = (req) => new Promise((ok) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => ok(Buffer.concat(c))); });
const fileOf = (key) => join(DIR, key);

async function storage(req, res, url) {
  const p = decodeURIComponent(url.pathname.slice("/storage/v1".length));
  let m;
  if (req.method === "POST" && (m = p.match(/^\/object\/upload\/sign\/(.+)$/))) {
    const token = randomUUID();
    tokens.set(token, { kind: "upload", key: m[1] });
    return send(res, 200, { url: `/object/upload/sign/${encodeURI(m[1])}?token=${token}` });
  }
  if (req.method === "PUT" && (m = p.match(/^\/object\/upload\/sign\/(.+)$/))) {
    const tk = tokens.get(url.searchParams.get("token"));
    if (!tk || tk.kind !== "upload" || tk.key !== m[1]) return send(res, 400, { statusCode: "403", error: "InvalidSignature", message: "bad token" });
    const buf = await readBody(req);
    let data = buf, mime = req.headers["content-type"] || "application/octet-stream";
    if (mime.startsWith("multipart/form-data")) {
      const fd = await new Response(buf, { headers: { "content-type": mime } }).formData();
      const file = [...fd.values()].find((v) => typeof v === "object");
      data = Buffer.from(await file.arrayBuffer());
      mime = file.type || "application/octet-stream";
    }
    mkdirSync(dirname(fileOf(m[1])), { recursive: true });
    writeFileSync(fileOf(m[1]), data);
    writeFileSync(fileOf(m[1]) + ".mime", mime);
    tokens.delete(url.searchParams.get("token"));
    return send(res, 200, { Key: m[1] });
  }
  if (req.method === "GET" && (m = p.match(/^\/object\/info\/(.+)$/))) {
    if (!existsSync(fileOf(m[1]))) return send(res, 404, { statusCode: "404", error: "not_found", message: "Object not found" });
    const st = statSync(fileOf(m[1]));
    return send(res, 200, { name: m[1], size: st.size, content_type: readFileSync(fileOf(m[1]) + ".mime", "utf8") });
  }
  // 여러 파일 한 번에 서명 (createSignedUrls): POST /object/sign/{bucket}  body {expiresIn, paths}
  if (req.method === "POST" && (m = p.match(/^\/object\/sign\/([^/]+)$/))) {
    const body = JSON.parse((await readBody(req)).toString() || "{}");
    return send(res, 200, (body.paths ?? []).map((path) => {
      const key = `${m[1]}/${path}`;
      if (!existsSync(fileOf(key))) return { path, error: "Object not found", signedURL: null };
      const token = randomUUID();
      tokens.set(token, { kind: "download", key });
      return { path, error: null, signedURL: `/object/sign/${key}?token=${token}` };
    }));
  }
  if (req.method === "POST" && (m = p.match(/^\/object\/sign\/(.+)$/))) {
    if (!existsSync(fileOf(m[1]))) return send(res, 404, { statusCode: "404", error: "not_found", message: "Object not found" });
    const token = randomUUID();
    tokens.set(token, { kind: "download", key: m[1] });
    return send(res, 200, { signedURL: `/object/sign/${m[1]}?token=${token}` });
  }
  if (req.method === "GET" && (m = p.match(/^\/object\/sign\/(.+)$/))) {
    const tk = tokens.get(url.searchParams.get("token"));
    if (!tk || tk.kind !== "download" || tk.key !== m[1]) return send(res, 400, { message: "bad token" });
    let dl = url.searchParams.get("download");
    // storage-js 가 이름을 두 번 인코딩해 보낸다 (실제 Supabase 도 한 번 더 푼다)
    try { if (dl) dl = decodeURIComponent(dl); } catch {}
    const headers = { "content-type": readFileSync(fileOf(m[1]) + ".mime", "utf8") };
    if (dl !== null) headers["content-disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(dl || m[1].split("/").pop())}`;
    return send(res, 200, readFileSync(fileOf(m[1])), headers);
  }
  return send(res, 404, { message: "no storage route" });
}

http.createServer((req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  const url = new URL(req.url, "http://x");
  if (url.pathname.startsWith("/storage/v1/")) return storage(req, res, url).catch((e) => send(res, 500, { message: String(e) }));
  const r = routes.find(([p]) => req.url.startsWith(p));
  if (!r) { res.writeHead(404); return res.end("no route"); }
  const path = req.url.slice(r[0].length) || "/";
  const up = http.request({ host: "127.0.0.1", port: r[1], path, method: req.method, headers: { ...req.headers, host: `127.0.0.1:${r[1]}` } }, (u) => {
    res.writeHead(u.statusCode, { ...u.headers, "access-control-allow-origin": "*" }); u.pipe(res);
  });
  up.on("error", (e) => { res.writeHead(502); res.end(String(e)); });
  req.pipe(up);
}).listen(54321, "127.0.0.1", () => console.log("gateway on 54321"));
