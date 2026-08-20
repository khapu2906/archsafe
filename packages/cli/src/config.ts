import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Architecture, Rule } from "@archsafe/core";
import type { AnalyzeOptions } from "@archsafe/typescript";

export interface ArchSafeConfig {
  architecture: Architecture;
  rules: Rule[];
  /** directory to analyze, relative to the config file (simple single-project mode) */
  rootDir?: string;
  files?: string[];
  /** tsconfig.json path(s), relative to the config file — independent projects, no cross-linking */
  projects?: string[];
  /**
   * Root tsconfig.json (relative to the config file) of a TypeScript
   * project-references solution — packages import each other by name and
   * are linked to real source across the whole reference graph. Use this
   * for a real monorepo build graph; use `projects` for unrelated apps
   * that just happen to share one architecture/rule set.
   */
  solution?: string;
  /** base dir all reported paths are relative to; defaults to common ancestor of the projects */
  workspaceRoot?: string;
}

const TS_EXTENSIONS = new Set([".ts", ".mts", ".cts"]);

/**
 * Config files are usually TypeScript, but the published CLI runs as
 * plain compiled JS with no TS-loading of its own — so a `.ts` config
 * needs its own transpile-on-demand loader registered first, or Node's
 * native `import()` fails outright ("Cannot use import statement
 * outside a module") in every real (non-monorepo) install. `tsx` ships
 * as a real dependency of this package for exactly this; only paid for
 * (module resolution + hook registration) when the config is actually
 * TypeScript.
 */
export async function loadConfig(configPath: string): Promise<ArchSafeConfig> {
  const needsTranspile = TS_EXTENSIONS.has(path.extname(configPath));
  const unregister = needsTranspile ? (await import("tsx/esm/api")).register() : undefined;
  try {
    const mod = await import(pathToFileURL(configPath).href);
    const config: ArchSafeConfig | undefined = mod.default ?? mod.config;
    const hasAnalysisTarget = !!config?.rootDir || !!config?.projects?.length || !!config?.solution;
    if (!config?.architecture || !config?.rules || !hasAnalysisTarget) {
      throw new Error(
        `Config at ${configPath} must export a default (or "config") object with { architecture, rules } and one of { rootDir } | { projects } | { solution }`
      );
    }
    return config;
  } finally {
    unregister?.();
  }
}

/**
 * Turn a loaded config's (rootDir | projects | solution) into real
 * `analyze()` options, resolved against `configDir`. Factored out so
 * `diff` can build the equivalent options against a temp worktree
 * directory instead of the real config directory.
 */
export function buildAnalyzeOptions(config: ArchSafeConfig, configDir: string): AnalyzeOptions {
  const workspaceRoot = config.workspaceRoot ? path.resolve(configDir, config.workspaceRoot) : undefined;
  return config.solution
    ? { solution: path.resolve(configDir, config.solution), workspaceRoot }
    : config.projects?.length
      ? { projects: config.projects.map((p) => path.resolve(configDir, p)), workspaceRoot }
      : { rootDir: path.resolve(configDir, config.rootDir!), files: config.files };
}
