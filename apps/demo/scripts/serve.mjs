import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

export function staticDemoServer() {
  const root = fileURLToPath(new URL("../out", import.meta.url));
  return createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
      const file = resolve(root, "." + (path.endsWith("/") ? path + "index.html" : path === "/issues" ? "/issues/index.html" : path));
      if (!file.startsWith(root + sep)) throw new Error("Invalid path");
      const bytes = await readFile(file);
      res.setHeader("Content-Type", ({".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".json":"application/json", ".png":"image/png"})[extname(file)] ?? "application/octet-stream");
      res.end(bytes);
    } catch { res.writeHead(404).end(); }
  });
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  staticDemoServer().listen(Number(process.env.SAMEVIEW_DEMO_PORT ?? 4174), "127.0.0.1");
}
