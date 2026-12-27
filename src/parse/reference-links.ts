import {
  normalizeReferenceLabel,
  type LinkDefinition,
  type LinkDefinitions,
} from "./reference.ts";
import { isAsciiPunctuation } from "./commonmark.ts";
import { scanInlineHtml } from "./html.ts";
import { scanAngleAutolink } from "./inline-autolink.ts";

export interface LabelScan {
  labelStart: number;
  labelEnd: number;
}

export interface ReferenceMatch {
  end: number;
  labelStart: number;
  labelEnd: number;
  href: string;
  title: string;
  hasTitle: boolean;
  referenceLabel: string;
  referenceForm: "shortcut" | "collapsed" | "full";
  refLabelStart: number;
  refLabelEnd: number;
  missing: boolean;
}

function findBacktickRunLocal(
  source: string,
  length: number,
  from: number,
  limit: number,
): number {
  let index = from;
  while (index < limit) {
    if (source[index] !== "`") {
      index += 1;
      continue;
    }
    let run = 0;
    while (index + run < limit && source[index + run] === "`") run += 1;
    if (run === length) return index;
    index += run;
  }
  return -1;
}

function isBlankSlice(source: string, from: number, to: number): boolean {
  return /^[ \t]*$/.test(source.slice(from, to));
}

export function scanLabel(
  source: string,
  start: number,
  limit: number,
  image: boolean,
): LabelScan | null {
  if (image) {
    if (source[start] !== "!" || source[start + 1] !== "[") return null;
  } else if (source[start] !== "[") {
    return null;
  }
  const labelStart = start + (image ? 2 : 1);
  let depth = 1;
  let index = labelStart;
  while (index < limit && depth > 0) {
    const char = source[index]!;
    if (char === "\\") {
      index += 2;
      continue;
    }
    if (char === "`") {
      let run = 0;
      while (index + run < limit && source[index + run] === "`") run += 1;
      const close = findBacktickRunLocal(source, run, index + run, limit);
      index = close >= 0 ? close + run : index + run;
      continue;
    }
    if (char === "<") {
      const auto = scanAngleAutolink(source, index, limit);
      if (auto) {
        index = auto.end;
        continue;
      }
      const html = scanInlineHtml(source, index, limit);
      if (html) {
        index = html.end;
        continue;
      }
    }
    if (char === "[") depth += 1;
    if (char === "]") depth -= 1;
    if (depth === 0) break;
    index += 1;
  }
  if (depth !== 0) return null;
  return { labelStart, labelEnd: index };
}

function scanReferenceLabel(
  source: string,
  start: number,
  limit: number,
): { label: string; end: number } | null {
  if (source[start] !== "[") return null;
  let index = start + 1;
  let escaped = false;
  while (index < limit) {
    const char = source[index]!;
    if (escaped) {
      escaped = false;
      index += 1;
      continue;
    }
    if (char === "\\") {
      escaped = true;
      index += 1;
      continue;
    }
    if (char === "[") return null;
    if (char === "]") {
      const label = source.slice(start + 1, index);
      if (label.length > 999) return null;
      return { label, end: index + 1 };
    }
    if (char === "\n") {
      let next = index + 1;
      while (next < limit && source[next] !== "\n" && source[next] !== "]") {
        next += 1;
      }
      if (isBlankSlice(source, index + 1, next)) return null;
    }
    index += 1;
  }
  return null;
}

export function scanReference(
  source: string,
  start: number,
  limit: number,
  image: boolean,
  definitions: LinkDefinitions | undefined,
  allowMissing = false,
): ReferenceMatch | null {
  if (!allowMissing && (!definitions || definitions.size === 0)) return null;
  const label = scanLabel(source, start, limit, image);
  if (!label) return null;
  const labelText = source.slice(label.labelStart, label.labelEnd);
  if (!labelText.trim()) return null;
  const after = label.labelEnd + 1;
  let referenceLabel = labelText;
  let referenceForm: "shortcut" | "collapsed" | "full" = "shortcut";
  let refLabelStart = label.labelStart;
  let refLabelEnd = label.labelEnd;
  let end = after;
  if (source[after] === "[") {
    const explicit = scanReferenceLabel(source, after, limit);
    if (!explicit) return null;
    if (explicit.label.length > 0) {
      if (!explicit.label.trim()) return null;
      referenceLabel = explicit.label;
      referenceForm = "full";
      refLabelStart = after + 1;
      refLabelEnd = explicit.end - 1;
      end = explicit.end;
    } else {
      referenceForm = "collapsed";
      end = explicit.end;
    }
  }
  const definition: LinkDefinition | undefined = definitions?.get(
    normalizeReferenceLabel(referenceLabel),
  );
  if (!definition && !allowMissing) return null;
  return {
    end,
    labelStart: label.labelStart,
    labelEnd: label.labelEnd,
    href: definition?.href ?? "",
    title: definition?.title ?? "",
    hasTitle: definition?.title !== undefined,
    referenceLabel,
    referenceForm,
    refLabelStart,
    refLabelEnd,
    missing: !definition,
  };
}

export interface BracketScan {
  labelStart: number;
  labelEnd: number;
  openParen: number;
  closeParen: number;
  end: number;
  href: string;
  title: string;
  hasTitle: boolean;
  hrefStart: number;
  hrefEnd: number;
  destAngle: boolean;
  titleStart: number;
  titleEnd: number;
  titleQuote: string;
}

function isAsciiWhitespace(char: string | undefined): boolean {
  return char === " " || char === "\t" || char === "\n";
}

function skipLinkWhitespace(
  source: string,
  index: number,
  limit: number,
): number {
  let cursor = index;
  while (cursor < limit && isAsciiWhitespace(source[cursor])) cursor += 1;
  return cursor;
}

function scanLinkTitle(
  source: string,
  start: number,
  limit: number,
): { title: string; end: number; quote: string } | null {
  const open = source[start];
  if (open !== '"' && open !== "'" && open !== "(") return null;
  const close = open === "(" ? ")" : open;
  let cursor = start + 1;
  while (cursor < limit) {
    const char = source[cursor]!;
    if (char === "\\" && isAsciiPunctuation(source[cursor + 1])) {
      cursor += 2;
      continue;
    }
    if (char === close) {
      const title = source.slice(start + 1, cursor);
      if (/(?:^|\n)[ \t]*\n/.test(title)) return null;
      return { title, end: cursor + 1, quote: open };
    }
    cursor += 1;
  }
  return null;
}

export function scanBracket(
  source: string,
  start: number,
  limit: number,
  image: boolean,
): BracketScan | null {
  const label = scanLabel(source, start, limit, image);
  if (!label) return null;
  const { labelStart, labelEnd } = label;
  if (source[labelEnd + 1] !== "(") return null;
  const openParen = labelEnd + 1;
  let cursor = skipLinkWhitespace(source, openParen + 1, limit);
  let href = "";
  let hrefStart = cursor;
  let hrefEnd = cursor;
  let destAngle = false;
  let closedDestination = false;
  if (source[cursor] === "<") {
    destAngle = true;
    hrefStart = cursor + 1;
    cursor += 1;
    let escaped = false;
    while (cursor < limit) {
      const char = source[cursor]!;
      if (escaped) {
        escaped = false;
        cursor += 1;
        continue;
      }
      if (char === "\\" && isAsciiPunctuation(source[cursor + 1])) {
        escaped = true;
        cursor += 1;
        continue;
      }
      if (char === "\n" || char === "<") return null;
      if (char === ">") {
        hrefEnd = cursor;
        href = source.slice(hrefStart, cursor);
        cursor += 1;
        closedDestination = true;
        break;
      }
      cursor += 1;
    }
    if (!closedDestination) return null;
    if (
      cursor < limit && source[cursor] !== ")" &&
      !isAsciiWhitespace(source[cursor])
    ) {
      return null;
    }
  } else {
    const bareStart = cursor;
    let parens = 0;
    while (cursor < limit) {
      const char = source[cursor]!;
      if (char === "\\" && isAsciiPunctuation(source[cursor + 1])) {
        cursor += 2;
        continue;
      }
      if (char === "(") {
        parens += 1;
        cursor += 1;
        continue;
      }
      if (char === ")") {
        if (parens === 0) break;
        parens -= 1;
        cursor += 1;
        continue;
      }
      if (isAsciiWhitespace(char)) break;
      cursor += 1;
    }
    if (parens !== 0) return null;
    hrefStart = bareStart;
    hrefEnd = cursor;
    href = source.slice(hrefStart, cursor);
  }
  cursor = skipLinkWhitespace(source, cursor, limit);
  let title = "";
  let hasTitle = false;
  let titleStart = -1;
  let titleEnd = -1;
  let titleQuote = "";
  if (source[cursor] === '"' || source[cursor] === "'" || source[cursor] === "(") {
    const titleMatch = scanLinkTitle(source, cursor, limit);
    if (!titleMatch) return null;
    title = titleMatch.title;
    hasTitle = true;
    titleStart = cursor;
    titleEnd = titleMatch.end;
    titleQuote = titleMatch.quote;
    cursor = skipLinkWhitespace(source, titleMatch.end, limit);
  }
  if (source[cursor] !== ")") return null;
  const closeParen = cursor;
  return {
    labelStart,
    labelEnd,
    openParen,
    closeParen,
    end: closeParen + 1,
    href,
    title,
    hasTitle,
    hrefStart,
    hrefEnd,
    destAngle,
    titleStart,
    titleEnd,
    titleQuote,
  };
}
