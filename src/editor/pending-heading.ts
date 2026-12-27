import { makeBlock } from "../model/document.ts";
import { headingMarker } from "../model/markers.ts";
import { hasBlockPrefix } from "../model/prefix.ts";
import type { BlockNode, DocumentModel } from "../model/types.ts";
import type { CommandOutcome } from "./block-commands.ts";

export interface PendingHeadingInfo {
  level: number;
  prefixLength: number;
  body: string;
}

export function pendingHeadingInfo(block: BlockNode): PendingHeadingInfo | null {
  if (block.type !== "paragraph") return null;
  if (hasBlockPrefix(block.attrs)) return null;
  if (block.source.includes("\n")) return null;
  const marker = headingMarker(block.source);
  if (!marker) return null;
  return {
    level: marker.level,
    prefixLength: marker.length,
    body: block.source.slice(marker.length),
  };
}

export function isPendingHeadingInputSource(source: string): boolean {
  return !source.includes("\n") && headingMarker(source) !== null;
}

export function promotePendingHeadings(
  doc: DocumentModel,
  activeBlockId: string,
): boolean {
  let changed = false;
  for (const block of doc.blocks) {
    if (block.id === activeBlockId) continue;
    const info = pendingHeadingInfo(block);
    if (!info || info.body.length === 0) continue;
    block.type = "heading";
    block.attrs = { ...block.attrs, level: info.level };
    changed = true;
  }
  return changed;
}

export function blockEnterSpecialOutcome(
  doc: DocumentModel,
  index: number,
  block: BlockNode,
  offset: number,
): CommandOutcome | null {
  if (block.type !== "paragraph" || hasBlockPrefix(block.attrs)) return null;
  const marker = headingMarker(block.source);
  if (marker && offset === block.source.length) {
    const heading = makeBlock("heading", block.source, { level: marker.level });
    const blank = makeBlock("blank", "");
    const paragraph = makeBlock("paragraph", "");
    doc.blocks.splice(index, 1, heading, blank, paragraph);
    return {
      doc,
      selection: { blockId: paragraph.id, anchor: 0, head: 0 },
    };
  }
  if (
    /^\$\$[ \t]*$/.test(block.source) &&
    (offset === block.source.length || (block.source === "$$" && offset === 1))
  ) {
    block.type = "math";
    block.source = "$$\n\n$$";
    block.attrs = { ...block.attrs, lang: "" };
    return {
      doc,
      selection: { blockId: block.id, anchor: 3, head: 3 },
    };
  }
  return null;
}

export function removePendingHeadingPrefix(
  doc: DocumentModel,
  block: BlockNode,
  offset: number,
): CommandOutcome | null {
  const info = pendingHeadingInfo(block);
  if (!info || offset <= 0 || offset > info.prefixLength) return null;
  block.source = block.source.slice(info.prefixLength);
  block.attrs = {};
  return {
    doc,
    selection: { blockId: block.id, anchor: 0, head: 0 },
  };
}
