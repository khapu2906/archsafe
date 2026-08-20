import { describe, it, expect, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { architecture, forbid } from "@archsafe/core";
import type { ArchSafeConfig } from "../src/config";
import { diffAgainstRef } from "../src/diff";

function git(args: string[], cwd: string): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function write(repoDir: string, relPath: string, content: string): void {
  const full = path.join(repoDir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

/**
 * Real temp git repo (not mocked) with two states: a "base" commit and a
 * dirtier working tree on top of it, so diffAgainstRef exercises the
 * actual `git worktree add`/`git rev-parse` machinery end to end.
 */
function makeRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "archsafe-diff-test-"));
  git(["init", "-q"], dir);
  git(["config", "user.email", "test@example.com"], dir);
  git(["config", "user.name", "Test"], dir);

  // base state: domain/A.ts wrongly depends on infrastructure/B.ts (a
  // violation that will be *fixed* by head); domain/C.ts is clean.
  write(dir, "domain/A.ts", `import { B } from "../infrastructure/B";\nexport class A { b?: B; }\n`);
  write(dir, "infrastructure/B.ts", `export class B {}\n`);
  write(dir, "domain/C.ts", `export class C {}\n`);
  git(["add", "-A"], dir);
  git(["commit", "-q", "-m", "base"], dir);

  // head state (working tree, uncommitted): A.ts's violation is fixed,
  // but C.ts now introduces a *new* one.
  write(dir, "domain/A.ts", `export class A {}\n`);
  write(dir, "domain/C.ts", `import { B } from "../infrastructure/B";\nexport class C { b?: B; }\n`);

  return dir;
}

function cleanRepo(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

describe("diffAgainstRef", () => {
  let repoDir: string | undefined;

  afterEach(() => {
    if (repoDir) cleanRepo(repoDir);
    repoDir = undefined;
  });

  it("reports violations introduced since the base ref as new, and violations resolved since then as fixed", () => {
    repoDir = makeRepo();
    const baseSha = git(["rev-parse", "HEAD"], repoDir);

    const config: ArchSafeConfig = {
      architecture: architecture("Test").layer("domain", "domain/**").layer("infrastructure", "infrastructure/**").build(),
      rules: [forbid("domain", "infrastructure")],
      rootDir: ".",
    };

    const diff = diffAgainstRef({ baseRef: baseSha, configDir: repoDir, config });

    expect(diff.base).toBe(baseSha);
    expect(diff.newViolations).toHaveLength(1);
    expect(diff.newViolations[0].message).toContain("domain/C.ts");
    expect(diff.fixedViolations).toHaveLength(1);
    expect(diff.fixedViolations[0].message).toContain("domain/A.ts");
    expect(diff.passed).toBe(false);
    expect(diff.unchangedCount).toBe(0);
  });

  it("passes when head introduces no violations beyond the base ref", () => {
    repoDir = makeRepo();
    const baseSha = git(["rev-parse", "HEAD"], repoDir);
    // revert head back to exactly the base state -> no diff at all
    git(["checkout", "--", "."], repoDir);

    const config: ArchSafeConfig = {
      architecture: architecture("Test").layer("domain", "domain/**").layer("infrastructure", "infrastructure/**").build(),
      rules: [forbid("domain", "infrastructure")],
      rootDir: ".",
    };

    const diff = diffAgainstRef({ baseRef: baseSha, configDir: repoDir, config });
    expect(diff.newViolations).toHaveLength(0);
    expect(diff.fixedViolations).toHaveLength(0);
    expect(diff.passed).toBe(true);
    expect(diff.unchangedCount).toBe(1); // the pre-existing A.ts violation, present on both sides
  });

  it("cleans up the temp worktree after a successful diff (no leftover git worktree entries)", () => {
    repoDir = makeRepo();
    const baseSha = git(["rev-parse", "HEAD"], repoDir);
    const config: ArchSafeConfig = {
      architecture: architecture("Test").layer("domain", "domain/**").build(),
      rules: [],
      rootDir: ".",
    };

    diffAgainstRef({ baseRef: baseSha, configDir: repoDir, config });

    const worktrees = git(["worktree", "list", "--porcelain"], repoDir);
    // only the primary worktree (the repo itself) should remain
    expect(worktrees.split("\n\n").filter(Boolean)).toHaveLength(1);
  });

  it("throws a clear error when the base ref does not exist", () => {
    repoDir = makeRepo();
    const config: ArchSafeConfig = {
      architecture: architecture("Test").layer("domain", "domain/**").build(),
      rules: [],
      rootDir: ".",
    };
    expect(() => diffAgainstRef({ baseRef: "not-a-real-ref", configDir: repoDir!, config })).toThrow();
  });
});
