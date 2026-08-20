import { architecture } from "@archsafe/core";

export default {
  architecture: architecture("Acme Monorepo")
    .module("pkg-a", "pkg-a", (m) => m.layer("domain", "src/domain/**"))
    .module("pkg-b", "pkg-b", (m) =>
      m
        .layer("domain", "src/domain/**")
        .layer("infrastructure", "src/infrastructure/**")
        .public("src/index.ts")
    )
    .build(),

  // no explicit moduleBoundary() rule needed — .public() auto-enforces it
  rules: [],

  // root tsconfig of the "solution": pkg-a's tsconfig has a TS project
  // reference to pkg-b, so this follows the whole reference graph and
  // compiles it as one Program, resolving @acme/pkg-b imports to real
  // source instead of a stub external-package node.
  solution: "./pkg-a/tsconfig.json",
  workspaceRoot: ".",
};
