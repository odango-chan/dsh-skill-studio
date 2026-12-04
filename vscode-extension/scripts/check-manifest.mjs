import { readFile, access } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));

if (!manifest.browser) throw new Error("package.json must declare a browser entry.");
if (manifest.main) throw new Error("This POC must remain a pure Web Extension; do not add a Node main entry.");
if (!manifest.contributes?.viewsContainers?.activitybar?.some((view) => view.id === "skillStudio")) {
  throw new Error("SKILL Studio Activity Bar container is missing.");
}
if (!manifest.contributes?.views?.skillStudio?.some((view) => view.id === "skillStudio.welcome")) {
  throw new Error("SKILL Studio welcome view is missing.");
}
if (!manifest.contributes?.commands?.some((command) => command.command === "skillStudio.open")) {
  throw new Error("SKILL Studio open command is missing.");
}

await access(resolve(root, manifest.browser));
await access(resolve(root, "resources/skill-studio.svg"));
process.stdout.write("Manifest and Web Extension entry checks passed.\n");
