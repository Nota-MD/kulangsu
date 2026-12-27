import { cloneDocument } from "../model/document.ts";
import type { BlockNode, DocumentModel } from "../model/types.ts";
import { parseDocument } from "../parse/block-parser.ts";
import {
  insertSoftBreak,
  splitBlockOnEnter,
  type CommandOutcome,
} from "./block-commands.ts";
import type {
  DocumentPoint,
  DocumentSelectionRange,
} from "./dom-selection.ts";

interface OrderedRange {
  from: DocumentPoint;
  to: DocumentPoint;
  fromIndex: number;
  toIndex: number;
  fromBlock: BlockNode;
  toBlock: BlockNode;
}

function orderedRange(
  doc: DocumentModel,
  range: DocumentSelectionRange,
): OrderedRange | null {
  const anchorIndex = doc.blocks.findIndex(
    (block) => block.id === range.anchor.blockId,
  );
  const headIndex = doc.blocks.findIndex(
    (block) => block.id === range.head.blockId,
  );
  if (anchorIndex < 0 || headIndex < 0) return null;
  const anchorBefore =
    anchorIndex < headIndex ||
    (anchorIndex === headIndex && range.anchor.offset <= range.head.offset);
  const from = anchorBefore ? range.anchor : range.head;
  const to = anchorBefore ? range.head : range.anchor;
  const fromIndex = anchorBefore ? anchorIndex : headIndex;
  const toIndex = anchorBefore ? headIndex : anchorIndex;
  return {
    from,
    to,
    fromIndex,
    toIndex,
    fromBlock: doc.blocks[fromIndex]!,
    toBlock: doc.blocks[toIndex]!,
  };
}

function clampOffset(block: BlockNode, offset: number): number {
  return Math.max(0, Math.min(block.source.length, offset));
}

function mapCombinedCaret(
  blocks: BlockNode[],
  caret: number,
): { blockId: string; anchor: number; head: number } {
  let cursor = 0;
  let target = blocks[0]!;
  let local = 0;
  for (const block of blocks) {
    const length = block.source.length;
    if (caret <= cursor + length) {
      target = block;
      local = Math.max(0, caret - cursor);
      break;
    }
    cursor += length + 1;
    target = block;
    local = length;
  }
  return { blockId: target.id, anchor: local, head: local };
}

export function selectedSourceText(
  doc: DocumentModel,
  range: DocumentSelectionRange,
): string | null {
  const ordered = orderedRange(doc, range);
  if (!ordered) return null;
  const fromBlock = ordered.fromBlock;
  const toBlock = ordered.toBlock;
  const start = clampOffset(fromBlock, ordered.from.offset);
  const end = clampOffset(toBlock, ordered.to.offset);
  if (ordered.fromIndex === ordered.toIndex) {
    return fromBlock.source.slice(start, end);
  }
  const parts = [fromBlock.source.slice(start)];
  for (let index = ordered.fromIndex + 1; index < ordered.toIndex; index += 1) {
    parts.push(doc.blocks[index]!.source);
  }
  parts.push(toBlock.source.slice(0, end));
  return parts.join("\n");
}

export function replaceDocumentRange(
  doc: DocumentModel,
  range: DocumentSelectionRange,
  text: string,
  caretOffset = text.length,
): CommandOutcome | null {
  const ordered = orderedRange(doc, range);
  if (!ordered) return null;
  const next = cloneDocument(doc);
  const fromBlock = next.blocks[ordered.fromIndex]!;
  const toBlock = next.blocks[ordered.toIndex]!;
  const start = clampOffset(fromBlock, ordered.from.offset);
  const end = clampOffset(toBlock, ordered.to.offset);
  const combined = `${fromBlock.source.slice(0, start)}${text}${toBlock.source.slice(end)}`;
  const parsed = parseDocument(combined);
  parsed.blocks[0]!.id = fromBlock.id;
  const removeCount = ordered.toIndex - ordered.fromIndex + 1;
  next.blocks.splice(ordered.fromIndex, removeCount, ...parsed.blocks);
  const caret = start + Math.max(0, Math.min(text.length, caretOffset));
  return {
    doc: next,
    selection: mapCombinedCaret(parsed.blocks, caret),
  };
}

const PAIRS = new Map([
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
  ['"', '"'],
  ["'", "'"],
]);

function rawBlockType(type: string): boolean {
  return type === "code" || type === "math" || type === "frontMatter" || type === "html";
}

export function editAcrossRange(
  doc: DocumentModel,
  range: DocumentSelectionRange,
  key: string,
  shiftKey: boolean,
): CommandOutcome | null {
  const ordered = orderedRange(doc, range);
  if (!ordered || ordered.fromIndex === ordered.toIndex) return null;
  if (key === "Delete" || key === "Backspace") {
    return replaceDocumentRange(doc, range, "", 0);
  }
  if (key === "Enter") {
    const cleared = replaceDocumentRange(doc, range, "", 0);
    if (!cleared) return null;
    const { blockId, anchor, head } = cleared.selection;
    return shiftKey
      ? insertSoftBreak(cleared.doc, blockId, anchor, head)
      : splitBlockOnEnter(cleared.doc, blockId, anchor);
  }
  if (key.length !== 1) return null;
  const pair = rawBlockType(ordered.fromBlock.type) ? undefined : PAIRS.get(key);
  const text = pair ? `${key}${pair}` : key;
  return replaceDocumentRange(doc, range, text, 1);
}
