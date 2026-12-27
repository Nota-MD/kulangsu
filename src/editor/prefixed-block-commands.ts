import { makeBlock } from "../model/document.ts";
import { splitLinePrefix } from "../model/prefix.ts";
import type { BlockNode, DocumentModel } from "../model/types.ts";
import type { CommandOutcome } from "./block-commands.ts";

function keptAttrs(attrs: BlockNode["attrs"]): Partial<BlockNode["attrs"]> {
  const kept: Partial<BlockNode["attrs"]> = {};
  if (attrs.listHostId !== undefined) kept.listHostId = attrs.listHostId;
  if (attrs.listIndent !== undefined) kept.listIndent = attrs.listIndent;
  if (attrs.quoteDepth !== undefined) kept.quoteDepth = attrs.quoteDepth;
  return kept;
}

function replaceRange(
  doc: DocumentModel,
  index: number,
  blocks: BlockNode[],
): void {
  doc.blocks.splice(index, 1, ...blocks);
}

export function splitPrefixedParagraph(
  doc: DocumentModel,
  index: number,
  block: BlockNode,
  rawOffset: number,
): CommandOutcome {
  const source = block.source;
  const offset = Math.max(0, Math.min(source.length, rawOffset));
  const lineStart = source.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
  const lineEndRaw = source.indexOf("\n", offset);
  const lineEnd = lineEndRaw < 0 ? source.length : lineEndRaw;
  const rawLine = source.slice(lineStart, lineEnd);
  const linePrefix = splitLinePrefix(rawLine, block.attrs).prefix;
  const contentStart = lineStart + linePrefix.length;
  const at = Math.max(offset, contentStart);
  const cut = Math.min(at, lineEnd);
  const before = source.slice(0, cut);
  const afterInLine = source.slice(cut, lineEnd);
  const rest = source.slice(lineEnd);
  let secondSource: string;
  if (afterInLine === "" && rest.startsWith("\n")) {
    secondSource = rest.slice(1);
  } else {
    secondSource = `${linePrefix}${afterInLine}${rest}`;
  }
  if (secondSource === "" && linePrefix) secondSource = linePrefix;
  const kept = keptAttrs(block.attrs);
  block.source = before;
  const blank = makeBlock("blank", "", kept);
  const second = makeBlock("paragraph", secondSource, { ...block.attrs });
  replaceRange(doc, index, [block, blank, second]);
  const firstLine = secondSource.split("\n", 1)[0] ?? "";
  const caret = splitLinePrefix(firstLine, block.attrs).prefix.length;
  return {
    doc,
    selection: { blockId: second.id, anchor: caret, head: caret },
  };
}

export function prefixedBlock(block: BlockNode): boolean {
  return block.attrs.listHostId !== undefined ||
    Number(block.attrs.listIndent ?? 0) > 0 ||
    Number(block.attrs.quoteDepth ?? 0) > 0;
}

