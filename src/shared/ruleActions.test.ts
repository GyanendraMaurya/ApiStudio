import { describe, expect, it } from 'vitest';
import { createBlankRule } from '../services/RuleFactory';
import { RULE_ACTIONS, actionLabel, sameRuleContent } from './ruleActions';

describe('ruleActions', () => {
  it('treats timestamp-only changes as unchanged', () => {
    const rule = createBlankRule();
    expect(sameRuleContent(rule, { ...rule, updatedAt: rule.updatedAt + 1000 })).toBe(true);
  });

  it('detects edits to match and action fields', () => {
    const rule = createBlankRule();
    expect(sameRuleContent(rule, { ...rule, match: { ...rule.match, urlValue: '/users' } })).toBe(false);
    expect(sameRuleContent(rule, { ...rule, action: { ...rule.action, delayMs: 500 } })).toBe(false);
    expect(sameRuleContent(rule, { ...rule, enabled: !rule.enabled })).toBe(false);
  });

  it('only shows fields an action actually uses', () => {
    expect(RULE_ACTIONS.block).toMatchObject({ usesStatusCode: false, usesDelay: false, usesResponseBody: false });
    expect(RULE_ACTIONS.delay).toMatchObject({ usesStatusCode: false, usesDelay: true });
    expect(RULE_ACTIONS.modifyJson).toMatchObject({ usesTransform: true, usesResponseBody: false });
  });

  it('uses readable action labels', () => {
    expect(actionLabel('replaceBody')).toBe('Replace response');
    expect(actionLabel(undefined)).toBe('-');
  });
});
