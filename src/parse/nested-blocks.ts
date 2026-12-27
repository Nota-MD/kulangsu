import { makeBlock } from "../model/document.ts";
import {
  fenceEnd,
  fenceStart,
  headingMarker,
  listFirstLineContent,
  mathFenceLine,
  quoteMarker,
} from "../model/markers.ts";
import { stripQuoteMarkers } from "../model/prefix.ts";
import { consumeIndentColumns } from "./commonmark.ts";
import { htmlBlockEndLine, htmlBlockStartType } from "./html-block.ts";
import type { BlockNode, BlockType } from "../model/types.ts";
import { parseTableBlock } from "./table.ts";

export function fenceKind(_info: string): BlockType {
  return "code";
}

interface QuotedFenceResult {
  block: BlockNode;
  end: number;
}

export function quotedFenceAt(lines: string[], index: number): QuotedFenceResult | null {
  const first = lines[index]!;
  const quote = quoteMarker(first);
  if (!quote) return null;
  const rest = stripQuoteMarkers(first, quote.depth).content;
  if (rest.includes("|")) {
    const candidate = [rest];
    let end = index;
    let cursor = index + 1;
    while (cursor < lines.length) {
      const stripped = stripQuoteMarkers(lines[cursor]!, quote.depth);
      if (!stripped.prefix) break;
      const logical = stripped.content;
      if (logical.trim() === "" || !logical.includes("|")) break;
      candidate.push(logical);
      end = cursor;
      cursor += 1;
    }
    if (end > index && parseTableBlock(candidate.join("\n"))) {
      return {
        block: makeBlock("table", lines.slice(index, end + 1).join("\n"), {
          quoteDepth: quote.depth,
        }),
        end: end + 1,
      };
    }
  }
  const heading = headingMarker(rest);
  if (heading) {
    return {
      block: makeBlock("heading", first, {
        level: heading.level,
        quoteDepth: quote.depth,
      }),
      end: index + 1,
    };
  }
  const fence = fenceStart(rest);
  if (fence) {
    let end = index + 1;
    while (end < lines.length) {
      const stripped = stripQuoteMarkers(lines[end]!, quote.depth);
      if (!stripped.prefix) break;
      end += 1;
      if (fenceEnd(stripped.content, fence)) break;
    }
    return {
      block: makeBlock(fenceKind(fence.info), lines.slice(index, end).join("\n"), {
        lang: fence.info.split(/\s+/, 1)[0] ?? "",
        info: fence.info,
        quoteDepth: quote.depth,
      }),
      end,
    };
  }
  if (mathFenceLine(rest)) {
    let end = index + 1;
    while (end < lines.length) {
      const stripped = stripQuoteMarkers(lines[end]!, quote.depth);
      if (!stripped.prefix) break;
      const closes = mathFenceLine(stripped.content);
      end += 1;
      if (closes) {
        return {
          block: makeBlock("math", lines.slice(index, end).join("\n"), {
            quoteDepth: quote.depth,
          }),
          end,
        };
      }
    }
  }
  return null;
}

export function listFenceSource(
  lines: string[],
  start: number,
  contentStart: number,
  fence: ReturnType<typeof fenceStart>,
): { source: string; end: number } | null {
  if (!fence) return null;
  let end = start + 1;
  let closed = false;
  while (end < lines.length) {
    const raw = lines[end]!;
    if (raw.trim() === "") {
      let probe = end + 1;
      while (probe < lines.length && lines[probe]!.trim() === "") probe += 1;
      if (probe < lines.length) {
        const nextParts = consumeIndentColumns(lines[probe]!, contentStart);
        if (nextParts.consumed >= contentStart) {
          end = probe;
          continue;
        }
      }
      break;
    }
    const parts = consumeIndentColumns(raw, contentStart);
    if (parts.consumed < contentStart) break;
    if (fenceEnd(parts.content, fence)) {
      end += 1;
      closed = true;
      break;
    }
    end += 1;
  }
  if (end <= start + 1 && !closed) return null;
  return { source: lines.slice(start, end).join("\n"), end };
}

export interface QuotedHtmlResult {
  block: BlockNode;
  end: number;
}

export function quotedHtmlAt(lines: string[], index: number): QuotedHtmlResult | null {
  const first = lines[index]!;
  const quote = quoteMarker(first);
  if (!quote) return null;
  const content = stripQuoteMarkers(first, quote.depth).content;
  const start = htmlBlockStartType(content);
  if (!start) return null;
  const logical = [content];
  let end = index + 1;
  if (!htmlBlockEndLine(content, start)) {
    while (end < lines.length) {
      const stripped = stripQuoteMarkers(lines[end]!, quote.depth);
      if (!stripped.prefix || stripped.content.trim() === "") break;
      logical.push(stripped.content);
      if (htmlBlockEndLine(stripped.content, start)) {
        end += 1;
        break;
      }
      end += 1;
    }
  }
  return {
    block: makeBlock("html", lines.slice(index, end).join("\n"), {
      quoteDepth: quote.depth,
    }),
    end,
  };
}

export function collectFirstListFence(
  source: string,
  lines: string[],
  start: number,
  contentStart: number,
): { source: string; end: number; stopped: boolean } | null {
  const first = listFirstLineContent(source.split("\n", 1)[0] ?? source);
  const fence = first ? fenceStart(first) : null;
  if (!fence) return null;
  const opened = listFirstFenceAppend(lines, start, contentStart, fence);
  return {
    source: opened.appended.length > 0
      ? `${source}\n${opened.appended.join("\n")}`
      : source,
    end: opened.end,
    stopped: !opened.closed,
  };
}

export function listFirstFenceAppend(
  lines: string[],
  start: number,
  contentStart: number,
  fence: NonNullable<ReturnType<typeof fenceStart>>,
): { appended: string[]; end: number; closed: boolean } {
  const appended: string[] = [];
  let end = start;
  while (end < lines.length) {
    const raw = lines[end]!;
    const parts = consumeIndentColumns(raw, contentStart);
    if (raw.trim() !== "" && parts.consumed < contentStart) break;
    appended.push(raw);
    end += 1;
    if (raw.trim() !== "" && fenceEnd(parts.content, fence)) {
      return { appended, end, closed: true };
    }
  }
  return { appended, end, closed: false };
}

export function listMathSource(
  lines: string[],
  start: number,
  contentStart: number,
): { source: string; end: number } | null {
  let end = start + 1;
  while (end < lines.length) {
    const raw = lines[end]!;
    if (raw.trim() === "") {
      let probe = end + 1;
      while (probe < lines.length && lines[probe]!.trim() === "") probe += 1;
      if (probe < lines.length) {
        const nextParts = consumeIndentColumns(lines[probe]!, contentStart);
        if (nextParts.consumed >= contentStart) {
          end = probe;
          continue;
        }
      }
      break;
    }
    const parts = consumeIndentColumns(raw, contentStart);
    if (parts.consumed < contentStart) break;
    const closes = mathFenceLine(parts.content);
    end += 1;
    if (closes) {
      return { source: lines.slice(start, end).join("\n"), end };
    }
  }
  return null;
}

