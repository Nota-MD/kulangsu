import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const port = Number(process.env.PORT ?? 4173);
const mime = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
]);

const server = createServer(async (request, response) => {
  const clean = decodeURIComponent((request.url ?? "/").split("?")[0] ?? "/");
  const relative = clean === "/" ? "demo/index.html" : clean.replace(/^\/+/, "");
  const candidate = resolve(root, normalize(relative));
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) {
    response.writeHead(403);
    response.end("forbidden");
    return;
  }
  try {
    if (!(await stat(candidate)).isFile()) throw new Error("missing");
    const body = await readFile(candidate);
    response.writeHead(200, {
      "cache-control": "no-store",
      "content-type": mime.get(extname(candidate)) ?? "application/octet-stream",
    });
    response.end(body);
  } catch {
    response.writeHead(404);
    response.end("not found");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Kulangsu Editor demo: http://127.0.0.1:${port}/demo/index.html`);
});
