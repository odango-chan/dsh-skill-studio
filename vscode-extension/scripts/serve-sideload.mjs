import { createServer } from "node:https";
import { readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { stat } from "node:fs/promises";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const certPath = process.env.SKILL_STUDIO_TLS_CERT;
const keyPath = process.env.SKILL_STUDIO_TLS_KEY;
const port = Number(process.env.PORT || 5000);

if (!certPath || !keyPath) {
  throw new Error("Set SKILL_STUDIO_TLS_CERT and SKILL_STUDIO_TLS_KEY to mkcert certificate files.");
}

const [cert, key] = await Promise.all([readFile(certPath), readFile(keyPath)]);
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".css": "text/css; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

const server = createServer({ cert, key }, async (request, response) => {
  response.setHeader("Access-Control-Allow-Origin", "*");
  response.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
  response.setHeader("Access-Control-Allow-Headers", "*");
  response.setHeader("Cross-Origin-Resource-Policy", "cross-origin");

  if (request.method === "OPTIONS") {
    response.writeHead(204).end();
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405).end("Method Not Allowed");
    return;
  }

  try {
    const pathname = decodeURIComponent(new URL(request.url || "/", "https://localhost").pathname);
    const relativePath = pathname === "/" ? "package.json" : pathname.replace(/^\/+/, "");
    const filePath = resolve(root, relativePath);

    if (filePath !== root && !filePath.startsWith(root + sep)) {
      response.writeHead(403).end("Forbidden");
      return;
    }

    const fileStat = await stat(filePath);
    if (!fileStat.isFile()) {
      response.writeHead(404).end("Not Found");
      return;
    }

    response.setHeader("Content-Type", contentTypes[extname(filePath)] || "application/octet-stream");
    response.setHeader("Content-Length", String(fileStat.size));
    response.writeHead(200);

    if (request.method === "HEAD") {
      response.end();
    } else {
      createReadStream(filePath).pipe(response);
    }
  } catch {
    response.writeHead(404).end("Not Found");
  }
});

server.listen(port, "0.0.0.0", () => {
  process.stdout.write(`SKILL Studio sideload host: https://localhost:${port}\n`);
});
