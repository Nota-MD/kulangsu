import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const skipDirectories = new Set(["node_modules", ".git", "tests", "e2e", "dist"]);
const skipFiles = new Set(["demo/demo.js"]);
const maxLines = 600;
let failed = false;

function walk(directory) {
  for (const name of readdirSync(directory).sort()) {
    const path = join(directory, name);
    const info = statSync(path);
    const rel = relative(root, path);
    if (info.isDirectory()) {
      if (!skipDirectories.has(name)) walk(path);
      continue;
    }
    if (skipFiles.has(rel)) continue;
    const bytes = readFileSync(path);
    for (let index = 0; index < bytes.length; index += 1) {
      if (bytes[index] > 0x7f) {
        const line = bytes.subarray(0, index).toString("utf8").split("\n").length;
        console.error(`NON-ASCII ${rel}:${line}: byte 0x${bytes[index].toString(16)}`);
        failed = true;
        break;
      }
    }
    if (/\.(ts|tsx|js|mjs|css|html)$/.test(name)) {
      const lines = bytes.toString("utf8").split("\n").length;
      if (lines > maxLines) {
        console.error(`TOO-LONG ${rel}: ${lines} lines (limit ${maxLines})`);
        failed = true;
      }
    }
  }
}

walk(root);
if (failed) process.exitCode = 1;
else console.log("ascii-check: OK");
