import type { InlineToken } from "./inline-lexer.ts";

export interface EmphasisDelimiter {
  token: InlineToken;
  char: "*" | "_";
  canOpen: boolean;
  canClose: boolean;
  originalLength: number;
  active: boolean;
}

function isOddMatch(
  opener: EmphasisDelimiter,
  closer: EmphasisDelimiter,
): boolean {
  if (!opener.canClose && !closer.canOpen) return false;
  const sum = opener.originalLength + closer.originalLength;
  if (sum % 3 !== 0) return false;
  return !(
    opener.originalLength % 3 === 0 && closer.originalLength % 3 === 0
  );
}

function mergeTextTokens(
  source: string,
  tokens: InlineToken[],
): InlineToken[] {
  const output: InlineToken[] = [];
  for (const token of tokens) {
    if (token.children) {
      token.children = mergeTextTokens(source, token.children);
    }
    if (token.type === "text") {
      if (token.attrs.delimiter) delete token.attrs.delimiter;
      const previous = output[output.length - 1];
      if (
        previous && previous.type === "text" &&
        previous.end === token.start
      ) {
        previous.end = token.end;
        previous.raw = source.slice(previous.start, previous.end);
        continue;
      }
    }
    output.push(token);
  }
  return output;
}

function findOpener(
  delimiters: EmphasisDelimiter[],
  closerIndex: number,
  closer: EmphasisDelimiter,
  tokens: InlineToken[],
): EmphasisDelimiter | null {
  const closerIndexInTokens = tokens.indexOf(closer.token);
  for (let index = closerIndex - 1; index >= 0; index -= 1) {
    const candidate = delimiters[index]!;
    if (!candidate.active || !candidate.canOpen) continue;
    if (candidate.char !== closer.char) continue;
    const candidateIndex = tokens.indexOf(candidate.token);
    if (candidateIndex < 0 || candidateIndex >= closerIndexInTokens) continue;
    if (isOddMatch(candidate, closer)) continue;
    return candidate;
  }
  return null;
}

export function resolveEmphasis(
  source: string,
  initialTokens: InlineToken[],
  delimiters: EmphasisDelimiter[],
): InlineToken[] {
  const tokens = initialTokens;
  for (let closerIndex = 0; closerIndex < delimiters.length; closerIndex += 1) {
    const closer = delimiters[closerIndex]!;
    if (!closer.active || !closer.canClose) continue;
    while (closer.active) {
      const opener = findOpener(delimiters, closerIndex, closer, tokens);
      if (!opener) break;
      const openerIndex = tokens.indexOf(opener.token);
      const closerTokenIndex = tokens.indexOf(closer.token);
      if (openerIndex < 0 || closerTokenIndex < 0) {
        closer.active = false;
        break;
      }
      if (openerIndex >= closerTokenIndex) break;
      const openerLength = opener.token.end - opener.token.start;
      const closerLength = closer.token.end - closer.token.start;
      if (openerLength <= 0 || closerLength <= 0) {
        closer.active = false;
        break;
      }
      const use = openerLength >= 2 && closerLength >= 2 ? 2 : 1;
      const openerStart = opener.token.start;
      const openerEnd = opener.token.end;
      const closerStart = closer.token.start;
      const closerEnd = closer.token.end;
      for (let index = closerIndex - 1; index >= 0; index -= 1) {
        const between = delimiters[index]!;
        if (between === opener) break;
        if (between.active) between.active = false;
      }
      const children = tokens.slice(openerIndex + 1, closerTokenIndex);
      const parent: InlineToken = {
        type: use === 2 ? "strong" : "em",
        start: openerEnd - use,
        end: closerStart + use,
        raw: source.slice(openerEnd - use, closerStart + use),
        attrs: {
          marker: closer.char.repeat(use),
          contentStart: openerEnd,
          contentEnd: closerStart,
        },
        children,
      };
      const replacement: InlineToken[] = [];
      if (openerStart < openerEnd - use) {
        opener.token.end = openerEnd - use;
        opener.token.raw = source.slice(openerStart, openerEnd - use);
        replacement.push(opener.token);
      } else {
        opener.active = false;
      }
      replacement.push(parent);
      if (closerStart + use < closerEnd) {
        closer.token.start = closerStart + use;
        closer.token.raw = source.slice(closerStart + use, closerEnd);
        replacement.push(closer.token);
      } else {
        closer.active = false;
      }
      tokens.splice(
        openerIndex,
        closerTokenIndex - openerIndex + 1,
        ...replacement,
      );
      if (!closer.active) break;
    }
  }
  return mergeTextTokens(source, tokens);
}
