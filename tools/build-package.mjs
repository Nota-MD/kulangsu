import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const dist = join(root, "dist");
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [join(root, "src/index.ts")],
  absWorkingDir: root,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  packages: "external",
  legalComments: "none",
  outfile: join(dist, "index.js"),
  logLevel: "info",
});

cpSync(join(root, "src/styles/editor.css"), join(dist, "editor.css"));
execFileSync(
  process.execPath,
  [join(root, "node_modules/typescript/bin/tsc"), "-p", join(root, "tsconfig.build.json")],
  { cwd: root, stdio: "inherit" },
);

function rewriteTypes(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      rewriteTypes(path);
      continue;
    }
    if (!entry.name.endsWith(".d.ts")) continue;
    const source = readFileSync(path, "utf8");
    const next = source.replace(/(["'])(\.\.?\/[^"']*)\.ts\1/g, "$1$2.js$1");
    if (next !== source) writeFileSync(path, next);
  }
}
rewriteTypes(join(dist, "types"));
console.log("Built dist/index.js, dist/editor.css and dist/types");
