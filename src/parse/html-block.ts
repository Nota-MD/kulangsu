import { leadingIndentColumns } from "./commonmark.ts";
import { scanCloseTagAt, scanOpenTagAt } from "./html-tag.ts";

const BLOCK_TAGS = new Set([
  "address", "article", "aside", "base", "basefont", "blockquote", "body",
  "caption", "center", "col", "colgroup", "dd", "details", "dialog", "dir",
  "div", "dl", "dt", "fieldset", "figcaption", "figure", "footer", "form",
  "frame", "frameset", "h1", "h2", "h3", "h4", "h5", "h6", "head", "header",
  "hr", "html", "iframe", "legend", "li", "link", "main", "menu", "menuitem",
  "nav", "noframes", "ol", "optgroup", "option", "p", "param", "search",
  "section", "summary", "table", "tbody", "td", "tfoot", "th", "thead",
  "title", "tr", "track", "ul",
]);
const BLOCK_TAG_PATTERN =
  /^<\/?([A-Za-z][A-Za-z0-9-]*)(?:[ \t>]|\/>|$)/;

export interface HtmlBlockStart {
  type: number;
  tagName?: string;
}

function trimmedLine(line: string): string | null {
  if (/^ {0,3}\t|^ {4}/.test(line)) return null;
  if (leadingIndentColumns(line) > 3) return null;
  return line.trimStart();
}

export function htmlBlockStartType(line: string): HtmlBlockStart | null {
  const trimmed = trimmedLine(line);
  if (!trimmed || !trimmed.startsWith("<")) return null;
  if (trimmed.startsWith("<!--")) return { type: 2 };
  if (trimmed.startsWith("<?")) return { type: 3 };
  if (trimmed.startsWith("<![CDATA[")) return { type: 5 };
  if (/^<![A-Za-z]/.test(trimmed)) return { type: 4 };
  const type1 = /^<(script|pre|style|textarea)(?=[ \t>]|$)/i.exec(trimmed);
  if (type1) return { type: 1, tagName: type1[1]!.toLowerCase() };
  const blockMatch = BLOCK_TAG_PATTERN.exec(trimmed);
  if (blockMatch) {
    const tag = blockMatch[1]!.toLowerCase();
    if (BLOCK_TAGS.has(tag)) return { type: 6, tagName: tag };
  }
  const open = scanOpenTagAt(trimmed, 0, trimmed.length);
  if (open && /^[ \t]*$/.test(trimmed.slice(open.end))) {
    return { type: 7, tagName: open.tagName };
  }
  const close = scanCloseTagAt(trimmed, 0, trimmed.length);
  if (close && /^[ \t]*$/.test(trimmed.slice(close.end))) {
    return { type: 7, tagName: close.tagName };
  }
  return null;
}

function endMarkerFor(start: HtmlBlockStart): string | null {
  switch (start.type) {
    case 1:
      return start.tagName ? `</${start.tagName}>` : null;
    case 2:
      return "-->";
    case 3:
      return "?>";
    case 4:
      return ">";
    case 5:
      return "]]>";
    default:
      return null;
  }
}

export function htmlBlockEndLine(
  line: string,
  start: HtmlBlockStart,
): boolean {
  const marker = endMarkerFor(start);
  if (!marker) return false;
  if (start.type === 1) return line.toLowerCase().includes(marker);
  return line.includes(marker);
}

export function htmlBlockEnd(lines: string[], index: number): number {
  const start = htmlBlockStartType(lines[index]!);
  if (!start) return index + 1;
  let end = index + 1;
  if (start.type >= 6) {
    while (end < lines.length && lines[end]!.trim() !== "") end += 1;
    return end;
  }
  if (htmlBlockEndLine(lines[index]!, start)) return end;
  while (end < lines.length) {
    if (htmlBlockEndLine(lines[end]!, start)) return end + 1;
    end += 1;
  }
  return end;
}
