import type { InlineToken } from "./inline-lexer.ts";
import { normalizeCodeSpan } from "./commonmark.ts";

function tokenPlainText(
  token: InlineToken,
  source: string,
): string {
  switch (token.type) {
    case "text":
      return token.raw;
    case "escape":
      return token.raw.slice(1);
    case "entity":
      return token.attrs.entity ?? "";
    case "code": {
      const start = token.attrs.contentStart ?? token.start;
      const end = token.attrs.contentEnd ?? token.end;
      return normalizeCodeSpan(source.slice(start, end));
    }
    case "softBreak":
    case "hardBreak":
      return " ";
    case "image":
      return token.attrs.altText ?? token.attrs.alt ?? "";
    case "autolink":
      return token.attrs.label ?? token.raw;
    case "inlineMath":
      return token.raw;
    case "emoji":
      return token.attrs.emoji ?? token.raw;
    case "footnoteRef":
      return token.raw;
    case "html":
      if (token.attrs.htmlKind === "comment") return "";
      if (token.attrs.htmlKind === "paired" && token.children) {
        return plainText(token.children, source);
      }
      return "";
    default:
      if (token.children) return plainText(token.children, source);
      return token.raw;
  }
}

export function plainText(tokens: InlineToken[], source: string): string {
  let output = "";
  for (const token of tokens) {
    output += tokenPlainText(token, source);
  }
  return output;
}

function tokenContainsLink(token: InlineToken): boolean {
  if (token.type === "link") return true;
  if (!token.children) return false;
  return token.children.some(tokenContainsLink);
}

export function containsLink(tokens: InlineToken[]): boolean {
  return tokens.some(tokenContainsLink);
}
