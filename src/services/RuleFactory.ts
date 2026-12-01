import { createId } from '../shared/base64';
import { prettyJsonPreview } from '../shared/jsonBody';
import type { ApiRule, HttpMethod, RequestLogEntry } from '../shared/types';

const HTTP_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

export function createBlankRule(): ApiRule {
  const now = Date.now();
  return {
    id: createId('rule'),
    name: 'New rule',
    enabled: true,
    match: {
      urlType: 'contains',
      urlValue: '',
      method: 'ANY'
    },
    action: {
      type: 'replaceBody',
      responseBody: '{\n  "ok": true\n}',
      statusCode: 200,
      delayMs: 0,
      transformCode: 'return input;'
    },
    createdAt: now,
    updatedAt: now
  };
}

const PLACEHOLDER_BODY = '{\n  "ok": true\n}';

/** True when the log's preview is only part of the response body. */
export function isPreviewTruncated(log: RequestLogEntry): boolean {
  const preview = log.responseBodyPreview ?? '';
  // Older entries marked truncation with a trailing "\n...".
  return (log.responseBodySize ?? 0) > preview.length || preview.endsWith('\n...');
}

/**
 * Builds a starter rule from a logged request. Pass the full response body when it is available;
 * a truncated preview is never used as a body because it would be invalid JSON.
 */
export function createRuleFromLog(log: RequestLogEntry, fullBody?: string): ApiRule {
  const now = Date.now();
  const url = safeRuleUrl(log.url);

  return {
    id: createId('rule'),
    name: `Mock ${log.method} ${url}`,
    enabled: true,
    match: {
      urlType: 'contains',
      urlValue: url,
      method: toRuleMethod(log.method)
    },
    action: {
      type: 'replaceBody',
      responseBody: starterBody(log, fullBody),
      statusCode: log.statusCode ?? 200,
      delayMs: 0,
      transformCode: 'return input;'
    },
    createdAt: now,
    updatedAt: now
  };
}

function starterBody(log: RequestLogEntry, fullBody?: string): string {
  const source = fullBody ?? (isPreviewTruncated(log) ? undefined : log.responseBodyPreview);
  return source ? prettyJsonPreview(source) : PLACEHOLDER_BODY;
}

function toRuleMethod(method: string): HttpMethod {
  const normalized = method.toUpperCase() as HttpMethod;
  return HTTP_METHODS.includes(normalized) ? normalized : 'ANY';
}

function safeRuleUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`;
  } catch {
    return value;
  }
}
