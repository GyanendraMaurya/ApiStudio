import {
  applyEdits,
  createScanner,
  format,
  parse,
  printParseErrorCode,
  type ParseError,
  type ParseErrorCode,
  type ParseOptions,
  type SyntaxKind
} from 'jsonc-parser';

/**
 * JSON body helpers for the rule editor and Studio previews.
 *
 * Formatting is token based (jsonc-parser), never JSON.parse -> JSON.stringify,
 * so number literals such as 64-bit IDs or `1.10`, key order and string escapes
 * are preserved exactly as the user wrote them.
 */

export type JsonIndent = 2 | 4 | 'tab';

export interface JsonBodyError {
  message: string;
  line: number;
  column: number;
  offset: number;
}

export type JsonVerificationResult =
  | { valid: true; value: unknown }
  | ({ valid: false; error: string } & JsonBodyError);

export type JsonFormatResult =
  | { valid: true; formatted: string; cleaned: boolean }
  | ({ valid: false; error: string } & JsonBodyError);

const STRICT_OPTIONS: ParseOptions = { disallowComments: true, allowTrailingComma: false, allowEmptyContent: false };
const LENIENT_OPTIONS: ParseOptions = { disallowComments: false, allowTrailingComma: true, allowEmptyContent: false };

/** Strict check used before saving: the stored body is served as-is, so it must be plain JSON. */
export function verifyJsonBody(source: string): JsonVerificationResult {
  const errors: ParseError[] = [];
  const value = parse(source, errors, STRICT_OPTIONS);
  const failure = firstError(source, errors);
  return failure ?? { valid: true, value };
}

/** Pretty-prints JSON. Comments and trailing commas are accepted and removed. */
export function formatJsonBody(source: string, indent: JsonIndent = 2): JsonFormatResult {
  const compact = minifyJsonBody(source);
  if (!compact.valid) {
    return compact;
  }

  const options = {
    tabSize: indent === 'tab' ? 1 : indent,
    insertSpaces: indent !== 'tab',
    eol: '\n',
    insertFinalNewline: false
  };
  return {
    valid: true,
    formatted: applyEdits(compact.formatted, format(compact.formatted, undefined, options)),
    cleaned: compact.cleaned
  };
}

/** Collapses JSON onto one line. Comments and trailing commas are accepted and removed. */
export function minifyJsonBody(source: string): JsonFormatResult {
  const errors: ParseError[] = [];
  parse(source, errors, LENIENT_OPTIONS);
  const failure = firstError(source, errors);
  if (failure) {
    return failure;
  }

  const tokens = significantTokens(source);
  let cleaned = false;
  let formatted = '';
  tokens.forEach((token, index) => {
    const next = tokens[index + 1];
    const danglingComma =
      token.kind === Kind.CommaToken &&
      (next?.kind === Kind.CloseBraceToken || next?.kind === Kind.CloseBracketToken);
    if (danglingComma) {
      cleaned = true;
      return;
    }
    formatted += token.text;
  });

  cleaned ||= hasComments(source);
  return { valid: true, formatted, cleaned };
}

/** Best-effort pretty print for read-only previews; returns the original text if it is not JSON (or truncated). */
export function prettyJsonPreview(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) {
    return text;
  }
  const result = formatJsonBody(text);
  return result.valid ? result.formatted : text;
}

export function describeJsonError(error: JsonBodyError): string {
  return `${error.message} (line ${error.line}, column ${error.column})`;
}

// jsonc-parser declares SyntaxKind as a `const enum`, which `isolatedModules` cannot read at runtime.
const Kind = {
  CloseBraceToken: 2 as SyntaxKind,
  CloseBracketToken: 4 as SyntaxKind,
  CommaToken: 5 as SyntaxKind,
  LineCommentTrivia: 12 as SyntaxKind,
  BlockCommentTrivia: 13 as SyntaxKind,
  EOF: 17 as SyntaxKind
};

interface Token {
  kind: SyntaxKind;
  text: string;
}

function significantTokens(source: string): Token[] {
  const scanner = createScanner(source, true);
  const tokens: Token[] = [];
  for (let kind = scanner.scan(); kind !== Kind.EOF; kind = scanner.scan()) {
    const offset = scanner.getTokenOffset();
    tokens.push({ kind, text: source.slice(offset, offset + scanner.getTokenLength()) });
  }
  return tokens;
}

function hasComments(source: string): boolean {
  const scanner = createScanner(source, false);
  for (let kind = scanner.scan(); kind !== Kind.EOF; kind = scanner.scan()) {
    if (kind === Kind.LineCommentTrivia || kind === Kind.BlockCommentTrivia) {
      return true;
    }
  }
  return false;
}

function firstError(source: string, errors: ParseError[]): ({ valid: false; error: string } & JsonBodyError) | undefined {
  const [error] = errors;
  if (!error) {
    return undefined;
  }

  const message = source.trim() ? errorMessage(error.error) : 'Body is empty';
  const { line, column } = lineAndColumn(source, error.offset);
  const details = { message, line, column, offset: error.offset };
  return { valid: false, error: describeJsonError(details), ...details };
}

function lineAndColumn(source: string, offset: number): { line: number; column: number } {
  const before = source.slice(0, offset);
  const lines = before.split('\n');
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

const ERROR_MESSAGES: Partial<Record<ReturnType<typeof printParseErrorCode>, string>> = {
  InvalidSymbol: 'Unexpected character',
  InvalidNumberFormat: 'Invalid number',
  PropertyNameExpected: 'Expected a property name in double quotes',
  ValueExpected: 'Expected a value',
  ColonExpected: 'Expected ":"',
  CommaExpected: 'Missing comma',
  CloseBraceExpected: 'Missing closing "}"',
  CloseBracketExpected: 'Missing closing "]"',
  EndOfFileExpected: 'Unexpected content after the JSON value',
  InvalidCommentToken: 'Comments are not allowed (use Format to remove them)',
  UnexpectedEndOfComment: 'Unterminated comment',
  UnexpectedEndOfString: 'Unterminated string',
  UnexpectedEndOfNumber: 'Incomplete number',
  InvalidUnicode: 'Invalid unicode escape',
  InvalidEscapeCharacter: 'Invalid escape character',
  InvalidCharacter: 'Invalid character in string'
};

function errorMessage(code: ParseErrorCode): string {
  return ERROR_MESSAGES[printParseErrorCode(code)] ?? 'Invalid JSON';
}
