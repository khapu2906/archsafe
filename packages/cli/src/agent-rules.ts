import { walkElements, elementBasePath } from "@archsafe/core";
import type { Architecture, Rule, SymbolSelector, SymbolKind } from "@archsafe/core";

const KIND_PLURAL: Record<SymbolKind | "any", string> = {
  class: "classes",
  interface: "interfaces",
  function: "functions",
  type: "types",
  enum: "enums",
  variable: "variables",
  method: "methods",
  any: "symbols",
};

function describeSymbolSelector(selector: SymbolSelector): string {
  const parts = [KIND_PLURAL[selector.kind]];
  if (selector.namePattern) parts.push(`matching "${selector.namePattern}"`);
  if (selector.decoratorPattern) parts.push(`decorated with @${selector.decoratorPattern}`);
  if (selector.pathGlob) parts.push(`in "${selector.pathGlob}"`);
  return parts.join(" ");
}

function describeRule(rule: Rule): string {
  switch (rule.kind) {
    case "allow":
      return `${rule.from} may depend on ${rule.to}.`;
    case "forbid":
      return `${rule.from} must not depend on ${rule.to}.`;
    case "forbidPackages":
      return `${rule.scope} must not use package(s): ${rule.packages.join(", ")}.`;
    case "moduleBoundary":
      return `${rule.module}'s internals are private — only its declared public API is reachable from outside.`;
    case "mustResideIn":
      return `${describeSymbolSelector(rule.selector)} must reside in "${rule.pathGlob}".`;
    case "mustNotImport":
      return `Files${rule.selector.pathGlob ? ` in "${rule.selector.pathGlob}"` : ""} must not import "${rule.targetGlob}".`;
    case "noCycles":
      return `No circular dependencies allowed at ${rule.scope} granularity.`;
  }
}

function describeArchitectureElements(architecture: Architecture): string[] {
  return [...walkElements(architecture)].map((el) => `${el.qualifiedName} (${elementBasePath(el)})`);
}

/**
 * Renders the architecture + rules as a plain-English markdown block, for
 * pasting into (or upserting via `--write`) an AI coding agent's own
 * instructions file (CLAUDE.md, AGENTS.md, ...) — so an agent writing code
 * knows the boundaries before it writes anything, instead of only finding
 * out after `archsafe` fails in CI.
 */
export function toAgentRulesMarkdown(config: { architecture: Architecture; rules: Rule[] }, configPath: string): string {
  const elements = describeArchitectureElements(config.architecture);
  const ruleLines = config.rules.map(describeRule);

  return [
    `## Architecture constraints (enforced by ArchSafe — "${config.architecture.name}")`,
    "",
    "Layers/modules:",
    ...elements.map((e) => `- ${e}`),
    "",
    "Rules:",
    ...(ruleLines.length > 0 ? ruleLines.map((r) => `- ${r}`) : ["- (none declared)"]),
    "",
    `Before writing code that crosses these boundaries, verify with \`npx archsafe --config ${configPath}\`.`,
  ].join("\n");
}

export const AGENT_RULES_START = "<!-- archsafe:start -->";
export const AGENT_RULES_END = "<!-- archsafe:end -->";

/**
 * Inserts/replaces `block` between marker comments in `existingContent`, so
 * re-running `--write` updates only ArchSafe's own section and leaves the
 * rest of a hand-written CLAUDE.md/AGENTS.md untouched.
 */
export function upsertMarkedBlock(existingContent: string, block: string): string {
  const wrapped = `${AGENT_RULES_START}\n${block.trim()}\n${AGENT_RULES_END}`;
  const startIdx = existingContent.indexOf(AGENT_RULES_START);
  const endIdx = existingContent.indexOf(AGENT_RULES_END);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return existingContent.slice(0, startIdx) + wrapped + existingContent.slice(endIdx + AGENT_RULES_END.length);
  }

  const trimmedExisting = existingContent.replace(/\s+$/, "");
  return trimmedExisting.length > 0 ? `${trimmedExisting}\n\n${wrapped}\n` : `${wrapped}\n`;
}
