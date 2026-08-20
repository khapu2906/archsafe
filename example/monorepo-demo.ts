import path from "node:path";
import { fileURLToPath } from "node:url";
import { architecture, forbidPackages, validate } from "@archsafe/core";
import { analyze } from "@archsafe/typescript";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const monorepoRoot = path.join(__dirname, "monorepo");

// One architecture spanning two independently-built packages, each with
// its own tsconfig.json (own compilerOptions, own path resolution).
const arch = architecture("Monorepo")
  .module("pkg-a", "pkg-a", (m) => m.layer("domain", "src/domain/**"))
  .module("pkg-b", "pkg-b", (m) => m.layer("domain", "src/domain/**"))
  .build();

// A rule written once, matched by simple layer name — applies to every
// package's "domain" layer without needing to enumerate packages.
const rules = [forbidPackages("domain", "pg", "redis")];

const { source, graph, projectsAnalyzed } = analyze({
  projects: [path.join(monorepoRoot, "pkg-a/tsconfig.json"), path.join(monorepoRoot, "pkg-b/tsconfig.json")],
  workspaceRoot: monorepoRoot,
});

console.log("Projects analyzed:");
for (const p of projectsAnalyzed) console.log(`  - ${p}`);
console.log(`\nFiles merged from both packages: ${source.files.map((f) => f.path).join(", ")}\n`);

const violations = validate(arch, source, graph, rules);
console.log(`Violations: ${violations.length}`);
for (const v of violations) console.log(` - ${v.message}`);

if (violations.length !== 1 || !violations[0].message.includes("pkg-a")) {
  // sanity: exactly one violation, and it must be pkg-a's, not pkg-b's
  const inA = violations.some((v) => (v.from ?? "").startsWith("pkg-a"));
  const inB = violations.some((v) => (v.from ?? "").startsWith("pkg-b"));
  if (violations.length !== 1 || !inA || inB) {
    throw new Error("expected exactly one violation, from pkg-a only");
  }
}
console.log("\nOK: one shared rule correctly applied across two independent tsconfig projects");
