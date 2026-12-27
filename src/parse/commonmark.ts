import { scanEntity } from "./entity.ts";

export const ESCAPABLE_ASCII = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";

export function isAsciiPunctuation(value: string | undefined): boolean {
  return value !== undefined && value.length === 1 &&
    ESCAPABLE_ASCII.includes(value);
}

export function decodeCommonMark(value: string): string {
  let output = "";
  let index = 0;
  while (index < value.length) {
    const char = value[index]!;
    if (char === "\\" && isAsciiPunctuation(value[index + 1])) {
      output += value[index + 1];
      index += 2;
      continue;
    }
    if (char === "&") {
      const entity = scanEntity(value, index, value.length);
      if (entity) {
        output += entity.decoded;
        index = entity.end;
        continue;
      }
    }
    output += char;
    index += 1;
  }
  return output;
}

const HREF_SAFE = /^[A-Za-z0-9\-_.+!*'(),%#@?=;:/&$~]$/;
const encoder = new TextEncoder();

export function encodeHref(value: string): string {
  let output = "";
  for (const char of value) {
    if (char.length === 1 && HREF_SAFE.test(char)) {
      output += char;
      continue;
    }
    for (const byte of encoder.encode(char)) {
      output += `%${byte.toString(16).toUpperCase().padStart(2, "0")}`;
    }
  }
  return output;
}

export function normalizeHref(raw: string): string {
  return encodeHref(decodeCommonMark(raw));
}

export function normalizeCodeSpan(raw: string): string {
  const text = raw.replace(/\r\n?/g, "\n").replace(/\n/g, " ");
  if (
    text.length >= 2 &&
    text.startsWith(" ") &&
    text.endsWith(" ") &&
    !/^ +$/.test(text)
  ) {
    return text.slice(1, -1);
  }
  return text;
}

export function firstInfoWord(info: string): string {
  const trimmed = info.trim();
  if (!trimmed) return "";
  return decodeCommonMark(trimmed.split(/\s+/, 1)[0] ?? "");
}

export function leadingIndentColumns(line: string): number {
  let columns = 0;
  for (const char of line) {
    if (char === " ") {
      columns += 1;
      continue;
    }
    if (char === "\t") {
      columns += 4 - (columns % 4);
      continue;
    }
    break;
  }
  return columns;
}

export function expandTabs(line: string): string {
  let output = "";
  let column = 0;
  for (const char of line) {
    if (char === "\t") {
      const width = 4 - (column % 4);
      output += " ".repeat(width);
      column += width;
      continue;
    }
    output += char;
    column += 1;
  }
  return output;
}

export function expandLeadingWhitespace(line: string): string {
  let column = 0;
  let index = 0;
  let output = "";
  while (index < line.length) {
    const char = line[index]!;
    if (char === " ") {
      output += " ";
      column += 1;
      index += 1;
      continue;
    }
    if (char === "\t") {
      const width = 4 - (column % 4);
      output += " ".repeat(width);
      column += width;
      index += 1;
      continue;
    }
    break;
  }
  return output + line.slice(index);
}

export function expandMarkerIndent(line: string, quoteDepth: number): string {
  let column = 0;
  let index = 0;
  let quotes = 0;
  let output = "";
  while (index < line.length) {
    const char = line[index]!;
    if (char === " " || char === "\t") {
      if (char === " ") {
        output += " ";
        column += 1;
      } else {
        const width = 4 - (column % 4);
        output += " ".repeat(width);
        column += width;
      }
      index += 1;
      continue;
    }
    if (quotes < quoteDepth && char === ">") {
      output += ">";
      column += 1;
      quotes += 1;
      index += 1;
      continue;
    }
    break;
  }
  return output + line.slice(index);
}

export function consumeIndentColumns(
  line: string,
  maxColumns: number,
): { prefix: string; content: string; consumed: number } {
  const expanded = expandLeadingWhitespace(line);
  let consumed = 0;
  while (consumed < maxColumns && expanded[consumed] === " ") consumed += 1;
  return {
    prefix: expanded.slice(0, consumed),
    content: expanded.slice(consumed),
    consumed,
  };
}

export function stripIndentColumns(line: string, columns: number): string {
  return consumeIndentColumns(line, columns).content;
}

export function isBlankLine(line: string): boolean {
  return /^[ \t]*$/.test(line);
}

export function decodeInfoString(info: string): string {
  return decodeCommonMark(info.trim());
}
