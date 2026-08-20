import { allow, forbid, noCycles } from "../rules/types";
import type { Rule } from "../rules/types";

/**
 * Canned architecture shapes. A preset gives you both the standard layer
 * set (via `.preset()` on the builder) and the matching rule set (via
 * `presetRules()`) — the two halves of what you'd otherwise hand-write
 * for a common style like Clean/Onion/Hexagonal layering.
 */
export type PresetName = "clean";

export interface CleanPresetGlobs {
  domain?: string;
  application?: string;
  infrastructure?: string;
  presentation?: string;
}

const CLEAN_DEFAULT_GLOBS: Required<CleanPresetGlobs> = {
  domain: "domain/**",
  application: "application/**",
  infrastructure: "infrastructure/**",
  presentation: "presentation/**",
};

export type PresetGlobs = { clean: CleanPresetGlobs };

/** Layer (name, pathGlob) pairs a preset expands to, in dependency order (innermost first). */
export function presetLayers(
  name: PresetName,
  globs?: PresetGlobs[typeof name]
): Array<{ name: string; pathGlob: string }> {
  if (name === "clean") {
    const g = { ...CLEAN_DEFAULT_GLOBS, ...globs };
    return [
      { name: "domain", pathGlob: g.domain },
      { name: "application", pathGlob: g.application },
      { name: "infrastructure", pathGlob: g.infrastructure },
      { name: "presentation", pathGlob: g.presentation },
    ];
  }
  throw new Error(`Unknown architecture preset "${name}"`);
}

/**
 * Canonical rule set for a preset's layers: the dependency direction
 * Clean Architecture requires (outer layers depend inward, domain
 * depends on nothing) plus a cycle check across the layer set.
 */
export function presetRules(name: PresetName): Rule[] {
  if (name === "clean") {
    return [
      allow("presentation", "application"),
      allow("application", "domain"),
      allow("infrastructure", "domain"),
      forbid("domain", "application"),
      forbid("domain", "infrastructure"),
      forbid("domain", "presentation"),
      noCycles("layer"),
    ];
  }
  throw new Error(`Unknown architecture preset "${name}"`);
}
