import { cloneDocument } from "../model/document.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { isRawBlockType } from "../model/block-types.ts";
import { blockContentRange } from "../model/markers.ts";
import { parseTableBlockForAttrs, splitTableLine } from "../parse/table.ts";
import { splitLinePrefix } from "../model/prefix.ts";
import type { BlockAttrs } from "../model/types.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import { replaceBlockSource, type CommandOutcome } from "./block-commands.ts";
import { fenceContentRange } from "./code-commands.ts";

function wordChar(value: string | undefined): boolean {
  return !!value && /[\p{L}\p{N}_]/u.test(value);
}

export interface TextRange {
  start: number;
  end: number;
}

export function wordRangeAt(source: string, offset: number): TextRange | null {
  if (source.length === 0) return null;
  const clamped = Math.max(0, Math.min(source.length, offset));
  let index = clamped;
  if (!wordChar(source[index])) {
    if (index > 0 && wordChar(source[index - 1])) index -= 1;
    else if (index < source.length && !/\s/.test(source[index]!)) {
      return { start: index, end: index + 1 };
    } else {
      return null;
    }
  }
  let start = index;
  while (start > 0 && wordChar(source[start - 1])) start -= 1;
  let end = index;
  while (end < source.length && wordChar(source[end])) end += 1;
  if (end === start) return null;
  return { start, end };
}

function lineIndexAt(source: string, offset: number): number {
  let line = 0;
  const limit = Math.max(0, Math.min(offset, source.length));
  for (let index = 0; index < limit; index += 1) {
    if (source[index] === "\n") line += 1;
  }
  return line;
}

function tableCellAt(
  source: string,
  offset: number,
  attrs: BlockAttrs,
): { line: number; column: number; start: number; end: number } | null {
  const model = parseTableBlockForAttrs(source, attrs);
  if (!model) return null;
  const line = lineIndexAt(source, offset);
  let cells = model.header.cells;
  if (line === 1) {
    const delimiterText = source.slice(model.delimiter.lineStart, model.delimiter.lineEnd);
    const shift = splitLinePrefix(delimiterText, attrs).prefix.length;
    cells = splitTableLine(source, model.delimiter.lineStart + shift, model.delimiter.lineEnd);
  } else if (line >= 2) {
    const row = model.body[Math.min(line - 2, model.body.length - 1)];
    if (row) cells = row.cells;
  }
  let column = 0;
  for (let index = 0; index < cells.length; index += 1) {
    const cell = cells[index]!;
    if (offset >= cell.start) column = index;
    if (offset <= cell.end) {
      const chosen = cells[column] ?? cell;
      return { line, column, start: chosen.start, end: chosen.end };
    }
  }
  const chosen = cells[column] ?? cells[0];
  if (!chosen) return null;
  return { line, column, start: chosen.start, end: chosen.end };
}

function boundsFor(block: { type: string; source: string }): TextRange {
  if (block.type === "code") {
    return fenceContentRange(block.source) ?? { start: 0, end: block.source.length };
  }
  const range = blockContentRange(block as never);
  return { start: range.contentStart, end: range.contentEnd };
}

export function selectWordCommand(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const bounds = boundsFor(block);
  const local = offset < bounds.start || offset > bounds.end ? bounds.start : offset;
  const found = wordRangeAt(block.source, local);
  if (!found || found.end <= bounds.start || found.start >= bounds.end) return null;
  const start = Math.max(bounds.start, found.start);
  const end = Math.min(bounds.end, found.end);
  return {
    doc: cloneDocument(doc),
    selection: { blockId, anchor: start, head: end },
  };
}

export function selectLineCommand(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  if (block.type === "table") {
    const model = parseTableBlockForAttrs(block.source, block.attrs);
    if (!model) return null;
    const line = lineIndexAt(block.source, offset);
    let span: { lineStart: number; lineEnd: number };
    if (line <= 0) span = model.header;
    else if (line === 1) span = model.delimiter;
    else {
      span = model.body[Math.min(line - 2, model.body.length - 1)] ?? model.delimiter;
    }
    return {
      doc: cloneDocument(doc),
      selection: { blockId, anchor: span.lineStart, head: span.lineEnd },
    };
  }
  const bounds = boundsFor(block);
  let start = offset <= bounds.start
    ? bounds.start
    : block.source.lastIndexOf("\n", offset - 1) + 1;
  start = Math.max(bounds.start, start);
  let end = block.source.indexOf("\n", offset);
  if (end < 0 || end > bounds.end) end = bounds.end;
  if (start === end && bounds.end > bounds.start) {
    start = bounds.start;
    end = bounds.end;
  }
  return {
    doc: cloneDocument(doc),
    selection: { blockId, anchor: start, head: end },
  };
}

const STYLE_SCOPE_TYPES = new Set([
  "strong",
  "em",
  "strike",
  "highlight",
  "subscript",
  "superscript",
  "code",
  "link",
  "image",
  "inlineMath",
]);

function scopeRange(token: InlineToken, _source: string): TextRange {
  if (token.type === "link") {
    const start = token.attrs.labelStart ?? token.start + 1;
    const end = token.attrs.labelEnd ?? token.end;
    return { start, end };
  }
  if (token.type === "image") {
    const start = token.attrs.labelStart ?? token.start + 2;
    const end = token.attrs.labelEnd ?? token.end;
    return { start, end };
  }
  if (token.attrs.contentStart !== undefined) {
    return {
      start: token.attrs.contentStart,
      end: token.attrs.contentEnd ?? token.end,
    };
  }
  return { start: token.start, end: token.end };
}

export function selectStyleScopeCommand(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  if (block.type === "table") {
    const cell = tableCellAt(block.source, offset, block.attrs);
    if (!cell) return null;
    return {
      doc: cloneDocument(doc),
      selection: { blockId, anchor: cell.start, head: cell.end },
    };
  }
  const tokens = lexInline(block.source);
  const token = tokens.find(
    (item) =>
      STYLE_SCOPE_TYPES.has(item.type) &&
      item.start <= offset &&
      offset <= item.end,
  );
  if (!token) return null;
  const range = scopeRange(token, block.source);
  if (range.start === range.end) return null;
  return {
    doc: cloneDocument(doc),
    selection: { blockId, anchor: range.start, head: range.end },
  };
}

export function deleteWordCommand(
  doc: DocumentModel,
  blockId: string,
  from: number,
  to: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  let removeStart = start;
  let removeEnd = end;
  if (start === end) {
    const bounds = boundsFor(block);
    let found = wordRangeAt(block.source, start);
    if (!found) {
      let cursor = start;
      while (cursor < bounds.end && /\s/.test(block.source[cursor] ?? "")) cursor += 1;
      if (cursor < bounds.end) {
        found = wordRangeAt(block.source, cursor);
      } else {
        cursor = start;
        while (cursor > bounds.start && /\s/.test(block.source[cursor - 1] ?? "")) cursor -= 1;
        if (cursor > bounds.start) found = wordRangeAt(block.source, cursor - 1);
      }
    }
    if (!found) return null;
    removeStart = found.start;
    removeEnd = found.end;
  }
  if (removeStart >= removeEnd) return null;
  const nextSource =
    block.source.slice(0, removeStart) + block.source.slice(removeEnd);
  const selection: SourceSelection = {
    blockId,
    anchor: Math.min(removeStart, nextSource.length),
    head: Math.min(removeStart, nextSource.length),
  };
  if (isRawBlockType(block.type)) {
    const outcome = replaceBlockSource(doc, blockId, nextSource, selection.anchor, {
      keepType: true,
    });
    return { doc: outcome.doc, selection };
  }
  const outcome = replaceBlockSource(doc, blockId, nextSource, selection.anchor);
  return {
    doc: outcome.doc,
    selection: outcome.selection.blockId === blockId
      ? outcome.selection
      : { blockId: outcome.selection.blockId, anchor: 0, head: 0 },
  };
}

const SENTENCE_TERMINATORS = new Set([
  "\u3002", "\uff01", "\uff1f", "\u2026", "\uff1b",
  "!", "?", ";", "\n",
]);

function isSentenceTerminator(text: string, index: number): boolean {
  const character = text[index];
  if (character === undefined) return false;
  if (character === ".") {
    const before = text[index - 1] ?? "";
    const after = text[index + 1] ?? "";
    return !(/[0-9]/.test(before) && /[0-9]/.test(after));
  }
  return SENTENCE_TERMINATORS.has(character);
}

function trimSentenceRange(
  text: string,
  start: number,
  end: number,
): { start: number; end: number } | null {
  let head = start;
  let tail = end;
  while (head < tail && /\s/.test(text[head] ?? "")) head += 1;
  while (tail > head && /\s/.test(text[tail - 1] ?? "")) tail -= 1;
  return tail > head ? { start: head, end: tail } : null;
}

export function sentenceRangeAt(
  source: string,
  offset: number,
): TextRange | null {
  if (!source) return null;
  const position = Math.max(0, Math.min(source.length, offset));
  let start = 0;
  let end = source.length;
  if (position > 0 && isSentenceTerminator(source, position - 1)) {
    let cursor = position - 2;
    while (cursor >= 0 && !isSentenceTerminator(source, cursor)) cursor -= 1;
    start = cursor + 1;
    end = position;
    const trimmed = trimSentenceRange(source, start, end);
    if (trimmed) return trimmed;
  }
  for (let index = position - 1; index >= 0; index -= 1) {
    if (isSentenceTerminator(source, index)) {
      start = index + 1;
      break;
    }
  }
  let found = false;
  for (let index = position; index < source.length; index += 1) {
    if (isSentenceTerminator(source, index)) {
      end = source[index] === "\n" ? index : index + 1;
      found = true;
      break;
    }
  }
  if (!found) end = source.length;
  return trimSentenceRange(source, start, end);
}

export function selectSentenceCommand(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  if (isRawBlockType(block.type)) return null;
  if (block.type === "table") return selectLineCommand(doc, blockId, offset);
  const bounds = boundsFor(block);
  const local = Math.max(
    0,
    Math.min(bounds.end - bounds.start, offset - bounds.start),
  );
  const content = block.source.slice(bounds.start, bounds.end);
  const range = sentenceRangeAt(content, local);
  if (!range) return null;
  return {
    doc: cloneDocument(doc),
    selection: {
      blockId,
      anchor: bounds.start + range.start,
      head: bounds.start + range.end,
    },
  };
}
