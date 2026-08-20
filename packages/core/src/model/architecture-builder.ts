import type { Architecture, ArchElement, Layer, Module } from "./element";
import { presetLayers } from "./presets";
import type { PresetGlobs, PresetName } from "./presets";

/**
 * Fluent builder shared by the architecture root and by modules, so that
 * both flat chaining (sibling layers/modules) and nested callback-style
 * composition work:
 *
 *   architecture("My System")
 *     .layer("domain", "domain/​**")
 *     .module("identity", "src/modules/identity", (m) => m
 *       .layer("domain", "domain/​**")
 *       .module("authentication", "authentication", (sm) => sm
 *         .layer("domain", "domain/​**")
 *       )
 *     )
 *     .build();
 */
class ElementContainerBuilder<TSelf> {
  protected children: ArchElement[] = [];

  constructor(protected readonly parent: Module | Architecture | null) {}

  layer(name: string, pathGlob: string): TSelf {
    const layer: Layer = {
      kind: "layer",
      name,
      pathGlob,
      qualifiedName: this.qualify(name),
      parent: this.parent,
    };
    this.children.push(layer);
    return this as unknown as TSelf;
  }

  /**
   * Add the standard layer set for a canned architecture shape (e.g.
   * "clean" -> domain/application/infrastructure/presentation), relative
   * to this container's base path. Pair with `presetRules()` for the
   * matching allow/forbid/noCycles rules.
   */
  preset<TName extends PresetName>(name: TName, globs?: PresetGlobs[TName]): TSelf {
    for (const layer of presetLayers(name, globs)) {
      this.layer(layer.name, layer.pathGlob);
    }
    return this as unknown as TSelf;
  }

  module(
    name: string,
    basePath: string,
    configure?: (builder: ModuleBuilder) => ModuleBuilder | void
  ): TSelf {
    const moduleShell: Module = {
      kind: "module",
      name,
      basePath,
      qualifiedName: this.qualify(name),
      parent: this.parent,
      children: [],
    };
    const builder = new ModuleBuilder(moduleShell);
    if (configure) configure(builder);
    moduleShell.children = builder.getChildren();
    this.children.push(moduleShell);
    return this as unknown as TSelf;
  }

  protected qualify(name: string): string {
    return name;
  }

  getChildren(): ArchElement[] {
    return this.children;
  }
}

export class ModuleBuilder extends ElementContainerBuilder<ModuleBuilder> {
  constructor(private readonly self: Module) {
    super(self);
  }

  /** Declare which files/paths (relative to this module's basePath) form its public API. */
  public(...paths: string[]): ModuleBuilder {
    this.self.publicApi = [...(this.self.publicApi ?? []), ...paths];
    return this;
  }

  protected override qualify(name: string): string {
    return `${this.self.qualifiedName}.${name}`;
  }
}

export class ArchitectureBuilder extends ElementContainerBuilder<ArchitectureBuilder> {
  private readonly root: Architecture;

  constructor(name: string) {
    const root: Architecture = { kind: "architecture", name, children: [] };
    super(root);
    this.root = root;
  }

  build(): Architecture {
    this.root.children = this.getChildren();
    return this.root;
  }
}

export function architecture(name: string): ArchitectureBuilder {
  return new ArchitectureBuilder(name);
}
