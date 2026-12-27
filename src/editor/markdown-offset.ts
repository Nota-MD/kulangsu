import type { DocumentModel, SourceSelection } from "../model/types.ts";

export interface MarkdownPoint {
  readonly blockId: string;
  readonly offset: number;
}

export function selectionToMarkdownOffset(
  doc: DocumentModel,
  selection: SourceSelection | null,
): number {
  if (!selection) return 0;
  let start = 0;
  for (const block of doc.blocks) {
    if (block.id === selection.blockId) {
      return start + Math.max(0, Math.min(block.source.length, selection.anchor));
    }
    start += block.source.length + 1;
  }
  return 0;
}

export function selectionAtMarkdownOffset(
  doc: DocumentModel,
  offset: number,
): SourceSelection {
  const total = doc.blocks.reduce((sum, block) => sum + block.source.length + 1, 0) - 1;
  const target = Math.max(0, Math.min(Math.max(0, total), offset));
  let start = 0;
  for (let index = 0; index < doc.blocks.length; index += 1) {
    const block = doc.blocks[index]!;
    const end = start + block.source.length;
    if (target <= end || index === doc.blocks.length - 1) {
      const local = Math.max(0, Math.min(block.source.length, target - start));
      return { blockId: block.id, anchor: local, head: local };
    }
    start = end + 1;
  }
  const first = doc.blocks[0]!;
  return { blockId: first.id, anchor: 0, head: 0 };
}
