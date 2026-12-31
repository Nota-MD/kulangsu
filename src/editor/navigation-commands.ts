import type { DocumentModel, SourceSelection } from "../model/types.ts";
import type { BlockNode } from "../model/types.ts";
import { blockContentRange } from "../model/markers.ts";

function prevNewline(source: string, offset: number): number {
  return offset <= 0 ? -1 : source.lastIndexOf("\n", offset - 1);
}
interface FenceBounds {
  contentStart: number;
  contentEnd: number;
  firstLineEnd: number;
  lastLineStart: number;
}
function fenceBounds(source: string): FenceBounds | null {
  const openEnd = source.indexOf("\n");
  if (openEnd < 0) return null;
  const closeLineStart = source.lastIndexOf("\n");
  if (closeLineStart <= openEnd) {
    return {
      contentStart: openEnd + 1,
      contentEnd: openEnd + 1,
      firstLineEnd: openEnd + 1,
      lastLineStart: openEnd + 1,
    };
  }
  const contentStart = openEnd + 1;
  const contentEnd = closeLineStart;
  const firstLineEnd = source.indexOf("\n", contentStart);
  const lastLineStart = Math.max(
    contentStart,
    prevNewline(source, contentEnd) + 1,
  );
  return {
    contentStart,
    contentEnd,
    firstLineEnd:
      firstLineEnd < 0 || firstLineEnd > contentEnd
        ? contentEnd
        : firstLineEnd,
    lastLineStart,
  };
}
function isFenced(type: string): boolean {
  return type === "code" || type === "math";
}

function crossBlockInfo(
  block: BlockNode,
  offset: number,
  direction: number,
): { column: number } | null {
  if (isFenced(block.type)) {
    const bounds = fenceBounds(block.source);
    if (!bounds) return { column: 0 };
    const mapped = Math.max(
      bounds.contentStart,
      Math.min(bounds.contentEnd, offset),
    );
    if (direction < 0) {
      const lineStart = Math.max(
        bounds.contentStart,
        prevNewline(block.source, mapped) + 1,
      );
      if (lineStart > bounds.contentStart) return null;
      return { column: mapped - bounds.contentStart };
    }
    const next = block.source.indexOf("\n", mapped);
    if (next >= 0 && next < bounds.contentEnd) return null;
    const lineStart = Math.max(
      bounds.contentStart,
      prevNewline(block.source, mapped) + 1,
    );
    return { column: mapped - lineStart };
  }
  const range = blockContentRange(block);
  const lineStart = Math.max(
    range.contentStart,
    prevNewline(block.source, offset) + 1,
  );
  if (direction < 0) {
    if (lineStart > range.contentStart) return null;
    return { column: Math.max(0, offset - range.contentStart) };
  }
  if (block.source.indexOf("\n", offset) >= 0) return null;
  return { column: Math.max(0, offset - lineStart) };
}

function targetOffset(
  block: BlockNode,
  direction: number,
  column: number,
): number {
  if (isFenced(block.type)) {
    const bounds = fenceBounds(block.source);
    if (!bounds) return 0;
    const lineStart =
      direction > 0 ? bounds.contentStart : bounds.lastLineStart;
    const lineEnd =
      direction > 0 ? bounds.firstLineEnd : bounds.contentEnd;
    return Math.min(lineEnd, lineStart + Math.max(0, column));
  }
  const range = blockContentRange(block);
  let lineStart = range.contentStart;
  if (direction < 0) {
    const last = block.source.lastIndexOf("\n");
    if (last >= range.contentStart) lineStart = last + 1;
  }
  const next = block.source.indexOf("\n", lineStart);
  const lineEnd =
    next < 0 || next > block.source.length ? block.source.length : next;
  return Math.min(lineEnd, lineStart + Math.max(0, column));
}

function mathFenceContentRange(source: string): { start: number; end: number } {
  const openEnd = source.indexOf("\n");
  if (openEnd < 0) return { start: 0, end: source.length };
  const closeStart = source.lastIndexOf("\n");
  return closeStart <= openEnd
    ? { start: openEnd + 1, end: openEnd + 1 }
    : { start: openEnd + 1, end: closeStart };
}

export function mathHorizontalBoundary(
  block: BlockNode,
  offset: number,
  key: string,
): number | null {
  const range = mathFenceContentRange(block.source);
  if (key === "ArrowLeft" && offset <= range.start) return range.start;
  if (key === "ArrowRight" && offset >= range.end) return range.end;
  return null;
}

export function verticalNavigation(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  direction: number,
): SourceSelection | null {
  const index = doc.blocks.findIndex((block) => block.id === blockId);
  if (index < 0) return null;
  const block = doc.blocks[index]!;
  const clamped = Math.max(0, Math.min(block.source.length, offset));
  const info = crossBlockInfo(block, clamped, direction);
  if (!info) return null;
  let targetIndex = index + direction;
  while (targetIndex >= 0 && targetIndex < doc.blocks.length && doc.blocks[targetIndex]!.type === "blank") {
    targetIndex += direction;
  }
  const target = doc.blocks[targetIndex];
  if (!target) return { blockId, anchor: clamped, head: clamped };
  const anchor = targetOffset(target, direction, info.column);
  return { blockId: target.id, anchor, head: anchor };
}

