import { build } from "esbuild";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

await build({
  entryPoints: [resolve(root, "demo/main.ts")],
  absWorkingDir: resolve(root),
  bundle: true,
  format: "esm",
  sourcemap: false,
  target: "es2022",
  outfile: resolve(root, "demo/demo.js"),
  logLevel: "info",
});
