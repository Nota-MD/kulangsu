import { makeBlock } from "../model/document.ts";
import {
  fenceStart,
  headingMarker,
  isHorizontalRule,
  listAttrsFromLine,
  listMarkerInfo,
  mathFenceLine,
  quoteMarker,
} from "../model/markers.ts";
import type { BlockNode } from "../model/types.ts";
import { footnotePrefix } from "./reference.ts";
import { leadingIndentColumns } from "./commonmark.ts";
import { htmlBlockStartType } from "./html-block.ts";
import { parseTableBlock } from "./table.ts";

export function isHtmlLine(line: string): boolean {
  return htmlBlockStartType(line) !== null;
}

export function rawLineAt(lines: string[], index: number): string {
  return lines[index] ?? "";
}

export function footnoteLabel(line: string): string | null {
  if (!footnotePrefix(line)) return null;
  const match = /^ {0,3}\[\^([^\]\s]+)\]/.exec(line);
  return match ? match[1]! : null;
}

export function startsBlock(
  line: string,
  interruptingParagraph = false,
): boolean {
  if (line.trim() === "") return true;
  if (leadingIndentColumns(line) >= 4) return false;
  if (fenceStart(line)) return true;
  if (mathFenceLine(line)) return true;
  if (headingMarker(line)) return true;
  if (isHorizontalRule(line)) return true;
  if (quoteMarker(line)) return true;
  if (listMarkerInfo(line)) {
    if (interruptingParagraph) {
      if (/^ {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]*$/.test(line)) return false;
      const info = listMarkerInfo(line)!;
      return !info.ordered || info.number === 1;
    }
    return true;
  }
  const html = htmlBlockStartType(line);
  if (html && html.type !== 7) return true;
  return false;
}

export function tableEnd(lines: string[], index: number): number | null {
  if (index + 1 >= lines.length) return null;
  let end = index + 2;
  while (
    end < lines.length &&
    lines[end]!.trim() !== "" &&
    !startsBlock(lines[end]!)
  ) {
    end += 1;
  }
  const source = lines.slice(index, end).join("\n");
  return parseTableBlock(source) ? end : null;
}

export function isSetextUnderline(line: string): number {
  if (/^ {0,3}=+[ \t]*$/.test(line)) return 1;
  if (/^ {0,3}-+[ \t]*$/.test(line)) return 2;
  return 0;
}

export function lineBlock(line: string): BlockNode | null {
  if (line.trim() === "") return makeBlock("blank", line);
  if (headingMarker(line)) {
    const marker = headingMarker(line)!;
    return makeBlock("heading", line, { level: marker.level });
  }
  if (isHorizontalRule(line)) return makeBlock("hr", line);
  if (quoteMarker(line)) {
    const quote = quoteMarker(line)!;
    const rest = line.slice(quote.length);
    if (leadingIndentColumns(rest) >= 4) {
      return makeBlock("code", line, {
        lang: "",
        info: "",
        quoteDepth: quote.depth,
      });
    }
    const list = listAttrsFromLine(rest);
    if (list) {
      return makeBlock("listItem", line, {
        ...list,
        quoteDepth: quote.depth,
      });
    }
    return makeBlock("quote", line, { depth: quote.depth });
  }
  const list = listAttrsFromLine(line);
  if (list) return makeBlock("listItem", line, list);
  if (isHtmlLine(line)) return makeBlock("html", line);
  return null;
}
