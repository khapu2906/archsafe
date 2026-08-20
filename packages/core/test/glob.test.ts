import { describe, it, expect } from "vitest";
import { matchesGlob } from "@archsafe/core";

describe("matchesGlob", () => {
  it("matches ** as any depth", () => {
    expect(matchesGlob("domain/User.ts", "domain/**")).toBe(true);
    expect(matchesGlob("domain/nested/User.ts", "domain/**")).toBe(true);
    expect(matchesGlob("application/User.ts", "domain/**")).toBe(false);
  });

  it("matches * as a single segment", () => {
    expect(matchesGlob("packages/core/src/index.ts", "packages/*/src/**")).toBe(true);
    expect(matchesGlob("packages/core/sub/src/index.ts", "packages/*/src/**")).toBe(false);
  });

  it("requires a full match, not a prefix match", () => {
    expect(matchesGlob("domain-extra/User.ts", "domain/**")).toBe(false);
  });

  it("escapes regex special characters in literal path segments", () => {
    expect(matchesGlob("src/a.b.ts", "src/a.b.ts")).toBe(true);
    expect(matchesGlob("src/aXb.ts", "src/a.b.ts")).toBe(false);
  });
});
