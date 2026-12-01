import type { ApiRule, RuleActionType } from './types';

export interface RuleActionInfo {
  label: string;
  hint: string;
  usesStatusCode: boolean;
  usesDelay: boolean;
  usesResponseBody: boolean;
  usesTransform: boolean;
}

/**
 * Which editor fields each action reads. Mirrors DebuggerManager:
 * - block fails the request before it is sent, so nothing else applies.
 * - delay waits, then continues the original response.
 * - the other actions fulfil a response, so status code and delay both apply.
 */
export const RULE_ACTIONS: Record<RuleActionType, RuleActionInfo> = {
  replaceBody: {
    label: 'Replace response',
    hint: 'Respond with your own JSON body instead of the real one.',
    usesStatusCode: true,
    usesDelay: true,
    usesResponseBody: true,
    usesTransform: false
  },
  modifyJson: {
    label: 'Modify JSON',
    hint: 'Edit the real JSON response with JavaScript: input is the parsed body, and whatever you return is sent.',
    usesStatusCode: true,
    usesDelay: true,
    usesResponseBody: false,
    usesTransform: true
  },
  customStatus: {
    label: 'Custom status',
    hint: 'Respond with a specific status code and body, for example to test error states.',
    usesStatusCode: true,
    usesDelay: true,
    usesResponseBody: true,
    usesTransform: false
  },
  delay: {
    label: 'Delay response',
    hint: 'Let the real response through after waiting, to test loading states.',
    usesStatusCode: false,
    usesDelay: true,
    usesResponseBody: false,
    usesTransform: false
  },
  block: {
    label: 'Block request',
    hint: 'Fail matching requests before they leave the browser.',
    usesStatusCode: false,
    usesDelay: false,
    usesResponseBody: false,
    usesTransform: false
  }
};

export const RULE_ACTION_TYPES = Object.keys(RULE_ACTIONS) as RuleActionType[];

export function actionLabel(type: RuleActionType | undefined): string {
  return type ? RULE_ACTIONS[type]?.label ?? type : '-';
}

/** True when two rules have the same user-editable content (ignores timestamps). */
export function sameRuleContent(a: ApiRule, b: ApiRule): boolean {
  return a.id === b.id && ruleContentKey(a) === ruleContentKey(b);
}

function ruleContentKey(rule: ApiRule): string {
  const { name, enabled, match, action } = rule;
  return JSON.stringify({
    name,
    enabled,
    match: { urlType: match.urlType, urlValue: match.urlValue, method: match.method },
    action: {
      type: action.type,
      responseBody: action.responseBody ?? '',
      transformCode: action.transformCode ?? '',
      statusCode: action.statusCode ?? null,
      delayMs: action.delayMs ?? 0
    }
  });
}
