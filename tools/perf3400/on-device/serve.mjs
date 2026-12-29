// The build over loopback (tools/perf3400/device.ts): everything from memory after the first time, the page isolated
// (its clock then has 5 us steps instead of 100).
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
const [root, port] = process.argv.slice(2);
const TYPE = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webm": "video/webm",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};
const kept = new Map();
createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, "http://x").pathname));
  const file = join(root, path === "/" || path === "/play" ? "index.html" : path);
  let b = kept.get(file);
  if (!b) {
    if (!existsSync(file) || !statSync(file).isFile()) return void res.writeHead(404).end();
    kept.set(file, (b = readFileSync(file)));
  }
  res.writeHead(200, {
    "Content-Type": TYPE[extname(file)] ?? "application/octet-stream",
    "Content-Length": b.length,
    "Cache-Control": "no-store",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Embedder-Policy": "require-corp",
  });
  res.end(b);
}).listen(Number(port), "127.0.0.1");
