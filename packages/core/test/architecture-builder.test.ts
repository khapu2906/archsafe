import { describe, it, expect } from "vitest";
import { architecture, findElement, elementBasePath, walkElements, presetRules } from "@archsafe/core";

describe("architecture builder", () => {
  it("builds flat sibling layers", () => {
    const arch = architecture("My System")
      .layer("domain", "domain/**")
      .layer("application", "application/**")
      .build();

    expect(arch.children.map((c) => c.name)).toEqual(["domain", "application"]);
    expect(arch.children[0].kind).toBe("layer");
  });

  it("builds nested modules via callback, preserving qualifiedName chain", () => {
    const arch = architecture("My System")
      .module("identity", "src/modules/identity", (m) =>
        m
          .layer("domain", "domain/**")
          .module("authentication", "authentication", (sm) => sm.layer("domain", "domain/**"))
      )
      .build();

    const identity = findElement(arch, "identity");
    expect(identity?.kind).toBe("module");

    const nested = findElement(arch, "identity.authentication");
    expect(nested?.kind).toBe("module");
    expect(nested?.qualifiedName).toBe("identity.authentication");

    const nestedDomain = findElement(arch, "identity.authentication.domain");
    expect(nestedDomain?.kind).toBe("layer");
  });

  it("computes elementBasePath by joining parent chain", () => {
    const arch = architecture("My System")
      .module("identity", "src/modules/identity", (m) =>
        m.module("authentication", "authentication", (sm) => sm.layer("domain", "domain/**"))
      )
      .build();

    const layer = findElement(arch, "identity.authentication.domain")!;
    expect(elementBasePath(layer)).toBe("src/modules/identity/authentication/domain/**");
  });

  it("supports flat chaining for sibling modules (non-nested doc example)", () => {
    const arch = architecture("My System")
      .module("identity", "src/modules/identity", (m) =>
        m.layer("domain", "domain/**").layer("application", "application/**")
      )
      .module("order", "src/modules/order", (m) => m.layer("domain", "domain/**"))
      .build();

    expect(arch.children.map((c) => c.name)).toEqual(["identity", "order"]);
    expect([...walkElements(arch)].length).toBe(5); // 2 modules + 3 layers
  });

  it("records public() paths on a module", () => {
    const arch = architecture("My System")
      .module("identity", "src/modules/identity", (m) => m.layer("domain", "domain/**").public("index.ts"))
      .build();

    const identity = findElement(arch, "identity");
    expect(identity?.kind).toBe("module");
    if (identity?.kind === "module") {
      expect(identity.publicApi).toEqual(["index.ts"]);
    }
  });

  it("preset('clean') adds the standard four layers with default globs", () => {
    const arch = architecture("My System").preset("clean").build();

    expect(arch.children.map((c) => c.name)).toEqual([
      "domain",
      "application",
      "infrastructure",
      "presentation",
    ]);
    const domain = findElement(arch, "domain");
    expect(domain?.kind).toBe("layer");
    if (domain?.kind === "layer") expect(domain.pathGlob).toBe("domain/**");
  });

  it("preset('clean') accepts custom globs and works nested inside a module", () => {
    const arch = architecture("My System")
      .module("identity", "src/modules/identity", (m) =>
        m.preset("clean", { domain: "core/**" })
      )
      .build();

    const domain = findElement(arch, "identity.domain");
    expect(domain?.kind).toBe("layer");
    if (domain?.kind === "layer") expect(domain.pathGlob).toBe("core/**");

    const application = findElement(arch, "identity.application");
    expect(application?.kind).toBe("layer");
    if (application?.kind === "layer") expect(application.pathGlob).toBe("application/**");
  });

  it("presetRules('clean') returns the canonical clean-architecture rule set", () => {
    const rules = presetRules("clean");
    expect(rules.map((r) => r.kind)).toEqual([
      "allow",
      "allow",
      "allow",
      "forbid",
      "forbid",
      "forbid",
      "noCycles",
    ]);
  });
});
