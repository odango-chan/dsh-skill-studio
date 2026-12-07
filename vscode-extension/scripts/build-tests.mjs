import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// Bundle the Web host test suite (it runs inside the VS Code Web Worker host).
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [resolve(root, "test/suite/index.js")],
  bundle: true,
  platform: "browser",
  format: "cjs",
  target: "es2022",
  external: ["vscode"],
  outfile: resolve(root, "dist/web/test/suite/index.js"),
  logLevel: "info",
});
