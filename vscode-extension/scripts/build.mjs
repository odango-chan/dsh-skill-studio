import { build } from "esbuild";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Build the two runtime entries from the single source. Passing the entry kind
// through the esbuild API (instead of --define on a command line) keeps the
// command portable: quote handling for `--define:KEY='value'` differs between
// cmd.exe and POSIX shells and broke the Linux CI build.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const only = process.argv[2];

const ENTRIES = [
  { kind: "node", platform: "node", target: "node20", outfile: "dist/node/extension.js" },
  { kind: "web", platform: "browser", target: "es2022", outfile: "dist/web/extension.js" },
];

for (const entry of ENTRIES) {
  if (only && only !== entry.kind) continue;
  await build({
    entryPoints: [resolve(root, "extension.js")],
    bundle: true,
    platform: entry.platform,
    format: "cjs",
    target: entry.target,
    external: ["vscode"],
    define: {
      __SKILL_STUDIO_ENTRY_KIND__: JSON.stringify(entry.kind),
    },
    outfile: resolve(root, entry.outfile),
    logLevel: "info",
  });
}
