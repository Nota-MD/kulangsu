import { cloneDocument, makeBlock } from "../model/document.ts";
import { splitLinePrefix } from "../model/prefix.ts";
import {
  prefixedBlock, splitPrefixedParagraph,
} from "./prefixed-block-commands.ts";
import {
  blockContentRange,
  fenceHeaderParts,
  headingMarker,
  listMarkerInfo,
  quoteMarker,
} from "../model/markers.ts";
import { parseDocument } from "../parse/block-parser.ts";
import {
  blockEnterSpecialOutcome, isPendingHeadingInputSource, removePendingHeadingPrefix,
} from "./pending-heading.ts";
import type {
  BlockNode,
  DocumentModel,
  SourceSelection,
} from "../model/types.ts";
export { verticalNavigation } from "./navigation-commands.ts";
export interface CommandOutcome {
  doc: DocumentModel;
  selection: SourceSelection;
}
function replaceBlock(doc: DocumentModel, index: number, blocks: BlockNode[]): void {
  doc.blocks.splice(index, 1, ...blocks);
}
function insertAfterBlock(doc: DocumentModel, index: number, block: BlockNode): void {
  const next = doc.blocks[index + 1];
  if (next && next.type === "blank") doc.blocks.splice(index + 1, 1, block);
  else doc.blocks.splice(index + 1, 0, block);
}
function blockStartOffsets(doc: DocumentModel): number[] {
  const starts: number[] = [];
  let offset = 0;
  for (const block of doc.blocks) {
    starts.push(offset);
    offset += block.source.length + 1;
  }
  return starts;
}
function containerAttrs(attrs: BlockNode["attrs"]): Partial<BlockNode["attrs"]> {
  const kept: Partial<BlockNode["attrs"]> = {};
  if (attrs.listHostId !== undefined) kept.listHostId = attrs.listHostId;
  if (attrs.listIndent !== undefined) kept.listIndent = attrs.listIndent;
  if (attrs.quoteDepth !== undefined) kept.quoteDepth = attrs.quoteDepth;
  return kept;
}
export function replaceBlockSource(
  doc: DocumentModel,
  blockId: string,
  newSource: string,
  caret: number,
  options: { keepType?: boolean; pendingHeading?: boolean } = {},
): CommandOutcome {
  const next = cloneDocument(doc);
  const index = next.blocks.findIndex((block) => block.id === blockId);
  if (index < 0) {
    return {
      doc: next,
      selection: { blockId, anchor: caret, head: caret },
    };
  }
  const current = next.blocks[index]!;
  if (options.keepType) {
    current.source = newSource;
    const offset = Math.max(0, Math.min(newSource.length, caret));
    return {
      doc: next,
      selection: { blockId, anchor: offset, head: offset },
    };
  }
  const parsed = parseDocument(newSource);
  const kept = containerAttrs(current.attrs);
  if (parsed.blocks.length === 1) {
    const only = parsed.blocks[0]!;
    if (
      current.type === "paragraph" && only.type === "heading" &&
      options.pendingHeading && isPendingHeadingInputSource(newSource)
    ) {
      current.source = newSource;
      const offset = Math.max(0, Math.min(newSource.length, caret));
      return { doc: next, selection: { blockId, anchor: offset, head: offset } };
    }
    current.type = only.type;
    current.source = only.source;
    current.attrs = { ...only.attrs, ...kept };
    const offset = Math.max(0, Math.min(newSource.length, caret));
    return {
      doc: next,
      selection: { blockId, anchor: offset, head: offset },
    };
  }
  if (Object.keys(kept).length > 0) {
    for (const child of parsed.blocks) {
      child.attrs = { ...child.attrs, ...kept };
    }
  }
  replaceBlock(next, index, parsed.blocks);
  const starts = blockStartOffsets(next);
  const base = starts[index] ?? 0;
  const target = base + Math.max(0, caret);
  let targetIndex = index;
  for (let cursor = index; cursor < next.blocks.length; cursor += 1) {
    const block = next.blocks[cursor]!;
    const start = starts[cursor]!;
    const end = start + block.source.length;
    if (target >= start && target <= end) {
      targetIndex = cursor;
      break;
    }
    targetIndex = cursor;
  }
  const block = next.blocks[targetIndex]!;
  const local = Math.max(
    0,
    Math.min(block.source.length, target - (starts[targetIndex] ?? 0)),
  );
  return {
    doc: next,
    selection: { blockId: block.id, anchor: local, head: local },
  };
}
function nextListPrefix(info: ReturnType<typeof listMarkerInfo>): string {
  if (!info) return "- ";
  const indent = " ".repeat(info.indent);
  let marker = info.marker;
  if (info.ordered) {
    const number = (info.number ?? 1) + 1;
    const delimiter = info.marker.endsWith(")") ? ")" : ".";
    marker = `${number}${delimiter}`;
  }
  const task = info.task ? "[ ] " : "";
  return `${indent}${marker} ${task}`;
}
function splitParagraph(doc: DocumentModel, index: number, block: BlockNode, offset: number): CommandOutcome {
  let before = block.source.slice(0, offset), after = block.source.slice(offset);
  if (after.startsWith("\n")) after = after.slice(1); else if (before.endsWith("\n")) before = before.slice(0, -1);
  const first: BlockNode = {
    ...block,
    source: before,
    attrs: { ...block.attrs },
  };
  const blank = makeBlock("blank", "");
  const second = makeBlock("paragraph", after);
  replaceBlock(doc, index, [first, blank, second]);
  return {
    doc,
    selection: { blockId: second.id, anchor: 0, head: 0 },
  };
}
export function splitBlockOnEnter(
  doc: DocumentModel,
  blockId: string,
  rawOffset: number,
): CommandOutcome {
  const next = cloneDocument(doc);
  const index = next.blocks.findIndex((block) => block.id === blockId);
  if (index < 0) {
    return {
      doc: next,
      selection: { blockId, anchor: rawOffset, head: rawOffset },
    };
  }
  const block = next.blocks[index]!;
  const offset = Math.max(0, Math.min(block.source.length, rawOffset));
  if (
    block.type === "code" ||
    block.type === "math" ||
    block.type === "frontMatter" ||
    block.type === "html"
  ) {
    if (block.type === "code" && !fenceHeaderParts(block.source)) {
      const source = block.source;
      const lineStart = source.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
      const rawBefore = source.slice(lineStart, offset);
      const parts = splitLinePrefix(rawBefore, block.attrs);
      const linePrefix = parts.prefix;
      const before = parts.content;
      const rest = source.slice(offset);
      const leading = /^[ \t]*/.exec(before)?.[0] ?? "";
      const trimmed = before.trimEnd();
      const baseIndent = before.trim() === "" ? "" : leading;
      const opens = /[\[{(:>]\s*$/.test(trimmed) ||
        /(?:->|=>)\s*$/.test(trimmed);
      const indent = opens ? `${baseIndent}\t` : baseIndent;
      const closing = /^[ \t]*[\])}]/.exec(rest);
      if (opens && closing) {
        const closingIndent = `${linePrefix}${baseIndent}`;
        const inserted = `\n${linePrefix}${indent}\n${closingIndent}`;
        block.source =
          `${source.slice(0, offset)}${inserted}${source.slice(offset)}`;
        return {
          doc: next,
          selection: {
            blockId,
            anchor: offset + 1 + linePrefix.length + indent.length,
            head: offset + 1 + linePrefix.length + indent.length,
          },
        };
      }
      const inserted = `\n${linePrefix}${indent}`;
      block.source =
        `${source.slice(0, offset)}${inserted}${source.slice(offset)}`;
      return {
        doc: next,
        selection: {
          blockId,
          anchor: offset + inserted.length,
          head: offset + inserted.length,
        },
      };
    }
    block.source = `${block.source.slice(0, offset)}\n${block.source.slice(offset)}`;
    return {
      doc: next,
      selection: { blockId, anchor: offset + 1, head: offset + 1 },
    };
  }
  const special = blockEnterSpecialOutcome(next, index, block, offset);
  if (special) return special;
  if (block.type === "listItem") {
    const info = listMarkerInfo(block.source);
    if (!info) return splitParagraph(next, index, block, offset);
    const contentBefore = block.source.slice(info.contentStart, offset);
    const contentAfter = block.source.slice(offset);
    if (contentBefore.trim() === "" && contentAfter.trim() === "") {
      block.type = "paragraph";
      block.source = "";
      block.attrs = {};
      return {
        doc: next,
        selection: { blockId, anchor: 0, head: 0 },
      };
    }
    const splitPos = Math.max(offset, info.contentStart);
    let before = block.source.slice(0, splitPos), after = block.source.slice(splitPos);
    if (after.startsWith("\n")) after = after.slice(1); else if (before.endsWith("\n")) before = before.slice(0, -1);
    block.source = before;
    const prefix = nextListPrefix(info);
    const second = makeBlock("listItem", `${prefix}${after}`, {
      ...block.attrs,
    });
    insertAfterBlock(next, index, second);
    return {
      doc: next,
      selection: {
        blockId: second.id,
        anchor: prefix.length,
        head: prefix.length,
      },
    };
  }
  if (block.type === "heading") {
    const firstLine = block.source.split("\n", 1)[0] ?? "";
    const lineParts = splitLinePrefix(firstLine, block.attrs);
    const containerPrefix = lineParts.prefix;
    const marker = headingMarker(lineParts.content);
    const prefixLength = containerPrefix.length + (marker?.length ?? 0);
    if (offset === 0 && containerPrefix === "") {
      block.type = "paragraph";
      block.source = block.source.slice(prefixLength);
      block.attrs = {};
      return {
        doc: next,
        selection: { blockId, anchor: 0, head: 0 },
      };
    }
    const splitOffset = Math.max(offset, prefixLength);
    const after = block.source.slice(splitOffset);
    block.source = block.source.slice(0, splitOffset);
    const secondSource = `${containerPrefix}${after}`;
    const second = makeBlock(
      "paragraph",
      secondSource,
      containerPrefix ? { ...block.attrs } : {},
    );
    insertAfterBlock(next, index, second);
    return {
      doc: next,
      selection: {
        blockId: second.id,
        anchor: containerPrefix.length,
        head: containerPrefix.length,
      },
    };
  }
  if (block.type === "quote") {
    const marker = quoteMarker(block.source);
    const prefix = block.source.slice(0, marker?.length ?? 0);
    const content = block.source.slice(marker?.length ?? 0);
    if (content.trim() === "") {
      if (block.attrs.listHostId !== undefined) {
        const containerPrefix = splitLinePrefix(block.source, {
          listIndent: block.attrs.listIndent,
        }).prefix;
        const kept = containerAttrs(block.attrs);
        delete kept.quoteDepth;
        block.type = "paragraph";
        block.source = containerPrefix;
        block.attrs = kept;
        return {
          doc: next,
          selection: {
            blockId,
            anchor: containerPrefix.length,
            head: containerPrefix.length,
          },
        };
      }
      block.type = "paragraph";
      block.source = "";
      block.attrs = {};
      return {
        doc: next,
        selection: { blockId, anchor: 0, head: 0 },
      };
    }
    const contentOffset = Math.max(0, offset - prefix.length);
    const before = content.slice(0, contentOffset);
    const after = content.slice(contentOffset);
    block.source = `${prefix}${before}`;
    const second = makeBlock("quote", `${prefix}${after}`, {
      ...block.attrs,
      depth: marker?.depth ?? 1,
    });
    insertAfterBlock(next, index, second);
    return {
      doc: next,
      selection: {
        blockId: second.id,
        anchor: prefix.length,
        head: prefix.length,
      },
    };
  }
  if (block.type === "hr") {
    const marker = block.source.trim();
    if (
      marker === "---" && index === 0 &&
      !next.blocks.some((item) => item.type === "frontMatter")
    ) {
      block.type = "frontMatter";
      block.source = "---\n\n---";
      block.attrs = {};
      return {
        doc: next,
        selection: { blockId, anchor: 4, head: 4 },
      };
    }
    const second = makeBlock("paragraph", "");
    insertAfterBlock(next, index, second);
    return {
      doc: next,
      selection: { blockId: second.id, anchor: 0, head: 0 },
    };
  }
  if (block.type === "paragraph" && prefixedBlock(block)) {
    return splitPrefixedParagraph(next, index, block, offset);
  }
  return splitParagraph(next, index, block, offset);
}
export function insertSoftBreak(
  doc: DocumentModel,
  blockId: string,
  from: number,
  to: number,
): CommandOutcome {
  const next = cloneDocument(doc);
  const block = next.blocks.find((item) => item.id === blockId);
  if (!block) {
    return { doc: next, selection: { blockId, anchor: from, head: from } };
  }
  const start = Math.max(0, Math.min(block.source.length, Math.min(from, to)));
  const end = Math.max(start, Math.min(block.source.length, Math.max(from, to)));
  block.source = `${block.source.slice(0, start)}\n${block.source.slice(end)}`;
  const caret = start + 1;
  return { doc: next, selection: { blockId, anchor: caret, head: caret } };
}

export function backspaceAtBoundary(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const index = next.blocks.findIndex((block) => block.id === blockId);
  if (index < 0) return null;
  const block = next.blocks[index]!;
  const pendingRemoval = removePendingHeadingPrefix(next, block, offset);
  if (pendingRemoval) return pendingRemoval;
  if (block.type === "listItem") {
    const info = listMarkerInfo(block.source);
    if (!info || offset > info.contentStart) return null;
    if (info.indent >= 2) {
      const indent = " ".repeat(info.indent - 2);
      block.source = `${indent}${block.source.slice(info.indent)}`;
      block.attrs = { ...block.attrs, indent: info.indent - 2 };
      const caret = Math.max(0, offset - 2);
      return {
        doc: next,
        selection: { blockId, anchor: caret, head: caret },
      };
    }
    block.type = "paragraph";
    block.source = block.source.slice(info.contentStart);
    block.attrs = {};
    return {
      doc: next,
      selection: { blockId, anchor: 0, head: 0 },
    };
  }
  if (block.type === "paragraph" && prefixedBlock(block)) {
    const firstLine = block.source.split("\n", 1)[0] ?? "";
    const prefixLength = splitLinePrefix(firstLine, block.attrs).prefix.length;
    if (prefixLength > 0 && offset <= prefixLength) {
      if (block.source.trim() === "") {
        next.blocks.splice(index, 1);
        if (next.blocks.length === 0) next.blocks.push(makeBlock("paragraph", ""));
        const target = next.blocks[Math.min(index, next.blocks.length - 1)]!;
        const caret = target.source.length;
        return {
          doc: next,
          selection: { blockId: target.id, anchor: caret, head: caret },
        };
      }
      const lines = block.source.split("\n").map((line) =>
        splitLinePrefix(line, block.attrs).content,
      );
      const source = lines.join("\n");
      block.source = source;
      block.attrs = {};
      const caret = Math.max(0, offset - prefixLength);
      return {
        doc: next,
        selection: { blockId, anchor: caret, head: caret },
      };
    }
  }
  if (block.type === "heading") {
    const firstLine = block.source.split("\n", 1)[0] ?? "";
    const lineParts = splitLinePrefix(firstLine, block.attrs);
    const marker = headingMarker(lineParts.content);
    const length = lineParts.prefix.length + (marker?.length ?? 0);
    if (offset > length) return null;
    if (lineParts.prefix && block.attrs.listHostId !== undefined) {
      const lines = block.source.split("\n").map((line) =>
        splitLinePrefix(line, block.attrs).content,
      );
      const source = lines.join("\n").replace(/^#{1,6}(?:[ \t]+|$)/, "");
      block.type = "paragraph";
      block.source = `${splitLinePrefix(block.source, { listIndent: block.attrs.listIndent }).prefix}${source}`;
      const kept = containerAttrs(block.attrs);
      delete kept.quoteDepth;
      block.attrs = kept;
      const caret = splitLinePrefix(block.source, block.attrs).prefix.length;
      return {
        doc: next,
        selection: { blockId, anchor: caret, head: caret },
      };
    }
    block.type = "paragraph";
    block.source = block.source.slice(length);
    block.attrs = {};
    return {
      doc: next,
      selection: { blockId, anchor: 0, head: 0 },
    };
  }
  if (block.type === "quote") {
    const marker = quoteMarker(block.source);
    const length = marker?.length ?? 0;
    if (offset > length) return null;
    if (block.attrs.listHostId !== undefined) {
      const listPrefix = splitLinePrefix(block.source, {
        listIndent: block.attrs.listIndent,
      }).prefix;
      const content = block.source.slice(length);
      const kept = containerAttrs(block.attrs);
      delete kept.quoteDepth;
      block.type = "paragraph";
      block.source = `${listPrefix}${content}`;
      block.attrs = kept;
      const caret = listPrefix.length;
      return {
        doc: next,
        selection: { blockId, anchor: caret, head: caret },
      };
    }
    block.type = "paragraph";
    block.source = block.source.slice(length);
    block.attrs = {};
    return {
      doc: next,
      selection: { blockId, anchor: 0, head: 0 },
    };
  }
  if (offset !== 0 || index === 0) return null;
  const previousIndex = index - 1;
  const previous = next.blocks[previousIndex];
  if (!previous) return null;
  if (previous.type === "blank") {
    const before = next.blocks[previousIndex - 1];
    if (before && before.type === "paragraph" && block.type === "paragraph") {
      const caret = before.source.length + 1;
      before.source = `${before.source}\n${block.source}`;
      next.blocks.splice(previousIndex, 2);
      return {
        doc: next,
        selection: { blockId: before.id, anchor: caret, head: caret },
      };
    }
    next.blocks.splice(previousIndex, 1);
    return {
      doc: next,
      selection: { blockId: block.id, anchor: 0, head: 0 },
    };
  }
  if (previous.type === "hr") {
    next.blocks.splice(index, 1);
    const caret = previous.source.length;
    return {
      doc: next,
      selection: { blockId: previous.id, anchor: caret, head: caret },
    };
  }
  const caret = previous.source.length;
  previous.source = `${previous.source}${block.source}`;
  next.blocks.splice(index, 1);
  return {
    doc: next,
    selection: { blockId: previous.id, anchor: caret, head: caret },
  };
}

export function codeFenceInsertion(
  source: string,
  from: number,
  text: string,
): string {
  if (!text || text.endsWith("\n")) return text;
  const lineStart = source.lastIndexOf("\n", Math.max(0, from - 1)) + 1;
  if (lineStart <= 0 || lineStart !== from) return text;
  const rest = source.slice(from).split("\n", 1)[0] ?? "";
  if (/^ {0,3}(`{3,}|~{3,}|\$\$)[ \t]*$/.test(rest)) {
    return `${text}\n`;
  }
  return text;
}

export function toggleTask(
  doc: DocumentModel,
  blockId: string,
  selection: SourceSelection,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const block = next.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "listItem") return null;
  const info = listMarkerInfo(block.source);
  if (!info?.task) return null;
  const markerStart = info.indent + info.marker.length;
  const rest = block.source.slice(markerStart);
  const match = /^([ \t]+)\[([ xX])\]/.exec(rest);
  if (!match) return null;
  const checked = !info.checked;
  const boxStart = markerStart + match[1]!.length;
  block.source = `${block.source.slice(0, boxStart)}[${checked ? "x" : " "}]${block.source.slice(boxStart + 3)}`;
  block.attrs = { ...block.attrs, checked };
  return { doc: next, selection };
}

export function indentListItem(
  doc: DocumentModel,
  blockId: string,
  delta: number,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const index = next.blocks.findIndex((block) => block.id === blockId);
  if (index < 0) return null;
  const block = next.blocks[index]!;
  if (block.type !== "listItem") return null;
  const info = listMarkerInfo(block.source);
  if (!info) return null;
  const indent = Math.max(0, info.indent + delta * 2);
  block.source = `${" ".repeat(indent)}${block.source.slice(info.indent)}`;
  block.attrs = { ...block.attrs, indent };
  const range = blockContentRange(block);
  return {
    doc: next,
    selection: {
      blockId,
      anchor: Math.min(range.contentStart, block.source.length),
      head: Math.min(range.contentStart, block.source.length),
    },
  };
}
