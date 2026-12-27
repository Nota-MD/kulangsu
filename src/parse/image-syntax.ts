import { decodeHTML } from "entities";
import { scanBracket, scanReference } from "./reference-links.ts";
import type { InlineToken } from "./inline-lexer.ts";
import type { LinkDefinitions } from "./reference.ts";

export interface ImageScanDeps {
  parseRange(
    source: string,
    from: number,
    to: number,
    allowAutolink: boolean,
    definitions?: LinkDefinitions,
  ): InlineToken[];
  plainText(tokens: InlineToken[], source: string): string;
}

export interface ScannedImageToken {
  token: InlineToken;
  end: number;
}

function scanSuffix(
  source: string,
  start: number,
  limit: number,
): { suffixStart: number; suffixEnd: number } | null {
  let cursor = start;
  while (cursor < limit && (source[cursor] === " " || source[cursor] === "\t")) {
    cursor += 1;
  }
  if (source[cursor] !== "{") return null;
  let close = cursor + 1;
  while (close < limit) {
    const char = source[close]!;
    if (char === "}") {
      return { suffixStart: start, suffixEnd: close + 1 };
    }
    if (char === "{" || char === "(" || char === ")" || char === "\n") {
      return null;
    }
    close += 1;
  }
  return null;
}

export function scanImageToken(
  source: string,
  index: number,
  limit: number,
  definitions: LinkDefinitions | undefined,
  deps: ImageScanDeps,
): ScannedImageToken | null {
  const direct = scanBracket(source, index, limit, true);
  if (direct) {
    const suffix = scanSuffix(source, direct.closeParen + 1, limit);
    const end = suffix ? suffix.suffixEnd : direct.end;
    const altSource = source.slice(direct.labelStart, direct.labelEnd);
    const altTokens = deps.parseRange(
      source, direct.labelStart, direct.labelEnd, true, definitions,
    );
    const token: InlineToken = {
      type: "image",
      start: index,
      end,
      raw: source.slice(index, end),
      attrs: {
        imageSyntax: "markdown",
        href: direct.href,
        src: direct.href,
        title: direct.title,
        titlePresent: direct.hasTitle,
        alt: altSource,
        altText: deps.plainText(altTokens, source),
        labelStart: direct.labelStart,
        labelEnd: direct.labelEnd,
        destStart: direct.openParen + 1,
        destEnd: direct.closeParen,
        openParen: direct.openParen,
        closeParen: direct.closeParen,
        hrefStart: direct.hrefStart,
        hrefEnd: direct.hrefEnd,
        destAngle: direct.destAngle,
        titleStart: direct.titleStart,
        titleEnd: direct.titleEnd,
        titleQuote: direct.titleQuote,
        ...(suffix ? {
          suffixStart: suffix.suffixStart,
          suffixEnd: suffix.suffixEnd,
        } : {}),
      },
    };
    return { token, end };
  }
  const reference = scanReference(
    source, index, limit, true, definitions, true,
  );
  if (!reference) return null;
  if (
    reference.missing && reference.referenceForm === "shortcut" &&
    source[reference.end] === "("
  ) return null;
  const altSource = source.slice(reference.labelStart, reference.labelEnd);
  const altTokens = deps.parseRange(
    source, reference.labelStart, reference.labelEnd, true, definitions,
  );
  const token: InlineToken = {
    type: "image",
    start: index,
    end: reference.end,
    raw: source.slice(index, reference.end),
    attrs: {
      imageSyntax: "reference",
      href: reference.href,
      src: reference.href,
      title: reference.title,
      titlePresent: reference.hasTitle,
      alt: altSource,
      altText: deps.plainText(altTokens, source),
      labelStart: reference.labelStart,
      labelEnd: reference.labelEnd,
      ref: reference.referenceLabel,
      refForm: reference.referenceForm,
      refLabelStart: reference.refLabelStart,
      refLabelEnd: reference.refLabelEnd,
      missingRef: reference.missing,
    },
  };
  return { token, end: reference.end };
}

export interface HtmlImageAttr {
  name: string;
  rawName: string;
  value: string;
  quote: string;
  start: number;
  end: number;
  valueStart: number;
  valueEnd: number;
}

function isAttrSpace(char: string | undefined): boolean {
  return char === " " || char === "\t" || char === "\n" || char === "\r";
}

function isAttrNameChar(char: string | undefined): boolean {
  return Boolean(char && /[A-Za-z0-9_:.-]/.test(char));
}

export function parseHtmlImgAttributes(
  source: string,
  start: number,
  end: number,
): HtmlImageAttr[] {
  const raw = source.slice(start, end);
  const open = /^<img\b/i.exec(raw);
  if (!open) return [];
  const attrs: HtmlImageAttr[] = [];
  let cursor = open[0].length;
  while (cursor < raw.length) {
    while (cursor < raw.length && (isAttrSpace(raw[cursor]) || raw[cursor] === "/")) {
      cursor += 1;
    }
    if (cursor >= raw.length || raw[cursor] === ">") break;
    const nameStart = cursor;
    while (cursor < raw.length && isAttrNameChar(raw[cursor])) cursor += 1;
    if (cursor === nameStart) {
      cursor += 1;
      continue;
    }
    const rawName = raw.slice(nameStart, cursor);
    const endName = cursor;
    while (cursor < raw.length && isAttrSpace(raw[cursor])) cursor += 1;
    let quote = "";
    let valueStart = endName;
    let valueEnd = endName;
    if (raw[cursor] === "=") {
      cursor += 1;
      while (cursor < raw.length && isAttrSpace(raw[cursor])) cursor += 1;
      const first = raw[cursor];
      if (first === '"' || first === "'") {
        quote = first;
        cursor += 1;
        valueStart = cursor;
        const close = raw.indexOf(first, cursor);
        valueEnd = close < 0 ? raw.length : close;
        cursor = close < 0 ? raw.length : close + 1;
      } else {
        valueStart = cursor;
        while (
          cursor < raw.length && !isAttrSpace(raw[cursor]) &&
          raw[cursor] !== ">"
        ) cursor += 1;
        valueEnd = cursor;
      }
    }
    const value = decodeHTML(raw.slice(valueStart, valueEnd));
    attrs.push({
      name: rawName.toLowerCase(),
      rawName,
      value,
      quote,
      start: start + nameStart,
      end: start + cursor,
      valueStart: start + valueStart,
      valueEnd: start + valueEnd,
    });
  }
  return attrs;
}

export function htmlImageAttr(
  attrs: HtmlImageAttr[],
  name: string,
): HtmlImageAttr | undefined {
  return attrs.find((attr) => attr.name === name);
}

export interface HtmlImageInfo {
  attrs: HtmlImageAttr[];
  src: string;
  alt: string;
  title: string;
  width: string;
  height: string;
  zoom: number;
  align: string;
  style: string;
}

function styleValue(style: string, name: string): string {
  const match = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i").exec(style);
  return match ? match[1]!.trim() : "";
}

function percentValue(value: string): number {
  const match = /^([\d.]+)\s*%?$/.exec(value.trim());
  if (!match) return 100;
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : 100;
}

export function parseHtmlImageInfo(
  source: string,
  start: number,
  end: number,
): HtmlImageInfo {
  const attrs = parseHtmlImgAttributes(source, start, end);
  const style = htmlImageAttr(attrs, "style")?.value ?? "";
  const width = htmlImageAttr(attrs, "width")?.value ?? styleValue(style, "width");
  const height = htmlImageAttr(attrs, "height")?.value ?? styleValue(style, "height");
  const zoomValue = styleValue(style, "zoom");
  return {
    attrs,
    src: htmlImageAttr(attrs, "src")?.value ?? "",
    alt: htmlImageAttr(attrs, "alt")?.value ?? "",
    title: htmlImageAttr(attrs, "title")?.value ?? "",
    width,
    height,
    zoom: zoomValue ? percentValue(zoomValue) : 100,
    align: htmlImageAttr(attrs, "align")?.value ?? styleValue(style, "text-align"),
    style,
  };
}
