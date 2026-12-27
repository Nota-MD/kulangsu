export interface TagScan {
  end: number;
  tagName: string;
  selfClosing: boolean;
}

function isWhitespace(char: string | undefined): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\r";
}

function skipWhitespace(source: string, index: number, limit: number): number {
  let cursor = index;
  while (cursor < limit && isWhitespace(source[cursor])) cursor += 1;
  return cursor;
}

const ATTRIBUTE_NAME = /^[A-Za-z_:][A-Za-z0-9_.:-]*/;
const UNQUOTED_VALUE = /^[^ \t\n\r"'=<>`]+/;

export function scanOpenTagAt(
  source: string,
  start: number,
  limit: number,
): TagScan | null {
  if (source[start] !== "<") return null;
  const nameMatch = /^[A-Za-z][A-Za-z0-9-]*/.exec(
    source.slice(start + 1, Math.min(limit, start + 64)),
  );
  if (!nameMatch) return null;
  const tagName = nameMatch[0].toLowerCase();
  let cursor = start + 1 + nameMatch[0].length;
  if (cursor >= limit) return null;
  while (cursor < limit) {
    const char = source[cursor]!;
    if (char === ">") {
      return { end: cursor + 1, tagName, selfClosing: false };
    }
    if (char === "/" && source[cursor + 1] === ">") {
      return { end: cursor + 2, tagName, selfClosing: true };
    }
    if (!isWhitespace(char)) return null;
    cursor = skipWhitespace(source, cursor, limit);
    if (source[cursor] === ">") {
      return { end: cursor + 1, tagName, selfClosing: false };
    }
    if (source[cursor] === "/" && source[cursor + 1] === ">") {
      return { end: cursor + 2, tagName, selfClosing: true };
    }
    const attrName = ATTRIBUTE_NAME.exec(source.slice(cursor, limit));
    if (!attrName) return null;
    cursor += attrName[0].length;
    const afterName = cursor;
    cursor = skipWhitespace(source, cursor, limit);
    if (source[cursor] !== "=") {
      cursor = afterName;
      continue;
    }
    cursor += 1;
    cursor = skipWhitespace(source, cursor, limit);
    const quote = source[cursor];
    if (quote === '"' || quote === "'") {
      const close = source.indexOf(quote, cursor + 1);
      if (close < 0 || close >= limit) return null;
      cursor = close + 1;
      continue;
    }
    const value = UNQUOTED_VALUE.exec(source.slice(cursor, limit));
    if (!value) return null;
    cursor += value[0].length;
  }
  return null;
}

export function scanCloseTagAt(
  source: string,
  start: number,
  limit: number,
): TagScan | null {
  if (source[start] !== "<" || source[start + 1] !== "/") return null;
  const nameMatch = /^[A-Za-z][A-Za-z0-9-]*/.exec(
    source.slice(start + 2, Math.min(limit, start + 66)),
  );
  if (!nameMatch) return null;
  let cursor = start + 2 + nameMatch[0].length;
  cursor = skipWhitespace(source, cursor, limit);
  if (source[cursor] !== ">") return null;
  return {
    end: cursor + 1,
    tagName: nameMatch[0].toLowerCase(),
    selfClosing: false,
  };
}
