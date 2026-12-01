import { describe, expect, it } from 'vitest';
import { createRuleFromLog, isPreviewTruncated } from './RuleFactory';
import type { RequestLogEntry } from '../shared/types';

function log(overrides: Partial<RequestLogEntry> = {}): RequestLogEntry {
  return {
    id: 'log_1',
    requestId: 'request_1',
    tabId: 10,
    url: 'https://example.com/api/users?page=1',
    method: 'GET',
    statusCode: 200,
    responseBodyPreview: '{\n  "ok": true\n}',
    result: 'fulfilled',
    createdAt: 1,
    ...overrides
  };
}

describe('RuleFactory', () => {
  it('creates a contains URL rule from a request log', () => {
    const rule = createRuleFromLog(log());

    expect(rule.name).toBe('Mock GET /api/users?page=1');
    expect(rule.enabled).toBe(true);
    expect(rule.match).toEqual({
      urlType: 'contains',
      urlValue: '/api/users?page=1',
      method: 'GET'
    });
  });

  it('uses the response preview and status code as the starter response', () => {
    const rule = createRuleFromLog(log({ statusCode: 404, responseBodyPreview: '{"missing":true}' }));

    expect(rule.action.responseBody).toBe('{\n  "missing": true\n}');
    expect(rule.action.statusCode).toBe(404);
  });

  it('uses the full body instead of a truncated preview', () => {
    const full = '{"items":[1,2,3]}';
    const rule = createRuleFromLog(log({ responseBodyPreview: '{"items":[1,', responseBodySize: full.length }), full);

    expect(rule.action.responseBody).toBe('{\n  "items": [\n    1,\n    2,\n    3\n  ]\n}');
  });

  it('never uses a truncated preview as the body', () => {
    expect(createRuleFromLog(log({ responseBodyPreview: '{"items":[1,', responseBodySize: 5000 })).action.responseBody).toBe('{\n  "ok": true\n}');
    expect(createRuleFromLog(log({ responseBodyPreview: '{"items":[1,\n...' })).action.responseBody).toBe('{\n  "ok": true\n}');
  });

  it('detects truncated previews', () => {
    expect(isPreviewTruncated(log({ responseBodyPreview: 'abc', responseBodySize: 10 }))).toBe(true);
    expect(isPreviewTruncated(log({ responseBodyPreview: 'abc', responseBodySize: 3 }))).toBe(false);
  });

  it('falls back to ANY for non-standard methods', () => {
    const rule = createRuleFromLog(log({ method: 'TRACE' }));

    expect(rule.match.method).toBe('ANY');
  });
});
