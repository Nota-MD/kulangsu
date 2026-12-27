import { cloneDocument } from "../model/document.ts";
import {
  headingMarker,
  listInfoForBlock,
  quoteMarker,
} from "../model/markers.ts";
import type { DocumentModel } from "../model/types.ts";
import { parseDocument } from "../parse/block-parser.ts";
import {
  replaceBlockSource,
  type CommandOutcome,
} from "./block-commands.ts";
import { createTableFromHeader } from "./table-commands.ts";
import { markdownStyle } from "./markdown-style.ts";

function clampOffset(source: string, offset: number): number {
  return Math.max(0, Math.min(source.length, offset));
}

export function setHeadingLevel(
  doc: DocumentModel,
  blockId: string,
  level: number,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const target = Math.max(0, Math.min(6, Math.floor(level)));
  if (target === 0) {
    if (block.type !== "heading") return null;
    const marker = headingMarker(block.source);
    const prefix = marker?.length ?? 0;
    const content = block.source.slice(prefix);
    const next = cloneDocument(doc);
    const current = next.blocks.find((item) => item.id === blockId)!;
    current.type = "paragraph";
    current.attrs = {};
    current.source = content;
    const caret = clampOffset(content, offset - prefix);
    return { doc: next, selection: { blockId, anchor: caret, head: caret } };
  }
  if (block.type === "heading") {
    const marker = headingMarker(block.source);
    const prefix = marker?.length ?? 0;
    const content = block.source.slice(prefix);
    const nextPrefix = `${"#".repeat(target)} `;
    const newSource = `${nextPrefix}${content}`;
    const caret = clampOffset(
      newSource,
      offset - prefix < 0 ? nextPrefix.length : offset - prefix + nextPrefix.length,
    );
    return replaceBlockSource(doc, blockId, newSource, caret);
  }
  if (block.type !== "paragraph" && block.type !== "blank") return null;
  if (block.source.includes("\n")) return null;
  if (markdownStyle().heading === "setext" && target <= 2 && block.source.trim()) {
    const underline = target === 1 ? "===" : "---";
    const newSource = `${block.source}\n${underline}`;
    const caret = clampOffset(block.source, offset);
    return replaceBlockSource(doc, blockId, newSource, caret);
  }
  const nextPrefix = `${"#".repeat(target)} `;
  const newSource = `${nextPrefix}${block.source}`;
  const caret = clampOffset(newSource, offset + nextPrefix.length);
  return replaceBlockSource(doc, blockId, newSource, caret);
}

export function increaseHeadingLevel(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  if (block.type === "heading") {
    const current = Number(block.attrs.level ?? 1);
    if (current <= 1) return null;
    return setHeadingLevel(doc, blockId, current - 1, offset);
  }
  if (block.type === "paragraph" || block.type === "blank") {
    return setHeadingLevel(doc, blockId, 6, offset);
  }
  return null;
}

export function decreaseHeadingLevel(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "heading") return null;
  const current = Number(block.attrs.level ?? 1);
  if (current >= 6) return setHeadingLevel(doc, blockId, 0, offset);
  return setHeadingLevel(doc, blockId, current + 1, offset);
}

export function toggleFenceBlock(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  kind: "code" | "math",
  language = "",
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const marker = kind === "math" ? "$$" : "```";
  if (block.type === kind) {
    const lines = block.source.split("\n");
    let content = block.source;
    if (kind === "math") {
      if (lines.length >= 2 && lines[0]!.trim() === "$$") {
        const closing = lines[lines.length - 1]!.trim() === "$$";
        content = lines.slice(1, closing ? -1 : undefined).join("\n");
      }
    } else {
      const open = lines[0] ?? "";
      const match = /^ {0,3}(`{3,}|~{3,})/.exec(open);
      if (match && lines.length >= 2) {
        const closing = new RegExp(`^ {0,3}${match[1]![0]}{${match[1]!.length},}[ \\t]*$`);
        const closed = closing.test(lines[lines.length - 1]!);
        content = lines.slice(1, closed ? -1 : undefined).join("\n");
      }
    }
    const parsed = parseDocument(content);
    if (parsed.blocks.length === 1) {
      const only = parsed.blocks[0]!;
      const caret = clampOffset(content, offset);
      const next = cloneDocument(doc);
      const target = next.blocks.find((item) => item.id === blockId)!;
      target.type = only.type;
      target.source = only.source;
      target.attrs = only.attrs;
      return { doc: next, selection: { blockId, anchor: caret, head: caret } };
    }
    return replaceBlockSource(doc, blockId, content, clampOffset(content, offset));
  }
  if (block.type !== "paragraph" && block.type !== "blank") return null;
  const content = block.source;
  const open = kind === "code" ? `\`\`\`${language.trim()}` : "$$";
  const nextSource =
    content.length === 0
      ? `${open}\n${marker}`
      : `${open}\n${content}\n${marker}`;
  const caret = open.length + 1 + (content.length === 0 ? 0 : clampOffset(content, offset));
  return replaceBlockSource(doc, blockId, nextSource, caret);
}

export function toggleQuoteBlock(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  if (block.type === "quote") {
    const marker = quoteMarker(block.source);
    const prefix = marker?.length ?? 0;
    const content = block.source.slice(prefix);
    return replaceBlockSource(doc, blockId, content, clampOffset(content, offset - prefix));
  }
  if (block.type !== "paragraph" && block.type !== "blank") return null;
  const lines = block.source.split("\n");
  const quoted = lines.map((line) => (line ? `> ${line}` : ">")).join("\n");
  const caret = lines[0] && offset > 0 ? offset + 2 : 2;
  return replaceBlockSource(doc, blockId, quoted, clampOffset(quoted, caret));
}

export function toggleListBlock(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  ordered: boolean,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  if (block.type === "listItem") {
    const info = listInfoForBlock(block.source);
    if (!info) return null;
    if (info.ordered === ordered) {
      const content = block.source.slice(info.prefixLength);
      const next = cloneDocument(doc);
      const current = next.blocks.find((item) => item.id === blockId)!;
      current.type = "paragraph";
      current.attrs = {};
      current.source = content;
      const caret = clampOffset(content, offset - info.prefixLength);
      return { doc: next, selection: { blockId, anchor: caret, head: caret } };
    }
    const listMarker = ordered ? `1${markdownStyle().ordered} ` : `${markdownStyle().bullet} `;
    const prefix = `${" ".repeat(info.indent)}${listMarker}${info.task ? "[ ] " : ""}`;
    const body = block.source.slice(info.prefixLength);
    const nextSource = `${prefix}${body}`;
    const caret = clampOffset(
      nextSource,
      offset < info.prefixLength ? prefix.length : offset - info.prefixLength + prefix.length,
    );
    return replaceBlockSource(doc, blockId, nextSource, caret);
  }
  if (block.type !== "paragraph" && block.type !== "blank") return null;
  const prefix = ordered
    ? `1${markdownStyle().ordered} `
    : `${markdownStyle().bullet} `;
  const nextSource = `${prefix}${block.source}`;
  return replaceBlockSource(doc, blockId, nextSource, clampOffset(nextSource, offset + prefix.length));
}

export function buildTableShortcutSource(source: string): string {
  const trimmed = source.trim();
  if (trimmed === "") {
    return "|  |  |\n| --- | --- |\n|  |  |";
  }
  if (trimmed.includes("\n")) return "|  |  |\n| --- | --- |\n|  |  |";
  return `| ${trimmed} |  |\n| --- | --- |\n|  |  |`;
}

export function lineSelection(
  source: string,
  offset: number,
): { anchor: number; head: number } {
  const clamped = clampOffset(source, offset);
  let start = clamped === 0
    ? 0
    : source.lastIndexOf("\n", clamped - 1) + 1;
  let end = source.indexOf("\n", clamped);
  if (end < 0) end = source.length;
  if (start === end && source.length > 0) {
    start = 0;
    end = source.length;
  }
  return { anchor: start, head: end };
}

export function toggleTableBlock(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  void offset;
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type === "table") return null;
  if (block.type === "paragraph" || block.type === "blank") {
    const table = createTableFromHeader(doc, blockId, block.source);
    if (table) return table;
    const source = buildTableShortcutSource(block.source);
    const caret = Math.min(source.length, 2);
    return replaceBlockSource(doc, blockId, source, caret);
  }
  return null;
}

export function toggleTaskBlock(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "listItem") return null;
  const info = listInfoForBlock(block.source);
  if (!info) return null;
  if (info.task) {
    const prefix = block.source.slice(0, info.prefixLength);
    const taskAt = prefix.search(/\[[ xX]\][ \t]*$/);
    if (taskAt < 0) return null;
    const nextSource = `${block.source.slice(0, taskAt)}${block.source.slice(info.prefixLength)}`;
    return replaceBlockSource(doc, blockId, nextSource, Math.min(offset, nextSource.length));
  }
  const markerEnd = block.source.indexOf(info.marker) + info.marker.length;
  const hasSpace = block.source[markerEnd] === " " || block.source[markerEnd] === "\t";
  const insertAt = markerEnd + (hasSpace ? 1 : 0);
  const nextSource = `${block.source.slice(0, insertAt)}[ ] ${block.source.slice(insertAt)}`;
  return replaceBlockSource(doc, blockId, nextSource, offset + 4);
}
