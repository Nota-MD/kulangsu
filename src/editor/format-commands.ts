import { cloneDocument } from "../model/document.ts";
import type { DocumentModel } from "../model/types.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import type { CommandOutcome } from "./block-commands.ts";

export const MARK_SHORTCUTS: Readonly<Record<string, [string, string]>> = {
  b: ["**", "**"],
  i: ["*", "*"],
  u: ["<u>", "</u>"],
  "`": ["`", "`"],
};

export function toggleInlineMark(
  doc: DocumentModel,
  blockId: string,
  from: number,
  to: number,
  open: string,
  close: string,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const block = next.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const source = block.source;
  const start = Math.max(0, Math.min(source.length, Math.min(from, to)));
  const end = Math.max(start, Math.min(source.length, Math.max(from, to)));
  const beforeOpen = source.slice(start - open.length, start);
  const afterClose = source.slice(end, end + close.length);
  if (
    start >= open.length &&
    end + close.length <= source.length &&
    beforeOpen === open &&
    afterClose === close &&
    (start > 0 || end < source.length)
  ) {
    const newSource =
      source.slice(0, start - open.length) +
      source.slice(start, end) +
      source.slice(end + close.length);
    const anchor = start - open.length;
    block.source = newSource;
    return {
      doc: next,
      selection: { blockId, anchor, head: anchor + (end - start) },
    };
  }
  if (start === end) {
    const insertion = `${open}${close}`;
    block.source = `${source.slice(0, start)}${insertion}${source.slice(end)}`;
    const caret = start + open.length;
    return {
      doc: next,
      selection: { blockId, anchor: caret, head: caret },
    };
  }
  const inner = source.slice(start, end);
  block.source = `${source.slice(0, start)}${open}${inner}${close}${source.slice(end)}`;
  return {
    doc: next,
    selection: {
      blockId,
      anchor: start + open.length,
      head: end + open.length,
    },
  };
}

export function wrapInlineLink(
  doc: DocumentModel,
  blockId: string,
  from: number,
  to: number,
  image = false,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const block = next.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const start = Math.max(0, Math.min(block.source.length, Math.min(from, to)));
  const end = Math.max(start, Math.min(block.source.length, Math.max(from, to)));
  const selected = block.source.slice(start, end);
  const prefix = image ? "![" : "[";
  const inserted = `${prefix}${selected}]()`;
  block.source = `${block.source.slice(0, start)}${inserted}${block.source.slice(end)}`;
  const insideBrackets = start + prefix.length;
  const insideParens = start + prefix.length + selected.length + 2;
  const caret = selected.length > 0 ? insideParens : insideBrackets;
  return {
    doc: next,
    selection: { blockId, anchor: caret, head: caret },
  };
}

export function wrapInlineSelection(
  doc: DocumentModel,
  blockId: string,
  from: number,
  to: number,
  open: string,
  close: string,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const block = next.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const start = Math.max(0, Math.min(block.source.length, Math.min(from, to)));
  const end = Math.max(start, Math.min(block.source.length, Math.max(from, to)));
  const inner = block.source.slice(start, end);
  block.source = `${block.source.slice(0, start)}${open}${inner}${close}${block.source.slice(end)}`;
  return {
    doc: next,
    selection: {
      blockId,
      anchor: start + open.length,
      head: start + open.length + inner.length,
    },
  };
}

const FORMAT_TYPES = new Set([
  "strong",
  "em",
  "strike",
  "highlight",
  "subscript",
  "superscript",
  "code",
  "link",
  "image",
]);

function flattenTokens(source: string, tokens: InlineToken[]): string {
  let output = "";
  for (const token of tokens) {
    if (token.type === "text") output += token.raw;
    else if (token.type === "escape") output += token.raw.slice(1);
    else if (token.type === "code") {
      const start = token.attrs.contentStart ?? token.start;
      const end = token.attrs.contentEnd ?? token.end;
      output += source.slice(start, end);
    } else if (token.type === "link") {
      const start = token.attrs.labelStart ?? token.start + 1;
      const end = token.attrs.labelEnd ?? token.end;
      output += token.children
        ? flattenTokens(source, token.children)
        : source.slice(start, end);
    } else if (token.type === "image") {
      output += token.children
        ? flattenTokens(source, token.children)
        : token.attrs.alt ?? "";
    } else if (token.children) {
      output += flattenTokens(source, token.children);
    } else if (token.attrs.contentStart !== undefined) {
      output += source.slice(
        token.attrs.contentStart,
        token.attrs.contentEnd ?? token.end,
      );
    } else {
      output += token.raw;
    }
  }
  return output;
}

export function clearInlineFormat(
  doc: DocumentModel,
  blockId: string,
  from: number,
  to: number,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const block = next.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  let start = Math.max(0, Math.min(block.source.length, Math.min(from, to)));
  let end = Math.max(start, Math.min(block.source.length, Math.max(from, to)));
  if (start === end) {
    const tokens = lexInline(block.source);
    const found = tokens.find(
      (token) =>
        FORMAT_TYPES.has(token.type) &&
        token.start <= start &&
        start <= token.end,
    );
    if (!found) return null;
    start = found.start;
    end = found.end;
  }
  const innerTokens = lexInline(block.source, start, end);
  const plain = flattenTokens(block.source, innerTokens);
  if (plain === block.source.slice(start, end)) return null;
  block.source = `${block.source.slice(0, start)}${plain}${block.source.slice(end)}`;
  return {
    doc: next,
    selection: { blockId, anchor: start, head: start + plain.length },
  };
}
