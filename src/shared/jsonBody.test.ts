import { describe, expect, it } from 'vitest';
import { formatJsonBody, minifyJsonBody, prettyJsonPreview, verifyJsonBody } from './jsonBody';

describe('jsonBody', () => {
  it('verifies valid JSON bodies', () => {
    const result = verifyJsonBody('{"ok":true}');

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.value).toEqual({ ok: true });
    }
  });

  it('returns a useful error for invalid JSON bodies', () => {
    const result = verifyJsonBody('{"ok":');

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it('reports the line and column of a syntax error', () => {
    const result = verifyJsonBody('{\n  "a": 1\n  "b": 2\n}');

    expect(result).toMatchObject({ valid: false, message: 'Missing comma', line: 3, column: 3 });
    if (!result.valid) {
      expect(result.error).toBe('Missing comma (line 3, column 3)');
    }
  });

  it('rejects comments and trailing commas when saving', () => {
    expect(verifyJsonBody('{"a":1 // note\n}').valid).toBe(false);
    expect(verifyJsonBody('{"a":1,}').valid).toBe(false);
  });

  it('rejects an empty body', () => {
    expect(verifyJsonBody('   ')).toMatchObject({ valid: false, message: 'Body is empty' });
  });

  it('formats valid JSON bodies', () => {
    const result = formatJsonBody('{"items":[{"id":1}]}');

    expect(result).toEqual({
      valid: true,
      cleaned: false,
      formatted: '{\n  "items": [\n    {\n      "id": 1\n    }\n  ]\n}'
    });
  });

  it('preserves large numbers and number literals exactly', () => {
    const result = formatJsonBody('{"id":12345678901234567890,"price":1.10,"e":1E+3}');

    expect(result.valid && result.formatted).toBe('{\n  "id": 12345678901234567890,\n  "price": 1.10,\n  "e": 1E+3\n}');
  });

  it('preserves key order and string escapes', () => {
    const result = formatJsonBody('{"z":"a\\u00e9\\n","a":"\\"q\\""}');

    expect(result.valid && result.formatted).toBe('{\n  "z": "a\\u00e9\\n",\n  "a": "\\"q\\""\n}');
  });

  it('supports 4-space and tab indentation', () => {
    expect(formatJsonBody('{"a":[1]}', 4)).toMatchObject({ formatted: '{\n    "a": [\n        1\n    ]\n}' });
    expect(formatJsonBody('{"a":[1]}', 'tab')).toMatchObject({ formatted: '{\n\t"a": [\n\t\t1\n\t]\n}' });
  });

  it('removes comments and trailing commas while formatting', () => {
    const result = formatJsonBody('{\n  // user\n  "a": 1, /* x */\n  "b": [1, 2,],\n}');

    expect(result).toEqual({ valid: true, cleaned: true, formatted: '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}' });
    if (result.valid) {
      expect(verifyJsonBody(result.formatted).valid).toBe(true);
    }
  });

  it('keeps comment-like text inside strings', () => {
    expect(formatJsonBody('{"url":"https://x.dev/*a*/"}')).toMatchObject({
      cleaned: false,
      formatted: '{\n  "url": "https://x.dev/*a*/"\n}'
    });
  });

  it('keeps empty objects and arrays compact', () => {
    expect(formatJsonBody('{"a":{},"b":[]}')).toMatchObject({ formatted: '{\n  "a": {},\n  "b": []\n}' });
  });

  it('formats top-level scalars', () => {
    expect(formatJsonBody(' 42 ')).toMatchObject({ valid: true, formatted: '42' });
  });

  it('minifies JSON bodies', () => {
    expect(minifyJsonBody('{\n  "a": [ 1, 2 ],\n  "b": "x y"\n}')).toEqual({
      valid: true,
      cleaned: false,
      formatted: '{"a":[1,2],"b":"x y"}'
    });
  });

  it('returns errors with an offset when formatting invalid JSON', () => {
    const result = formatJsonBody("{'a': 1}");

    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.offset).toBe(1);
    }
  });

  it('pretty prints previews and leaves non-JSON or truncated previews alone', () => {
    expect(prettyJsonPreview('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyJsonPreview('<html></html>')).toBe('<html></html>');
    expect(prettyJsonPreview('{"a":[1,2\n...')).toBe('{"a":[1,2\n...');
  });
});
