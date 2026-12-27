import { autolinkAt } from "./autolink.ts";
import { EMOJI } from "./emoji.ts";
import { scanInlineHtml } from "./html.ts";
import { scanBracket, scanReference } from "./reference-links.ts";
import { scanImageToken } from "./image-syntax.ts";
import { scanEntity } from "./entity.ts";
import { markdownFeatures } from "./features.ts";
import { scanAngleAutolink } from "./inline-autolink.ts";
import { findBacktickRun, findDelimiter, mathAt } from "./inline-scan.ts";
import { containsLink, plainText } from "./inline-text.ts";
import { resolveEmphasis, type EmphasisDelimiter } from "./inline-emphasis.ts";
import { isAsciiPunctuation } from "./commonmark.ts";
import type { LinkDefinitions } from "./reference.ts";
export type InlineTokenType =
  | "text"
  | "escape"
  | "code"
  | "strong"
  | "em"
  | "strike"
  | "subscript"
  | "superscript"
  | "highlight"
  | "link"
  | "image"
  | "inlineMath"
  | "autolink"
  | "hardBreak"
  | "softBreak"
  | "emoji"
  | "entity"
  | "footnoteRef" | "html";

export interface InlineTokenAttrs {
  marker?: string;
  fence?: string;
  contentStart?: number;
  contentEnd?: number;
  labelStart?: number;
  labelEnd?: number;
  destStart?: number;
  destEnd?: number;
  href?: string;
  src?: string;
  title?: string;
  alt?: string;
  label?: string;
  name?: string;
  emoji?: string;
  entity?: string;
  htmlKind?: string;
  tagName?: string;
  openEnd?: number;
  closeStart?: number;
  titlePresent?: boolean;
  angle?: boolean;
  altText?: string;
  delimiter?: boolean;
  imageSyntax?: string;
  openParen?: number;
  closeParen?: number;
  hrefStart?: number;
  hrefEnd?: number;
  destAngle?: boolean;
  titleStart?: number;
  titleEnd?: number;
  titleQuote?: string;
  suffixStart?: number;
  suffixEnd?: number;
  ref?: string;
  refForm?: string;
  refLabelStart?: number;
  refLabelEnd?: number;
  missingRef?: boolean;
}

export interface InlineToken {
  type: InlineTokenType;
  start: number;
  end: number;
  raw: string;
  attrs: InlineTokenAttrs;
  children?: InlineToken[];
}

function pushText(tokens: InlineToken[], start: number, end: number, source: string): void {
  if (end <= start) return;
  const last = tokens[tokens.length - 1];
  if (
    last && last.type === "text" && last.end === start &&
    !last.attrs.delimiter
  ) {
    last.end = end;
    last.raw = source.slice(last.start, end);
    return;
  }
  tokens.push({
    type: "text",
    start,
    end,
    raw: source.slice(start, end),
    attrs: {},
  });
}

function parseRange(
  source: string,
  from: number,
  to: number,
  allowAutolink = true,
  definitions?: LinkDefinitions,
): InlineToken[] {
  const tokens: InlineToken[] = [];
  const delimiters: EmphasisDelimiter[] = [];
  let index = from;
  while (index < to) {
    const char = source[index]!;
    if (char === "\n") {
      tokens.push({
        type: "softBreak",
        start: index,
        end: index + 1,
        raw: "\n",
        attrs: {},
      });
      index += 1;
      continue;
    }
    if (char === "\\" && source[index + 1] === "\n" && index + 2 <= to) {
      tokens.push({
        type: "hardBreak",
        start: index,
        end: index + 2,
        raw: "\\\n",
        attrs: {},
      });
      index += 2;
      continue;
    }
    if (char === " ") {
      let run = 0;
      while (index + run < to && source[index + run] === " ") run += 1;
      if (run >= 2 && index + run < to && source[index + run] === "\n") {
        tokens.push({
          type: "hardBreak",
          start: index,
          end: index + run + 1,
          raw: `${" ".repeat(run)}\n`,
          attrs: {},
        });
        index += run + 1;
        continue;
      }
    }
    if (
      char === "\\" && source[index + 1] === "(" &&
      markdownFeatures().latexDelimiters && markdownFeatures().inlineMath
    ) {
      let close = index + 2;
      while (close + 1 < to && !(source[close] === "\\" && source[close + 1] === ")")) {
        close += 1;
      }
      if (close + 1 < to) {
        tokens.push({
          type: "inlineMath",
          start: index,
          end: close + 2,
          raw: source.slice(index, close + 2),
          attrs: {
            marker: "\\(",
            contentStart: index + 2,
            contentEnd: close,
          },
        });
        index = close + 2;
        continue;
      }
    }
    if (char === "\\" && index + 1 < to && isAsciiPunctuation(source[index + 1])) {
      tokens.push({
        type: "escape",
        start: index,
        end: index + 2,
        raw: source.slice(index, index + 2),
        attrs: { contentStart: index + 1, contentEnd: index + 2 },
      });
      index += 2;
      continue;
    }
    if (char === "`") {
      let run = 0;
      while (index + run < to && source[index + run] === "`") run += 1;
      const close = findBacktickRun(source, run, index + run, to);
      if (close >= 0) {
        tokens.push({
          type: "code",
          start: index,
          end: close + run,
          raw: source.slice(index, close + run),
          attrs: {
            fence: "`".repeat(run),
            contentStart: index + run,
            contentEnd: close,
          },
        });
        index = close + run;
        continue;
      }
      pushText(tokens, index, index + run, source);
      index += run;
      continue;
    }
    if (char === "!" && source[index + 1] === "[") {
      const image = scanImageToken(source, index, to, definitions, {
        parseRange,
        plainText,
      });
      if (image) {
        tokens.push(image.token);
        index = image.end;
        continue;
      }
    }
    if (char === "[") {
      if (source[index + 1] === "^") {
        const close = source.indexOf("]", index + 2);
        if (close > index + 2 && close < to) {
          const label = source.slice(index + 2, close);
          if (!/\s/.test(label)) {
            tokens.push({
              type: "footnoteRef",
              start: index,
              end: close + 1,
              raw: source.slice(index, close + 1),
              attrs: { label },
            });
            index = close + 1;
            continue;
          }
        }
      }
      const scan = scanBracket(source, index, to, false);
      if (scan) {
        const children = parseRange(
          source,
          scan.labelStart,
          scan.labelEnd,
          false,
          definitions,
        );
        if (!containsLink(children)) {
          tokens.push({
            type: "link",
            start: index,
            end: scan.end,
            raw: source.slice(index, scan.end),
            attrs: {
              href: scan.href,
              title: scan.title,
              titlePresent: scan.hasTitle,
              labelStart: scan.labelStart,
              labelEnd: scan.labelEnd,
              destStart: scan.openParen + 1,
              destEnd: scan.closeParen,
            },
            children,
          });
          index = scan.end;
          continue;
        }
      }
      const reference = scanReference(source, index, to, false, definitions);
      if (reference) {
        const children = parseRange(
          source,
          reference.labelStart,
          reference.labelEnd,
          false,
          definitions,
        );
        if (!containsLink(children)) {
          tokens.push({
            type: "link",
            start: index,
            end: reference.end,
            raw: source.slice(index, reference.end),
            attrs: {
              href: reference.href,
              title: reference.title,
              titlePresent: reference.hasTitle,
              labelStart: reference.labelStart,
              labelEnd: reference.labelEnd,
            },
            children,
          });
          index = reference.end;
          continue;
        }
      }
    }
    if (char === "*" || char === "_") {
      let run = 0;
      while (index + run < to && source[index + run] === char) run += 1;
      const before = index > from ? source[index - 1] : undefined;
      const after = index + run < to ? source[index + run] : undefined;
      const beforeWhitespace = !before || /\s/u.test(before);
      const afterWhitespace = !after || /\s/u.test(after);
      const punctuation = /[\p{P}\p{S}]/u;
      const beforePunctuation = Boolean(before && punctuation.test(before));
      const afterPunctuation = Boolean(after && punctuation.test(after));
      const leftFlanking = !afterWhitespace &&
        (!afterPunctuation || beforeWhitespace || beforePunctuation);
      const rightFlanking = !beforeWhitespace &&
        (!beforePunctuation || afterWhitespace || afterPunctuation);
      const canOpen = char === "_"
        ? leftFlanking && (!rightFlanking || beforePunctuation)
        : leftFlanking;
      const canClose = char === "_"
        ? rightFlanking && (!leftFlanking || afterPunctuation)
        : rightFlanking;
      const delimiterToken: InlineToken = {
        type: "text",
        start: index,
        end: index + run,
        raw: source.slice(index, index + run),
        attrs: { delimiter: true },
      };
      tokens.push(delimiterToken);
      if (canOpen || canClose) {
        delimiters.push({
          token: delimiterToken,
          char,
          canOpen,
          canClose,
          originalLength: run,
          active: true,
        });
      }
      index += run;
      continue;
    }
    const nextChar = source[index + 1];
    let tildeRun = 0;
    if (char === "~") {
      let run = 0;
      while (index + run < to && source[index + run] === "~") run += 1;
      if (run === 1 || run === 2) tildeRun = run;
    }
    const tildeAfter = source[index + tildeRun];
    const features = markdownFeatures();
    const tildeOpen =
      tildeRun > 0 &&
      tildeAfter !== undefined &&
      !/\s/.test(tildeAfter) &&
      (tildeRun !== 1 || features.subscript);
    const caretOpen =
      char === "^" &&
      nextChar !== undefined &&
      nextChar !== "^" &&
      !/\s/.test(nextChar) &&
      features.superscript;
    const delimiterMatch =
      tildeOpen
        ? tildeRun === 2
          ? { type: "strike" as const, delimiter: "~~", single: false }
          : { type: "subscript" as const, delimiter: "~", single: true }
        : source.startsWith("==", index) && features.highlight
          ? { type: "highlight" as const, delimiter: "==", single: false }
          : caretOpen
            ? { type: "superscript" as const, delimiter: "^", single: true }
            : null;
    if (delimiterMatch) {
      const openEnd = index + delimiterMatch.delimiter.length;
      const close = findDelimiter(
        source,
        delimiterMatch.delimiter,
        openEnd,
        to,
        delimiterMatch.single,
      );
      if (close > openEnd) {
        const children = parseRange(
          source,
          openEnd,
          close,
          allowAutolink,
          definitions,
        );
        tokens.push({
          type: delimiterMatch.type,
          start: index,
          end: close + delimiterMatch.delimiter.length,
          raw: source.slice(index, close + delimiterMatch.delimiter.length),
          attrs: {
            marker: delimiterMatch.delimiter,
            contentStart: openEnd,
            contentEnd: close,
          },
          children,
        });
        index = close + delimiterMatch.delimiter.length;
        continue;
      }
    }
    if (char === "$" && source[index + 1] === "$") {
      pushText(tokens, index, index + 2, source);
      index += 2;
      continue;
    }
    if (char === "$" && markdownFeatures().inlineMath) {
      const math = mathAt(source, index, to);
      if (math) {
        tokens.push({
          type: "inlineMath",
          start: index,
          end: math.end,
          raw: source.slice(index, math.end),
          attrs: {
            marker: "$",
            contentStart: math.contentStart,
            contentEnd: math.contentEnd,
          },
        });
        index = math.end;
        continue;
      }
    }
    if (char === "<") {
      if (allowAutolink) {
        const angle = scanAngleAutolink(source, index, to);
        if (angle) {
          tokens.push({
            type: "autolink",
            start: index,
            end: angle.end,
            raw: source.slice(index, angle.end),
            attrs: {
              href: angle.href,
              label: angle.label,
              angle: true,
              labelStart: index + 1,
              labelEnd: angle.end - 1,
            },
          });
          index = angle.end;
          continue;
        }
      }
      const html = scanInlineHtml(source, index, to);
      if (html) {
        const attrs: InlineTokenAttrs = {
          marker: html.kind ?? "tag",
          htmlKind: html.kind ?? "tag",
        };
        if (html.tagName) attrs.tagName = html.tagName;
        if (html.tagName === "img" && html.kind === "void") {
          attrs.imageSyntax = "html";
        }
        let children: InlineToken[] | undefined;
        if (html.paired && html.openEnd !== undefined && html.closeStart !== undefined) {
          attrs.openEnd = html.openEnd;
          attrs.closeStart = html.closeStart;
          attrs.contentStart = html.openEnd;
          attrs.contentEnd = html.closeStart;
          children = parseRange(source, html.openEnd, html.closeStart, true, definitions);
        }
        const token: InlineToken = {
          type: "html",
          start: index,
          end: html.end,
          raw: html.raw,
          attrs,
        };
        if (children) token.children = children;
        tokens.push(token);
        index = html.end;
        continue;
      }
    }
    if (char === "&") {
      const entity = scanEntity(source, index, to);
      if (entity) {
        tokens.push({
          type: "entity",
          start: index,
          end: entity.end,
          raw: source.slice(index, entity.end),
          attrs: {
            contentStart: index,
            contentEnd: index + 1,
            entity: entity.decoded,
          },
        });
        index = entity.end;
        continue;
      }
    }
    if (char === ":") {
      const emojiMatch = /^:([A-Za-z0-9_+-]+):/.exec(source.slice(index, to));
      if (emojiMatch) {
        const value = EMOJI[emojiMatch[1]!];
        if (value !== undefined) {
          tokens.push({
            type: "emoji",
            start: index,
            end: index + emojiMatch[0].length,
            raw: emojiMatch[0],
            attrs: { name: emojiMatch[1]!, emoji: value },
          });
          index += emojiMatch[0].length;
          continue;
        }
      }
    }
    if (allowAutolink && markdownFeatures().autolink) {
      const auto = autolinkAt(source, index, from, to);
      if (auto) {
        tokens.push({
          type: "autolink",
          start: index,
          end: auto.end,
          raw: source.slice(index, auto.end),
          attrs: {
            href: auto.href,
            labelStart: index,
            labelEnd: auto.end,
          },
        });
        index = auto.end;
        continue;
      }
    }
    pushText(tokens, index, index + 1, source);
    index += 1;
  }
  return resolveEmphasis(source, tokens, delimiters);
}

export function lexInline(
  source: string,
  from = 0,
  to = source.length,
  definitions?: LinkDefinitions,
): InlineToken[] {
  return parseRange(source, from, to, true, definitions);
}

export function isExpandableToken(token: InlineToken): boolean {
  return token.type !== "text";
}
