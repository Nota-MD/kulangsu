import { cloneDocument } from "../model/document.ts";
import { isRawBlockType } from "../model/block-types.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { findMatches, replaceAllMatches, type SearchOptions } from "../text/search.ts";
import { replaceBlockSource, type CommandOutcome } from "./block-commands.ts";

export interface DocumentMatch {
  blockId: string;
  blockIndex: number;
  start: number;
  end: number;
  text: string;
  line: number;
  column: number;
}

export function findDocumentMatches(
  doc: DocumentModel,
  query: string,
  options: SearchOptions = {},
): DocumentMatch[] {
  const output: DocumentMatch[] = [];
  doc.blocks.forEach((block, blockIndex) => {
    if (block.type === "frontMatter") return;
    for (const match of findMatches(block.source, query, options)) {
      output.push({
        blockId: block.id,
        blockIndex,
        start: match.start,
        end: match.end,
        text: match.text,
        line: match.line,
        column: match.column,
      });
    }
  });
  return output;
}

function afterCursor(
  match: DocumentMatch,
  blockIndex: number,
  offset: number,
): boolean {
  return (
    match.blockIndex > blockIndex ||
    (match.blockIndex === blockIndex && match.start >= offset)
  );
}

function beforeCursor(
  match: DocumentMatch,
  blockIndex: number,
  offset: number,
): boolean {
  return (
    match.blockIndex < blockIndex ||
    (match.blockIndex === blockIndex && match.start < offset)
  );
}

export function findNextMatch(
  doc: DocumentModel,
  selection: SourceSelection | null,
  query: string,
  options: SearchOptions = {},
  backward = false,
): DocumentMatch | null {
  const matches = findDocumentMatches(doc, query, options);
  if (matches.length === 0) return null;
  if (!selection) return backward ? matches[matches.length - 1]! : matches[0]!;
  const blockIndex = doc.blocks.findIndex((block) => block.id === selection.blockId);
  if (blockIndex < 0) return backward ? matches[matches.length - 1]! : matches[0]!;
  if (backward) {
    const offset = Math.min(selection.anchor, selection.head);
    for (let index = matches.length - 1; index >= 0; index -= 1) {
      const match = matches[index]!;
      if (beforeCursor(match, blockIndex, offset)) return match;
    }
    return matches[matches.length - 1]!;
  }
  const collapsed = selection.anchor === selection.head;
  const offset = collapsed
    ? selection.anchor
    : Math.max(selection.anchor, selection.head);
  for (const match of matches) {
    if (afterCursor(match, blockIndex, offset)) return match;
  }
  return matches[0]!;
}

export function selectionForMatch(match: DocumentMatch): SourceSelection {
  return { blockId: match.blockId, anchor: match.start, head: match.end };
}

export function replaceMatchOutcome(
  doc: DocumentModel,
  match: DocumentMatch,
  replacement: string,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === match.blockId);
  if (!block) return null;
  const nextSource =
    block.source.slice(0, match.start) +
    replacement +
    block.source.slice(match.end);
  return replaceBlockSource(doc, block.id, nextSource, match.start + replacement.length, {
    keepType: isRawBlockType(block.type),
  });
}

export function replaceNextOutcome(
  doc: DocumentModel,
  selection: SourceSelection | null,
  query: string,
  replacement: string,
  options: SearchOptions = {},
): { outcome: CommandOutcome; match: DocumentMatch } | null {
  const matches = findDocumentMatches(doc, query, options);
  if (matches.length === 0) return null;
  let target: DocumentMatch | null = null;
  if (selection && selection.anchor !== selection.head) {
    const from = Math.min(selection.anchor, selection.head);
    const to = Math.max(selection.anchor, selection.head);
    target = matches.find(
      (match) =>
        match.blockId === selection.blockId &&
        match.start === from &&
        match.end === to,
    ) ?? null;
  }
  if (!target) target = findNextMatch(doc, selection, query, options, false);
  if (!target) return null;
  const replaced = replaceMatchOutcome(doc, target, replacement);
  if (!replaced) return null;
  const caret = target.start + replacement.length;
  const next = findNextMatch(
    replaced.doc,
    { blockId: target.blockId, anchor: caret, head: caret },
    query,
    options,
    false,
  );
  const outcome: CommandOutcome = {
    doc: replaced.doc,
    selection: next
      ? selectionForMatch(next)
      : { blockId: target.blockId, anchor: caret, head: caret },
  };
  return { outcome, match: target };
}

export function replaceAllOutcome(
  doc: DocumentModel,
  selection: SourceSelection | null,
  query: string,
  replacement: string,
  options: SearchOptions = {},
): { outcome: CommandOutcome; count: number } | null {
  if (!query) return null;
  const next = cloneDocument(doc);
  let count = 0;
  let first: { blockId: string; offset: number } | null = null;
  for (const block of next.blocks) {
    if (block.type === "frontMatter") continue;
    const result = replaceAllMatches(block.source, query, replacement, options);
    if (result.count === 0) continue;
    if (!first) {
      const match = findMatches(block.source, query, options)[0];
      first = { blockId: block.id, offset: match?.start ?? 0 };
    }
    block.source = result.text;
    count += result.count;
  }
  if (count === 0) return null;
  const targetBlock = first?.blockId && next.blocks.find((b) => b.id === first!.blockId);
  const blockId = targetBlock ? targetBlock.id : selection?.blockId ?? next.blocks[0]!.id;
  const found = next.blocks.find((block) => block.id === blockId) ?? next.blocks[0]!;
  const offset = Math.max(
    0,
    Math.min(found.source.length, first?.blockId === found.id ? first.offset : 0),
  );
  return {
    outcome: {
      doc: next,
      selection: { blockId: found.id, anchor: offset, head: offset },
    },
    count,
  };
}
