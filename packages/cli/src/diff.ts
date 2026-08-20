import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validate } from "@archsafe/core";
import { analyze } from "@archsafe/typescript";
import { fingerprint } from "./report.js";
import type { DiffResult } from "./report.js";
import type { ArchSafeConfig } from "./config";
import { buildAnalyzeOptions } from "./config";

function git(args: string[], cwd: string): string {
  // stdio explicitly piped (not inherited): git's own progress/info
  // messages (e.g. "Preparing worktree...") would otherwise leak onto
  // the CLI user's terminal on every diff run. Errors are still visible
  // via the thrown error's message/stderr.
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

/**
 * PR/CI architecture diff: analyze the current (head) source tree and a
 * base git ref side by side, using the SAME architecture + rules for
 * both, and report which violations are newly introduced vs. already
 * present at the base ref (so a PR only gets flagged for what it
 * actually broke, not for pre-existing debt — same idea as `--baseline`,
 * but computed live against a real ref instead of a checked-in snapshot).
 *
 * The base ref's source is materialized with `git worktree add --detach`
 * into a throwaway temp directory (read-only from our side; cleaned up
 * in `finally`) rather than by touching the caller's actual working
 * tree, so this is safe to run alongside uncommitted local changes.
 */
export function diffAgainstRef(params: {
  baseRef: string;
  configDir: string;
  config: ArchSafeConfig;
}): DiffResult {
  const { baseRef, configDir, config } = params;

  // Resolve symlinks (e.g. macOS's /tmp -> /private/tmp) before diffing
  // against git's (also-resolved) --show-toplevel output — otherwise
  // path.relative(repoRoot, configDir) can produce a "../.." path that
  // happens to walk right back to configDir itself, silently making the
  // "base" analysis just re-analyze the current working tree again.
  const realConfigDir = fs.realpathSync(configDir);
  const repoRoot = git(["rev-parse", "--show-toplevel"], realConfigDir);
  git(["rev-parse", "--verify", `${baseRef}^{commit}`], repoRoot); // fail fast with a clear git error if the ref doesn't exist

  const relConfigDir = path.relative(repoRoot, realConfigDir);
  const worktreeDir = fs.mkdtempSync(path.join(os.tmpdir(), "archsafe-diff-"));

  const { source: headSource, graph: headGraph } = analyze(buildAnalyzeOptions(config, configDir));
  const headViolations = validate(config.architecture, headSource, headGraph, config.rules);

  let baseViolations: ReturnType<typeof validate> = [];
  try {
    git(["worktree", "add", "--detach", worktreeDir, baseRef], repoRoot);
    const worktreeConfigDir = path.join(worktreeDir, relConfigDir);
    const { source: baseSource, graph: baseGraph } = analyze(buildAnalyzeOptions(config, worktreeConfigDir));
    baseViolations = validate(config.architecture, baseSource, baseGraph, config.rules);
  } finally {
    try {
      git(["worktree", "remove", "--force", worktreeDir], repoRoot);
    } catch {
      fs.rmSync(worktreeDir, { recursive: true, force: true }); // worktree add itself never ran, or git cleanup failed — remove the plain dir
    }
  }

  const baseFingerprints = new Set(baseViolations.map(fingerprint));
  const headFingerprints = new Set(headViolations.map(fingerprint));

  const newViolations = headViolations.filter((v) => !baseFingerprints.has(fingerprint(v)));
  const fixedViolations = baseViolations.filter((v) => !headFingerprints.has(fingerprint(v)));

  return {
    base: baseRef,
    newViolations,
    fixedViolations,
    unchangedCount: headViolations.length - newViolations.length,
    passed: newViolations.length === 0,
  };
}
