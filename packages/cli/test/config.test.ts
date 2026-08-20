import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../src/config";

function write(dir: string, relPath: string, content: string): void {
  const full = path.join(dir, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

// Deliberately plain object literals, not "@archsafe/core" builder calls —
// an arbitrary temp dir has no node_modules, so this isolates loadConfig's
// own .ts/.mts transpile-and-load behavior from unrelated package resolution.
const CONFIG_BODY = `
export default {
  architecture: { kind: "architecture", name: "Test", children: [] },
  rules: [{ kind: "forbid", from: "a", to: "b" }],
  rootDir: "./src",
};
`;

describe("loadConfig", () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  it("loads a .mts config even when the nearest package.json has no \"type\": \"module\" (regression — a fresh `npm init -y` project defaults to CommonJS, which broke `.ts` configs for real installs)", async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "archsafe-load-config-"));
    write(dir, "package.json", JSON.stringify({ name: "x", version: "1.0.0" })); // no "type" field -> commonjs
    write(dir, "archsafe.config.mts", CONFIG_BODY);

    const config = await loadConfig(path.join(dir, "archsafe.config.mts"));
    expect(config.architecture.name).toBe("Test");
    expect(config.rules.length).toBeGreaterThan(0);
  });

  it("loads a .ts config when the nearest package.json declares \"type\": \"module\"", async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "archsafe-load-config-"));
    write(dir, "package.json", JSON.stringify({ name: "x", version: "1.0.0", type: "module" }));
    write(dir, "archsafe.config.ts", CONFIG_BODY);

    const config = await loadConfig(path.join(dir, "archsafe.config.ts"));
    expect(config.architecture.name).toBe("Test");
  });
});
