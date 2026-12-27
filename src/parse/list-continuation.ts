import { makeBlock } from "../model/document.ts";
import type { BlockAttrs, BlockNode } from "../model/types.ts";
import {
  listFirstLineContent, listInfoForBlock, listMarkerInfo, quoteMarker,
} from "../model/markers.ts";
import { stripQuoteMarkers } from "../model/prefix.ts";
import { consumeIndentColumns, leadingIndentColumns } from "./commonmark.ts";

export interface IndentedParagraphHost {
  blockId: string;
  indent: number;
  blankStart: number;
}

export function indentedParagraphHost(
  blocks: BlockNode[],
  line: string,
): IndentedParagraphHost | null {
  const indent = leadingIndentColumns(line);
  if (indent <= 0) return null;
  let index = blocks.length - 1;
  const blankStart = blocks.length;
  while (index >= 0 && blocks[index]!.type === "blank") index -= 1;
  if (index === blankStart - 1) return null;
  const firstBlank = index + 1;
  for (; index >= 0; index -= 1) {
    const block = blocks[index]!;
    if (block.type === "blank") continue;
    if (block.type !== "listItem") return null;
    const info = listInfoForBlock(block.source);
    if (!info || info.quoteDepth > 0) continue;
    if (!listFirstLineContent(block.source)?.trim()) continue;
    if (
      indent >= info.contentStart &&
      consumeIndentColumns(line, info.contentStart).consumed >= info.contentStart
    ) {
      return { blockId: block.id, indent: info.contentStart, blankStart: firstBlank };
    }
  }
  return null;
}

export function attachIndentedParagraph(
  blocks: BlockNode[],
  line: string,
): BlockNode | null {
  const host = indentedParagraphHost(blocks, line);
  if (!host) return null;
  for (let blank = host.blankStart; blank < blocks.length; blank += 1) {
    blocks[blank]!.attrs = { ...blocks[blank]!.attrs, listHostId: host.blockId };
  }
  return makeBlock("paragraph", line, {
    listIndent: host.indent,
    listHostId: host.blockId,
  });
}

export function listFirstNestedQuote(source: string, quoteDepth: number): number {
  const first = source.split("\n", 1)[0] ?? source;
  const line = quoteDepth > 0
    ? stripQuoteMarkers(first, quoteDepth).content
    : first;
  const content = listFirstLineContent(line);
  const nested = content ? quoteMarker(content) : null;
  return nested?.depth ?? 0;
}

export function quotedLazyContent(line: string, quoteDepth: number): string | null {
  if (quoteDepth <= 0) return null;
  const stripped = stripQuoteMarkers(line, quoteDepth);
  if (!stripped.prefix) return null;
  return stripped.content;
}

export function quotedListItemContinuation(
  previous: BlockNode,
  line: string,
): { kind: "blank" | "paragraph"; attrs: BlockAttrs; logical: string } | null {
  if (previous.type !== "listItem") return null;
  const info = listInfoForBlock(previous.source);
  if (!info || info.quoteDepth <= 0) return null;
  const stripped = stripQuoteMarkers(line, info.quoteDepth);
  if (!stripped.prefix) return null;
  if (stripped.content.trim() === "") {
    return {
      kind: "blank",
      attrs: { listHostId: previous.id, quoteDepth: info.quoteDepth },
      logical: "",
    };
  }
  const firstWithoutQuote = stripQuoteMarkers(previous.source, info.quoteDepth).content;
  const marker = listMarkerInfo(firstWithoutQuote.split("\n", 1)[0] ?? firstWithoutQuote);
  if (!marker) return null;
  const parts = consumeIndentColumns(stripped.content, marker.contentStart);
  if (parts.consumed < marker.contentStart) return null;
  return {
    kind: "paragraph",
    attrs: {
      quoteDepth: info.quoteDepth,
      listIndent: marker.contentStart,
      listHostId: previous.id,
    },
    logical: parts.content,
  };
}
