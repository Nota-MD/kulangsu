import type { BlockAttrs } from "./types.ts";

export interface LinePrefixParts {
  prefix: string;
  content: string;
}

export function stripQuoteMarkers(line: string, depth: number): LinePrefixParts {
  let rest = line;
  let prefix = "";
  for (let count = 0; count < depth; count += 1) {
    const match = /^( {0,3}> ?)/.exec(rest);
    if (!match) break;
    prefix += match[0];
    rest = rest.slice(match[0].length);
  }
  return { prefix, content: rest };
}

export function stripIndent(line: string, indent: number): LinePrefixParts {
  let rest = line;
  let prefix = "";
  let count = 0;
  while (count < indent && rest.length > 0) {
    const char = rest[0]!;
    if (char === " ") {
      prefix += char;
      rest = rest.slice(1);
      count += 1;
      continue;
    }
    if (char === "\t") {
      prefix += char;
      rest = rest.slice(1);
      count = indent;
      continue;
    }
    break;
  }
  return { prefix, content: rest };
}

export function splitLinePrefix(line: string, attrs: BlockAttrs): LinePrefixParts {
  let prefix = "";
  let content = line;
  const quoteDepth = Number(attrs.quoteDepth ?? 0);
  if (quoteDepth > 0) {
    const quote = stripQuoteMarkers(content, quoteDepth);
    prefix += quote.prefix;
    content = quote.content;
  }
  const listIndent = Number(attrs.listIndent ?? 0);
  if (listIndent > 0) {
    const indent = stripIndent(content, listIndent);
    prefix += indent.prefix;
    content = indent.content;
  }
  return { prefix, content };
}

export function splitBlockLines(
  source: string,
  attrs: BlockAttrs,
): { rawLines: string[]; lines: string[]; prefixes: string[] } {
  const rawLines = source.split("\n");
  const lines: string[] = [];
  const prefixes: string[] = [];
  for (const raw of rawLines) {
    const parts = splitLinePrefix(raw, attrs);
    prefixes.push(parts.prefix);
    lines.push(parts.content);
  }
  return { rawLines, lines, prefixes };
}

export function stripPrefixSource(source: string, attrs: BlockAttrs): string {
  if (!hasBlockPrefix(attrs)) return source;
  return source.split("\n").map((line) => splitLinePrefix(line, attrs).content).join("\n");
}

export function leadingIndent(line: string): number {
  let count = 0;
  while (count < line.length) {
    const char = line[count]!;
    if (char === " ") {
      count += 1;
      continue;
    }
    if (char === "\t") {
      count += 2;
      continue;
    }
    break;
  }
  return count;
}

export function hasBlockPrefix(attrs: BlockAttrs): boolean {
  return Number(attrs.quoteDepth ?? 0) > 0 || Number(attrs.listIndent ?? 0) > 0;
}
