import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  sourcemap: true,
  clean: true,
  target: "es2022",
  outDir: "dist",
  // typescript is a large peer-ish dependency — never bundle it into dist;
  // tsup already treats package.json "dependencies" as external by
  // default, this just makes that explicit.
  external: ["typescript", "@archsafe/core"],
});
