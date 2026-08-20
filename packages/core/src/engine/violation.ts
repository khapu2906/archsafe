import type { Rule } from "../rules/types";

export interface Violation {
  rule: Rule;
  message: string;
  from?: string;
  to?: string;
  file?: string;
}
