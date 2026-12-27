import { scanCloseTagAt, scanOpenTagAt } from "./html-tag.ts";

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);

export const EMBED_HTML_TAGS = new Set([
  "video", "audio", "iframe", "object", "embed", "picture", "canvas", "map",
]);

export const INLINE_HTML_TAGS = new Set([
  "em", "strong", "small", "big", "s", "strike", "cite", "q", "dfn",
  "abbr", "data", "time", "code", "var", "samp", "kbd", "sub", "sup",
  "i", "b", "mark", "ruby", "span", "ins", "del", "button", "font",
  "acronym", "tt", "progress", "meter", "svg", "a", "u",
]);

export interface InlineHtmlMatch {
  end: number;
  raw: string;
  tagName?: string;
  kind?: "paired" | "embed" | "tag" | "void" | "comment";
  paired?: boolean;
  openEnd?: number;
  closeStart?: number;
}

function rawMatch(
  source: string,
  start: number,
  end: number,
  kind: InlineHtmlMatch["kind"],
  tagName?: string,
): InlineHtmlMatch {
  return {
    end,
    raw: source.slice(start, end),
    kind,
    ...(tagName ? { tagName } : {}),
  };
}

function scanPairedEnd(
  source: string,
  start: number,
  tagEnd: number,
  tagName: string,
  limit: number,
): { end: number; closeStart: number } | null {
  let depth = 1;
  let cursor = tagEnd;
  const tokenPattern = /<(\/?)([A-Za-z][A-Za-z0-9-]*)/g;
  while (cursor < limit) {
    tokenPattern.lastIndex = cursor;
    const match = tokenPattern.exec(source);
    if (!match || match.index >= limit) break;
    const scan = match[1] === "/"
      ? scanCloseTagAt(source, match.index, limit)
      : scanOpenTagAt(source, match.index, limit);
    if (!scan) {
      cursor = match.index + 1;
      continue;
    }
    if (scan.tagName === tagName) {
      if (match[1] === "/") depth -= 1;
      else if (!scan.selfClosing) depth += 1;
      if (depth === 0) return { end: scan.end, closeStart: match.index };
    }
    cursor = scan.end;
  }
  void start;
  return null;
}

export function scanInlineHtml(
  source: string,
  start: number,
  limit: number,
): InlineHtmlMatch | null {
  if (source[start] !== "<") return null;
  if (source.startsWith("<!--", start)) {
    const close = source.indexOf("-->", start + 4);
    if (close < 0 || close + 3 > limit) return null;
    return rawMatch(source, start, close + 3, "comment");
  }
  if (source.startsWith("<![CDATA[", start)) {
    const close = source.indexOf("]]>", start + 9);
    if (close < 0 || close + 3 > limit) return null;
    return rawMatch(source, start, close + 3, "tag");
  }
  if (source.startsWith("<?", start)) {
    const close = source.indexOf("?>", start + 2);
    if (close < 0 || close + 2 > limit) return null;
    return rawMatch(source, start, close + 2, "tag");
  }
  if (/^<![A-Za-z]/.test(source.slice(start, limit))) {
    const close = source.indexOf(">", start + 2);
    if (close < 0 || close + 1 > limit) return null;
    return rawMatch(source, start, close + 1, "tag");
  }
  const closing = scanCloseTagAt(source, start, limit);
  if (closing) {
    return rawMatch(source, start, closing.end, "tag", closing.tagName);
  }
  const open = scanOpenTagAt(source, start, limit);
  if (!open) return null;
  const tagEnd = open.end;
  const tagName = open.tagName;
  if (open.selfClosing) {
    return rawMatch(
      source, start, tagEnd,
      VOID_TAGS.has(tagName) ? "void" : "tag",
      tagName,
    );
  }
  if (VOID_TAGS.has(tagName)) {
    return rawMatch(source, start, tagEnd, "void", tagName);
  }
  if (!INLINE_HTML_TAGS.has(tagName)) {
    if (!EMBED_HTML_TAGS.has(tagName)) {
      return rawMatch(source, start, tagEnd, "tag", tagName);
    }
    const embedEnd = scanPairedEnd(source, start, tagEnd, tagName, limit);
    if (embedEnd === null) return rawMatch(source, start, tagEnd, "tag", tagName);
    return {
      end: embedEnd.end,
      raw: source.slice(start, embedEnd.end),
      tagName,
      kind: "embed",
      paired: true,
      openEnd: tagEnd,
      closeStart: embedEnd.closeStart,
    };
  }
  const found = scanPairedEnd(source, start, tagEnd, tagName, limit);
  if (found) {
    return {
      end: found.end,
      raw: source.slice(start, found.end),
      tagName,
      kind: "paired",
      paired: true,
      openEnd: tagEnd,
      closeStart: found.closeStart,
    };
  }
  return rawMatch(source, start, tagEnd, "tag", tagName);
}
