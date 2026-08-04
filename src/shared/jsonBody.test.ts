import { describe, expect, it } from 'vitest';
import { formatJsonBody, verifyJsonBody } from './jsonBody';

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

  it('formats valid JSON bodies', () => {
    const result = formatJsonBody('{"items":[{"id":1}]}');

    expect(result).toEqual({
      valid: true,
      formatted: '{\n  "items": [\n    {\n      "id": 1\n    }\n  ]\n}'
    });
  });
});
