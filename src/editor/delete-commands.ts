import { cloneDocument, makeBlock } from "../model/document.ts";
import { blockContentRange, mathFenceLine } from "../model/markers.ts";
import { splitBlockLines, hasBlockPrefix } from "../model/prefix.ts";
import { codeContent, fenceContentRange } from "./code-commands.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { parseDocument } from "../parse/block-parser.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import type { CommandOutcome } from "./block-commands.ts";

function firstVisibleOffset(token: InlineToken): number | null {
  if (token.type === "image") return null;
  if (token.type === "link") {
    for (const child of token.children ?? []) {
      if (child.type === "text" && child.end > child.start) return child.start;
      if (child.type !== "text") {
        const nested = firstVisibleOffset(child);
        if (nested !== null) return nested;
      }
    }
    return token.attrs.labelStart ?? token.start + 1;
  }
  if (token.type === "escape") return token.attrs.contentStart ?? token.start + 1;
  if (token.type === "text") return token.end > token.start ? token.start : null;
  for (const child of token.children ?? []) {
    if (child.type === "text" && child.end > child.start) return child.start;
    if (child.type !== "text") {
      const nested = firstVisibleOffset(child);
      if (nested !== null) return nested;
    }
  }
  const start = token.attrs.contentStart;
  const end = token.attrs.contentEnd ?? token.end;
  if (start !== undefined && start < end) return start;
  return null;
}

function caretForMerged(
  blocks: DocumentModel["blocks"],
  index: number,
  offset: number,
): SourceSelection {
  let cursor = 0;
  let target = blocks[index]!;
  for (let i = index; i < blocks.length; i += 1) {
    const block = blocks[i]!;
    const end = cursor + block.source.length;
    if (offset <= end) {
      return {
        blockId: block.id,
        anchor: Math.max(0, offset - cursor),
        head: Math.max(0, offset - cursor),
      };
    }
    cursor = end + 1;
    target = block;
  }
  const local = Math.max(0, target.source.length);
  return { blockId: target.id, anchor: local, head: local };
}

function replaceWithParsed(
  next: DocumentModel,
  index: number,
  combined: string,
  offset: number,
): CommandOutcome {
  const parsed = parseDocument(combined);
  next.blocks.splice(index, 2, ...parsed.blocks);
  const selection = caretForMerged(next.blocks, index, offset);
  return { doc: next, selection };
}

function deleteAtBlockEnd(
  next: DocumentModel,
  index: number,
  block: DocumentModel["blocks"][number],
  offset: number,
  raw: boolean,
): CommandOutcome | null {
  const following = next.blocks[index + 1];
  if (!following) return null;
  if (following.type === "blank") {
    const afterBlank = next.blocks[index + 2];
    if (block.type === "paragraph" && afterBlank?.type === "paragraph") {
      block.source = `${block.source}\n${afterBlank.source}`;
      next.blocks.splice(index + 1, 2);
      return {
        doc: next,
        selection: { blockId: block.id, anchor: offset, head: offset },
      };
    }
    next.blocks.splice(index + 1, 1);
    return {
      doc: next,
      selection: { blockId: block.id, anchor: offset, head: offset },
    };
  }
  const combined = `${block.source}${following.source}`;
  if (raw) {
    block.source = combined;
    next.blocks.splice(index + 1, 1);
    return {
      doc: next,
      selection: { blockId: block.id, anchor: offset, head: offset },
    };
  }
  const parsed = parseDocument(combined);
  if (parsed.blocks.length === 1) {
    const only = parsed.blocks[0]!;
    block.type = only.type;
    block.source = only.source;
    block.attrs = only.attrs;
    next.blocks.splice(index + 1, 1);
    return {
      doc: next,
      selection: { blockId: block.id, anchor: offset, head: offset },
    };
  }
  return replaceWithParsed(next, index, combined, offset);
}

export function deleteForward(
  doc: DocumentModel,
  blockId: string,
  rawOffset: number,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const index = next.blocks.findIndex((item) => item.id === blockId);
  if (index < 0) return null;
  const block = next.blocks[index]!;
  const offset = Math.max(0, Math.min(block.source.length, rawOffset));
  const raw =
    block.type === "code" ||
    block.type === "math" ||
    block.type === "frontMatter" ||
    block.type === "html";
  if (offset >= block.source.length) {
    return deleteAtBlockEnd(next, index, block, offset, raw);
  }
  let target = offset;
  if (!raw) {
    const range = blockContentRange(block);
    if (offset < range.contentStart) {
      if (range.contentStart >= block.source.length) {
        return {
          doc: next,
          selection: { blockId, anchor: offset, head: offset },
        };
      }
      target = range.contentStart;
    } else {
      const tokens = lexInline(
        block.source,
        range.contentStart,
        range.contentEnd,
      );
      const token = tokens.find(
        (item) => item.type !== "text" && item.start === target,
      );
      if (token) {
        if (token.type === "image") {
          block.source = `${block.source.slice(0, token.start)}${block.source.slice(token.end)}`;
          const caret = Math.min(token.start, block.source.length);
          const parsed = parseDocument(block.source);
          if (parsed.blocks.length === 1) {
            const only = parsed.blocks[0]!;
            block.type = only.type;
            block.source = only.source;
            block.attrs = only.attrs;
          }
          return {
            doc: next,
            selection: { blockId, anchor: caret, head: caret },
          };
        }
        const visible = firstVisibleOffset(token);
        if (visible !== null) target = visible;
      }
    }
  }
  if (target >= block.source.length) return null;
  block.source = `${block.source.slice(0, target)}${block.source.slice(target + 1)}`;
  if (!raw) {
    const parsed = parseDocument(block.source);
    if (parsed.blocks.length === 1) {
      const only = parsed.blocks[0]!;
      block.type = only.type;
      block.source = only.source;
      block.attrs = only.attrs;
    }
  }
  const caret = Math.min(target, block.source.length);
  return { doc: next, selection: { blockId, anchor: caret, head: caret } };
}

function rawContainerAttrs(attrs: DocumentModel["blocks"][number]["attrs"]): DocumentModel["blocks"][number]["attrs"] {
  const kept: DocumentModel["blocks"][number]["attrs"] = {};
  if (attrs.listHostId !== undefined) kept.listHostId = attrs.listHostId;
  if (attrs.listIndent !== undefined) kept.listIndent = attrs.listIndent;
  if (attrs.quoteDepth !== undefined) kept.quoteDepth = attrs.quoteDepth;
  return kept;
}

function rawMathRange(source: string): { start: number; inner: string } {
  const lines = source.split("\n");
  const first = lines[0] ?? "";
  const last = lines[lines.length - 1] ?? "";
  const separated = lines.length >= 2 && (
    (mathFenceLine(first) && mathFenceLine(last)) ||
    (first.trim() === "\\[" && last.trim() === "\\]")
  );
  if (separated) {
    const start = first.length + 1;
    const end = source.lastIndexOf("\n");
    return { start, inner: source.slice(start, end) };
  }
  return { start: 0, inner: source };
}

export function rawBlockBackspace(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): { outcome: CommandOutcome | null } | null {
  const next = cloneDocument(doc);
  const index = next.blocks.findIndex((item) => item.id === blockId);
  if (index < 0) return null;
  const block = next.blocks[index]!;
  const convert = (source: string, caret: number): CommandOutcome => {
    block.type = "paragraph";
    block.source = source;
    block.attrs = rawContainerAttrs(block.attrs);
    return {
      doc: next,
      selection: { blockId: block.id, anchor: caret, head: caret },
    };
  };
  if (block.type === "code") {
    const range = fenceContentRange(block.source, block.attrs);
    if (!range || offset !== range.start) return null;
    const content = codeContent(block.source, block.attrs);
    if (content === null || content.includes("\n")) return null;
    const layout = splitBlockLines(block.source, block.attrs);
    const prefix = hasBlockPrefix(block.attrs) ? (layout.prefixes[1] ?? "") : "";
    const text = content.replace(/[\u200B\r\n]/g, "");
    return { outcome: convert(`${prefix}${text}`, prefix.length) };
  }
  if (block.type === "html") {
    if (offset !== 0 || block.source.includes("\n")) return null;
    return { outcome: convert(block.source, 0) };
  }
  if (block.type === "math") {
    const { start, inner } = rawMathRange(block.source);
    if (offset !== start) return null;
    if (inner.trim() !== "") return { outcome: null };
    const layout = splitBlockLines(block.source, block.attrs);
    const prefix = hasBlockPrefix(block.attrs)
      ? (layout.prefixes[1] ?? layout.prefixes[0] ?? "")
      : "";
    return { outcome: convert(prefix, prefix.length) };
  }
  return null;
}

export function finishRawBlock(
  doc: DocumentModel,
  blockId: string,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const index = next.blocks.findIndex((item) => item.id === blockId);
  if (index < 0) return null;
  let target = index + 1;
  while (target < next.blocks.length && next.blocks[target]!.type === "blank") {
    target += 1;
  }
  const following = next.blocks[target];
  if (following) {
    const caret = blockContentRange(following).contentStart;
    return {
      doc: next,
      selection: { blockId: following.id, anchor: caret, head: caret },
    };
  }
  const created = makeBlock("paragraph", "");
  next.blocks.push(created);
  return {
    doc: next,
    selection: { blockId: created.id, anchor: 0, head: 0 },
  };
}
