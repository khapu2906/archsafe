/**
 * Minimal glob matcher: supports "**" (any depth) and "*" (single segment).
 * No external dependency on purpose — core package stays dependency-free.
 */
export function globToRegExp(glob: string): RegExp {
  let pattern = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&") // escape regex specials except * and /
    .replace(/\*\*/g, "§DOUBLESTAR§")
    .replace(/\*/g, "[^/]*")
    .replace(/§DOUBLESTAR§/g, ".*");
  return new RegExp(`^${pattern}$`);
}

export function matchesGlob(path: string, glob: string): boolean {
  const normalized = path.replace(/^\.\//, "");
  return globToRegExp(glob).test(normalized);
}
