import { defineConfig } from "tsup";

// Two separate entries built in one `tsup` run (array config): cli.ts is
// the library entry (exports `run()`, used programmatically and by the
// tests, gets a .d.ts) — bin.ts is the actual executable (gets the
// shebang banner, no .d.ts needed since nothing imports it as a type).
export default defineConfig([
  {
    entry: { cli: "src/cli.ts" },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    clean: true,
    target: "es2022",
    outDir: "dist",
    external: ["@archsafe/core", "@archsafe/typescript", "tsx"],
  },
  {
    entry: { bin: "src/bin.ts" },
    format: ["esm"],
    dts: false,
    sourcemap: true,
    clean: false,
    target: "es2022",
    outDir: "dist",
    banner: { js: "#!/usr/bin/env node" },
    external: ["@archsafe/core", "@archsafe/typescript", "tsx"],
  },
]);
