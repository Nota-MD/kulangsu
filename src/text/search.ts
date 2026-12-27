export interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
}

export interface SearchMatch {
  start: number;
  end: number;
  text: string;
  line: number;
  column: number;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "\n") starts.push(index + 1);
  }
  return starts;
}

function positionOf(starts: number[], offset: number): { line: number; column: number } {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (starts[mid]! <= offset) low = mid;
    else high = mid - 1;
  }
  return { line: low + 1, column: offset - starts[low]! + 1 };
}

function isWordChar(char: string | undefined): boolean {
  return !!char && /[\p{L}\p{N}_]/u.test(char);
}

function buildRegExp(query: string, options: SearchOptions): RegExp | null {
  if (!query) return null;
  const pattern = options.regex ? query : escapeRegExp(query);
  try {
    return new RegExp(pattern, options.caseSensitive ? "g" : "gi");
  } catch {
    return null;
  }
}

function accepts(
  text: string,
  start: number,
  end: number,
  options: SearchOptions,
): boolean {
  if (!options.wholeWord) return true;
  const before = start > 0 ? text[start - 1] : undefined;
  const after = end < text.length ? text[end] : undefined;
  if (isWordChar(before) && isWordChar(text[start])) return false;
  if (isWordChar(after) && isWordChar(text[end - 1])) return false;
  return true;
}

export function findMatches(
  text: string,
  query: string,
  options: SearchOptions = {},
): SearchMatch[] {
  const regex = buildRegExp(query, options);
  if (!regex) return [];
  const starts = lineStarts(text);
  const matches: SearchMatch[] = [];
  let result: RegExpExecArray | null;
  while ((result = regex.exec(text)) !== null) {
    if (result[0].length === 0) {
      regex.lastIndex += 1;
      if (regex.lastIndex > text.length) break;
      continue;
    }
    const start = result.index;
    const end = start + result[0].length;
    if (!accepts(text, start, end, options)) continue;
    const position = positionOf(starts, start);
    matches.push({
      start,
      end,
      text: result[0],
      line: position.line,
      column: position.column,
    });
  }
  return matches;
}

function expandReplacement(replacement: string, result: RegExpExecArray): string {
  return replacement.replace(/\$(\$|&|\d{1,2})/g, (match, token: string) => {
    if (token === "$") return "$";
    if (token === "&") return result[0];
    const index = Number(token);
    if (index === 0) return result[0];
    if (index >= 1 && index < result.length) return result[index] ?? "";
    return match;
  });
}

export function replaceAllMatches(
  text: string,
  query: string,
  replacement: string,
  options: SearchOptions = {},
): { text: string; count: number } {
  const regex = buildRegExp(query, options);
  if (!regex) return { text, count: 0 };
  const pieces: string[] = [];
  let cursor = 0;
  let count = 0;
  let result: RegExpExecArray | null;
  while ((result = regex.exec(text)) !== null) {
    if (result[0].length === 0) {
      regex.lastIndex += 1;
      if (regex.lastIndex > text.length) break;
      continue;
    }
    const start = result.index;
    const end = start + result[0].length;
    if (!accepts(text, start, end, options)) continue;
    pieces.push(text.slice(cursor, start));
    pieces.push(expandReplacement(replacement, result));
    cursor = end;
    count += 1;
  }
  if (count === 0) return { text, count: 0 };
  pieces.push(text.slice(cursor));
  return { text: pieces.join(""), count };
}
