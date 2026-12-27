import { isAsciiPunctuation } from "./commonmark.ts";

export interface ScannedLinkDefinition {
  end: number;
  source: string;
  label: string;
  href: string;
  title?: string;
  hrefStart: number;
  hrefEnd: number;
  destAngle: boolean;
}

interface Cursor {
  text: string;
  index: number;
}

function skipSpaces(cursor: Cursor): void {
  while (cursor.text[cursor.index] === " " || cursor.text[cursor.index] === "\t") {
    cursor.index += 1;
  }
}

function atLineEnd(cursor: Cursor): boolean {
  const char = cursor.text[cursor.index];
  return char === undefined || char === "\n";
}

function scanLabel(cursor: Cursor): string | null {
  if (cursor.text[cursor.index] !== "[") return null;
  const start = cursor.index + 1;
  cursor.index += 1;
  let escaped = false;
  while (cursor.index < cursor.text.length) {
    const char = cursor.text[cursor.index]!;
    if (escaped) {
      escaped = false;
      cursor.index += 1;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      cursor.index += 1;
      continue;
    }
    if (char === "[") return null;
    if (char === "]") break;
    if (char === "\n") {
      let probe = cursor.index + 1;
      while (probe < cursor.text.length && cursor.text[probe] !== "\n") probe += 1;
      if (/^[ \t]*$/.test(cursor.text.slice(cursor.index + 1, probe))) return null;
    }
    if (cursor.index - start > 999) return null;
    cursor.index += 1;
  }
  if (cursor.text[cursor.index] !== "]") return null;
  const label = cursor.text.slice(start, cursor.index);
  if (!label.trim()) return null;
  if (label.startsWith("^")) return null;
  cursor.index += 1;
  if (cursor.text[cursor.index] !== ":") return null;
  cursor.index += 1;
  return label;
}

function scanAngleDestination(cursor: Cursor): string | null {
  if (cursor.text[cursor.index] !== "<") return null;
  cursor.index += 1;
  const start = cursor.index;
  let escaped = false;
  while (cursor.index < cursor.text.length) {
    const char = cursor.text[cursor.index]!;
    if (escaped) {
      escaped = false;
      cursor.index += 1;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      cursor.index += 1;
      continue;
    }
    if (char === "\n" || char === "<") return null;
    if (char === ">") {
      const href = cursor.text.slice(start, cursor.index);
      cursor.index += 1;
      return href;
    }
    cursor.index += 1;
  }
  return null;
}

function scanBareDestination(cursor: Cursor): string | null {
  const start = cursor.index;
  let depth = 0;
  while (cursor.index < cursor.text.length) {
    const char = cursor.text[cursor.index]!;
    if (char === "\\" && isAsciiPunctuation(cursor.text[cursor.index + 1])) {
      cursor.index += 2;
      continue;
    }
    if (char === "\n" || char === " " || char === "\t" || char === "<") break;
    if (char === "(") {
      depth += 1;
      cursor.index += 1;
      continue;
    }
    if (char === ")") {
      if (depth === 0) break;
      depth -= 1;
      cursor.index += 1;
      continue;
    }
    cursor.index += 1;
  }
  if (depth !== 0) return null;
  if (cursor.index === start) return null;
  return cursor.text.slice(start, cursor.index);
}

function scanTitleAt(
  cursor: Cursor,
  startIndex: number,
): { title: string; end: number } | null {
  const open = cursor.text[startIndex];
  if (open !== '"' && open !== "'" && open !== "(") return null;
  const close = open === "(" ? ")" : open;
  let index = startIndex + 1;
  let escaped = false;
  let lineBlank = false;
  while (index < cursor.text.length) {
    const char = cursor.text[index]!;
    if (escaped) {
      escaped = false;
      index += 1;
      continue;
    }
    if (char === "\\" && isAsciiPunctuation(cursor.text[index + 1])) {
      escaped = true;
      index += 1;
      continue;
    }
    if (char === "\n") {
      if (lineBlank) return null;
      lineBlank = true;
      index += 1;
      continue;
    }
    if (char === close) {
      return { title: cursor.text.slice(startIndex + 1, index), end: index + 1 };
    }
    if (char !== " " && char !== "\t") lineBlank = false;
    index += 1;
  }
  return null;
}

function onlyWhitespaceToLineEnd(text: string, from: number): boolean {
  let index = from;
  while (index < text.length && text[index] !== "\n") {
    if (text[index] !== " " && text[index] !== "\t") return false;
    index += 1;
  }
  return true;
}

function countLinesBefore(text: string, index: number): number {
  let count = 0;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text[i] === "\n") count += 1;
  }
  return count;
}

export function scanLinkDefinitionLines(
  lines: string[],
  startLine: number,
): ScannedLinkDefinition | null {
  if (startLine >= lines.length) return null;
  const first = lines[startLine]!;
  const lead = /^( {0,3})(?=\[)/.exec(first);
  if (!lead) return null;
  const tail = lines.slice(startLine);
  const text = tail.join("\n");
  const cursor: Cursor = { text, index: lead[0].length };
  const label = scanLabel(cursor);
  if (label === null) return null;
  skipSpaces(cursor);
  if (cursor.text[cursor.index] === "\n") {
    cursor.index += 1;
    skipSpaces(cursor);
    if (atLineEnd(cursor)) return null;
  }
  let href: string | null;
  const destStart = cursor.index;
  let destAngle = false;
  let hrefEnd = destStart;
  if (cursor.text[cursor.index] === "<") {
    destAngle = true;
    href = scanAngleDestination(cursor);
    if (href !== null) hrefEnd = cursor.index - 1;
  } else {
    href = scanBareDestination(cursor);
    if (href !== null) hrefEnd = cursor.index;
  }
  if (href === null) return null;
  const hrefStart = destAngle ? destStart + 1 : destStart;
  let endIndex = cursor.index;
  let title: string | undefined;
  let consumedTitle = false;
  const beforeTitleSpace = cursor.index;
  skipSpaces(cursor);
  if (!atLineEnd(cursor) && cursor.index === beforeTitleSpace) return null;
  if (atLineEnd(cursor)) {
    const beforeNewline = cursor.index;
    if (cursor.text[cursor.index] === "\n") {
      const probe = { text: cursor.text, index: cursor.index + 1 };
      skipSpaces(probe);
      const titleStart = probe.index;
      const nextLineTitle = scanTitleAt(probe, titleStart);
      if (nextLineTitle && onlyWhitespaceToLineEnd(cursor.text, nextLineTitle.end)) {
        title = nextLineTitle.title;
        cursor.index = nextLineTitle.end;
        consumedTitle = true;
      }
    }
    if (!consumedTitle) {
      endIndex = beforeNewline;
    } else {
      endIndex = cursor.index;
    }
  } else {
    const titleStart = cursor.index;
    const sameLine = scanTitleAt(cursor, titleStart);
    if (!sameLine || !onlyWhitespaceToLineEnd(cursor.text, sameLine.end)) {
      return null;
    }
    title = sameLine.title;
    cursor.index = sameLine.end;
    endIndex = cursor.index;
  }
  const lineCount = countLinesBefore(text, endIndex) + 1;
  const endLine = startLine + lineCount;
  const rawSource = lines.slice(startLine, endLine).join("\n");
  return {
    end: endLine,
    source: rawSource,
    label,
    href,
    ...(title !== undefined ? { title } : {}),
    hrefStart,
    hrefEnd,
    destAngle,
  };
}
