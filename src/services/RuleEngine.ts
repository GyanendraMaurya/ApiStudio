import type { ApiRule, MatchResult } from '../shared/types';

interface CompiledRule {
  rule: ApiRule;
  method: string;
  /** Undefined when the rule can never match (empty URL value or invalid regex). */
  test?: (url: string) => boolean;
  error?: string;
}

/**
 * Matches requests against rules. Rules are compiled once (regexes built, disabled rules dropped),
 * so the background can keep one engine and reuse it for every paused request.
 */
export class RuleEngine {
  private readonly compiled: CompiledRule[];

  constructor(rules: ApiRule[]) {
    this.compiled = rules.filter((rule) => rule.enabled).map(compileRule);
  }

  findFirstMatch(url: string, method: string): MatchResult {
    const errors: string[] = [];
    const normalizedMethod = method.toUpperCase();

    for (const compiled of this.compiled) {
      if (compiled.method !== 'ANY' && compiled.method !== normalizedMethod) {
        continue;
      }
      if (compiled.error) {
        errors.push(compiled.error);
        continue;
      }
      if (compiled.test?.(url)) {
        return { rule: compiled.rule, errors };
      }
    }

    return { errors };
  }
}

function compileRule(rule: ApiRule): CompiledRule {
  const expected = rule.match.urlValue.trim();
  const base = { rule, method: rule.match.method };

  if (!expected) {
    return base;
  }
  if (rule.match.urlType === 'exact') {
    return { ...base, test: (url) => url === expected };
  }
  if (rule.match.urlType === 'contains') {
    return { ...base, test: (url) => url.includes(expected) };
  }

  try {
    const regex = new RegExp(expected);
    return { ...base, test: (url) => regex.test(url) };
  } catch (error) {
    return { ...base, error: `Rule "${rule.name}" has an invalid regex: ${error instanceof Error ? error.message : String(error)}` };
  }
}
