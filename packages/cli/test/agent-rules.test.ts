import { describe, it, expect } from "vitest";
import { architecture, allow, forbid, forbidPackages, moduleBoundary, noCycles, classes, files } from "@archsafe/core";
import { toAgentRulesMarkdown, upsertMarkedBlock, AGENT_RULES_START, AGENT_RULES_END } from "../src/agent-rules";

describe("toAgentRulesMarkdown", () => {
  it("lists every layer/module with its glob and a plain-English sentence per rule", () => {
    const config = {
      architecture: architecture("My App").layer("domain", "domain/**").layer("infrastructure", "infrastructure/**").build(),
      rules: [
        allow("infrastructure", "domain"),
        forbid("domain", "infrastructure"),
        forbidPackages("domain", "pg", "redis"),
        moduleBoundary("identity"),
        classes().matching("*Controller").decorated("Controller").mustResideIn("presentation/**"),
        files().in("domain/**").mustNotImport("infrastructure/**"),
        noCycles("layer"),
      ],
    };

    const md = toAgentRulesMarkdown(config, "archsafe.config.mts");

    expect(md).toContain('## Architecture constraints (enforced by ArchSafe — "My App")');
    expect(md).toContain("- domain (domain/**)");
    expect(md).toContain("- infrastructure (infrastructure/**)");
    expect(md).toContain("- infrastructure may depend on domain.");
    expect(md).toContain("- domain must not depend on infrastructure.");
    expect(md).toContain("- domain must not use package(s): pg, redis.");
    expect(md).toContain("- identity's internals are private — only its declared public API is reachable from outside.");
    expect(md).toContain('- classes matching "*Controller" decorated with @Controller must reside in "presentation/**".');
    expect(md).toContain('- Files in "domain/**" must not import "infrastructure/**".');
    expect(md).toContain("- No circular dependencies allowed at layer granularity.");
    expect(md).toContain("npx archsafe --config archsafe.config.mts");
  });

  it("says so explicitly when no rules are declared, instead of an empty list", () => {
    const config = { architecture: architecture("Empty").build(), rules: [] };
    const md = toAgentRulesMarkdown(config, "archsafe.config.mts");
    expect(md).toContain("- (none declared)");
  });
});

describe("upsertMarkedBlock", () => {
  it("appends a marked block to content with no existing markers", () => {
    const result = upsertMarkedBlock("# My Project\n\nSome hand-written notes.", "## Architecture\n- rule 1");
    expect(result).toContain("# My Project");
    expect(result).toContain("Some hand-written notes.");
    expect(result).toContain(`${AGENT_RULES_START}\n## Architecture\n- rule 1\n${AGENT_RULES_END}`);
  });

  it("writes just the block when the file is empty", () => {
    const result = upsertMarkedBlock("", "## Architecture\n- rule 1");
    expect(result).toBe(`${AGENT_RULES_START}\n## Architecture\n- rule 1\n${AGENT_RULES_END}\n`);
  });

  it("replaces only the previously-inserted block, leaving surrounding hand-written content untouched", () => {
    const existing = `# My Project\n\nHand-written intro.\n\n${AGENT_RULES_START}\n## Architecture\n- old rule\n${AGENT_RULES_END}\n\nHand-written outro.`;
    const result = upsertMarkedBlock(existing, "## Architecture\n- new rule");

    expect(result).toContain("Hand-written intro.");
    expect(result).toContain("Hand-written outro.");
    expect(result).toContain("- new rule");
    expect(result).not.toContain("- old rule");
    // still exactly one pair of markers, not duplicated
    expect(result.split(AGENT_RULES_START)).toHaveLength(2);
    expect(result.split(AGENT_RULES_END)).toHaveLength(2);
  });

  it("re-running with the same block is idempotent (no drift on repeated writes)", () => {
    const once = upsertMarkedBlock("# My Project", "## Architecture\n- rule 1");
    const twice = upsertMarkedBlock(once, "## Architecture\n- rule 1");
    expect(twice).toBe(once);
  });
});
