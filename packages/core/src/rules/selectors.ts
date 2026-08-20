import type { Rule, SymbolSelector, FileSelector } from "./types";
import type { SymbolKind } from "../model/source";

export class SymbolSelectorBuilder {
  constructor(private readonly selector: SymbolSelector) {}

  matching(namePattern: string): SymbolSelectorBuilder {
    return new SymbolSelectorBuilder({ ...this.selector, namePattern });
  }

  in(pathGlob: string): SymbolSelectorBuilder {
    return new SymbolSelectorBuilder({ ...this.selector, pathGlob });
  }

  /** Restrict to symbols carrying a decorator whose name matches `pattern` (e.g. "Controller" matches both `@Controller` and `@Controller("users")`). */
  decorated(pattern: string): SymbolSelectorBuilder {
    return new SymbolSelectorBuilder({ ...this.selector, decoratorPattern: pattern });
  }

  mustResideIn(pathGlob: string): Rule {
    return { kind: "mustResideIn", selector: this.selector, pathGlob };
  }
}

export function classes(): SymbolSelectorBuilder {
  return new SymbolSelectorBuilder({ kind: "class" });
}
export function interfaces(): SymbolSelectorBuilder {
  return new SymbolSelectorBuilder({ kind: "interface" });
}
export function functions(): SymbolSelectorBuilder {
  return new SymbolSelectorBuilder({ kind: "function" });
}
export function symbolsOfKind(kind: SymbolKind): SymbolSelectorBuilder {
  return new SymbolSelectorBuilder({ kind });
}

export class FileSelectorBuilder {
  constructor(private readonly selector: FileSelector) {}

  in(pathGlob: string): FileSelectorBuilder {
    return new FileSelectorBuilder({ ...this.selector, pathGlob });
  }

  mustNotImport(targetGlob: string): Rule {
    return { kind: "mustNotImport", selector: this.selector, targetGlob };
  }
}

export function files(): FileSelectorBuilder {
  return new FileSelectorBuilder({});
}
