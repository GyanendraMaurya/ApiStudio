export type JsonVerificationResult =
  | { valid: true; value: unknown }
  | { valid: false; error: string };

export type JsonFormatResult =
  | { valid: true; formatted: string }
  | { valid: false; error: string };

export function verifyJsonBody(source: string): JsonVerificationResult {
  try {
    return { valid: true, value: JSON.parse(source) };
  } catch (error) {
    return { valid: false, error: jsonErrorMessage(error) };
  }
}

export function formatJsonBody(source: string, spaces = 2): JsonFormatResult {
  const result = verifyJsonBody(source);
  if (!result.valid) {
    return result;
  }

  return {
    valid: true,
    formatted: JSON.stringify(result.value, null, spaces)
  };
}

function jsonErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
