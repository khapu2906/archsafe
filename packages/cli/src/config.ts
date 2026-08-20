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

export async function loadConfig(configPath: string): Promise<ArchSafeConfig> {
  const mod = await import(pathToFileURL(configPath).href);
  const config: ArchSafeConfig | undefined = mod.default ?? mod.config;
  const hasAnalysisTarget = !!config?.rootDir || !!config?.projects?.length || !!config?.solution;
  if (!config?.architecture || !config?.rules || !hasAnalysisTarget) {
    throw new Error(
      `Config at ${configPath} must export a default (or "config") object with { architecture, rules } and one of { rootDir } | { projects } | { solution }`
    );
  }
  return config;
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
