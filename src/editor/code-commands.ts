import { fenceEnd, fenceStart } from "../model/markers.ts";
import { splitBlockLines, splitLinePrefix } from "../model/prefix.ts";
import type { BlockAttrs, DocumentModel, SourceSelection } from "../model/types.ts";
import { replaceBlockSource, type CommandOutcome } from "./block-commands.ts";

export interface Range {
  start: number;
  end: number;
}

export function fenceContentRange(
  source: string,
  attrs: BlockAttrs = {},
): Range | null {
  const openEnd = source.indexOf("\n");
  if (openEnd < 0) return null;
  const layout = splitBlockLines(source, attrs);
  const open = fenceStart(layout.lines[0] ?? "");
  if (!open) return null;
  const lastBreak = source.lastIndexOf("\n");
  const lastLineStart = lastBreak + 1;
  const lastLine = layout.lines[layout.lines.length - 1] ?? "";
  const closed =
    lastLineStart > openEnd &&
    lastLine.length > 0 &&
    fenceEnd(lastLine, open);
  return {
    start: openEnd + 1,
    end: closed ? lastBreak : source.length,
  };
}

export function codeBlockSelection(
  blockId: string,
  source: string,
  attrs: BlockAttrs = {},
): { blockId: string; anchor: number; head: number } | null {
  const range = fenceContentRange(source, attrs);
  if (!range) return null;
  return { blockId, anchor: range.start, head: range.end };
}

export function codeContent(
  source: string,
  attrs: BlockAttrs = {},
): string | null {
  const range = fenceContentRange(source, attrs);
  if (!range) return null;
  if (Number(attrs.quoteDepth ?? 0) > 0 || Number(attrs.listIndent ?? 0) > 0) {
    const layout = splitBlockLines(source, attrs);
    const open = fenceStart(layout.lines[0] ?? "");
    if (!open) return null;
    const closed = layout.lines.length >= 2 &&
      fenceEnd(layout.lines[layout.lines.length - 1] ?? "", open);
    return layout.lines.slice(1, closed ? -1 : undefined).join("\n");
  }
  return source.slice(range.start, range.end);
}

interface LineSpan {
  start: number;
  end: number;
}

function selectedLines(
  source: string,
  from: number,
  to: number,
  range: Range,
): LineSpan[] {
  const start = Math.max(range.start, Math.min(range.end, from));
  let end = Math.max(range.start, Math.min(range.end, to));
  if (end > start && source[end - 1] === "\n") end -= 1;
  if (end < start) end = start;
  const firstStart =
    start <= range.start
      ? range.start
      : source.lastIndexOf("\n", start - 1) + 1;
  const lineStart = Math.max(range.start, firstStart);
  let lineEnd = source.indexOf("\n", end);
  if (lineEnd < 0 || lineEnd > range.end) lineEnd = range.end;
  const spans: LineSpan[] = [];
  let cursor = lineStart;
  while (cursor <= lineEnd) {
    let next = source.indexOf("\n", cursor);
    if (next < 0 || next > range.end) next = range.end;
    spans.push({ start: cursor, end: next });
    if (next >= lineEnd || next >= range.end) break;
    cursor = next + 1;
  }
  return spans;
}

export function indentCodeLines(
  doc: DocumentModel,
  blockId: string,
  from: number,
  to: number,
  delta: number,
  indentSize = 4,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "code") return null;
  const range = fenceContentRange(block.source, block.attrs);
  if (!range) return null;
  const a = Math.max(range.start, Math.min(range.end, Math.min(from, to)));
  const b = Math.max(range.start, Math.min(range.end, Math.max(from, to)));
  const spans = selectedLines(block.source, a, b, range);
  if (spans.length === 0) return null;
  let next = block.source;
  let anchor = a;
  let head = b;
  for (let index = spans.length - 1; index >= 0; index -= 1) {
    const span = spans[index]!;
    const rawLine = block.source.slice(span.start, span.end);
    const prefixLength = splitLinePrefix(rawLine, block.attrs).prefix.length;
    const insertAt = span.start + prefixLength;
    if (delta > 0) {
      const prefix = "\t";
      next = `${next.slice(0, insertAt)}${prefix}${next.slice(insertAt)}`;
      if (insertAt <= a) anchor += prefix.length;
      if (insertAt < b) head += prefix.length;
    } else if (delta < 0) {
      const line = next.slice(insertAt, span.end);
      let remove = 0;
      if (line.startsWith("\t")) remove = 1;
      else {
        let spaces = 0;
        while (spaces < indentSize && line[spaces] === " ") spaces += 1;
        remove = spaces;
      }
      if (remove > 0) {
        next = `${next.slice(0, insertAt)}${next.slice(insertAt + remove)}`;
        anchor = Math.max(range.start, shiftIfRemoved(anchor, insertAt, remove));
        head = Math.max(range.start, shiftIfRemoved(head, insertAt, remove));
      }
    }
  }
  if (next === block.source) return null;
  if (from > to) {
    const swap = anchor;
    anchor = head;
    head = swap;
  }
  const outcome = replaceBlockSource(doc, blockId, next, anchor, {
    keepType: true,
  });
  return {
    doc: outcome.doc,
    selection: { blockId, anchor, head },
  };
}

function shiftIfRemoved(position: number, lineStart: number, remove: number): number {
  if (position <= lineStart) return position;
  return position - Math.min(remove, position - lineStart);
}

function depthDelta(line: string): number {
  let delta = 0;
  for (const char of line) {
    if (char === "{" || char === "[" || char === "(") delta += 1;
    if (char === "}" || char === "]" || char === ")") delta -= 1;
  }
  return delta;
}

export function autoIndentCode(
  doc: DocumentModel,
  blockId: string,
  from: number,
  to: number,
  indentSize = 4,
): CommandOutcome | null {
  void indentSize;
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "code") return null;
  const range = fenceContentRange(block.source, block.attrs);
  if (!range) return null;
  const layout = splitBlockLines(block.source, block.attrs);
  const lineIndexOfRaw = (rawOffset: number): number => {
    let cursor = 0;
    for (let index = 0; index < layout.rawLines.length; index += 1) {
      const end = cursor + layout.rawLines[index]!.length;
      if (rawOffset <= end) return index;
      cursor = end + 1;
    }
    return layout.rawLines.length - 1;
  };
  const requestedFrom = Math.min(from, to);
  const requestedTo = Math.max(from, to);
  const spans = requestedFrom === requestedTo
    ? selectedLines(block.source, range.start, range.end, range)
    : selectedLines(block.source, requestedFrom, requestedTo, range);
  if (spans.length === 0) return null;
  const firstLineIndex = lineIndexOfRaw(spans[0]!.start);
  let depth = 0;
  for (let index = 1; index < firstLineIndex; index += 1) {
    depth = Math.max(0, depth + depthDelta(layout.lines[index] ?? ""));
  }
  const selectedLinesOut: string[] = [];
  for (const span of spans) {
    const lineIndex = lineIndexOfRaw(span.start);
    const raw = block.source.slice(span.start, span.end);
    const prefix = layout.prefixes[lineIndex] ??
      splitLinePrefix(raw, block.attrs).prefix;
    const logical = layout.lines[lineIndex] ??
      splitLinePrefix(raw, block.attrs).content;
    const trimmed = logical.trimStart();
    let lineDepth = depth;
    if (trimmed.length > 0 && /^(\}|\)|\])/.test(trimmed)) {
      lineDepth = Math.max(0, lineDepth - 1);
    }
    selectedLinesOut.push(
      trimmed.length === 0 ? prefix : `${prefix}${"\t".repeat(lineDepth)}${trimmed}`,
    );
    depth = Math.max(0, depth + depthDelta(trimmed));
  }
  const selectedStart = spans[0]!.start;
  const selectedEnd = spans[spans.length - 1]!.end;
  const next =
    block.source.slice(0, selectedStart) +
    selectedLinesOut.join("\n") +
    block.source.slice(selectedEnd);
  if (next === block.source) return null;
  const outcome = replaceBlockSource(doc, blockId, next, selectedStart, {
    keepType: true,
  });
  return {
    doc: outcome.doc,
    selection: { blockId, anchor: selectedStart, head: selectedStart },
  };
}
export async function copyCodeForSelection(
  doc: DocumentModel,
  selection: SourceSelection | null,
): Promise<boolean> {
  const block = selection
    ? doc.blocks.find((item) => item.id === selection.blockId)
    : null;
  const text = block?.type === "code" ? codeContent(block.source, block.attrs) : null;
  if (text === null) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
