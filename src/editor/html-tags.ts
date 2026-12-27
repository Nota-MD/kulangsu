import { cloneDocument } from "../model/document.ts";
import type { DocumentModel } from "../model/types.ts";
import { lexInline } from "../parse/inline-lexer.ts";
import type { CommandOutcome } from "./block-commands.ts";

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);
const TEXT_BLOCKS = new Set(["paragraph", "heading", "listItem", "quote"]);

function completionOutcome(
  doc: DocumentModel,
  blockId: string,
  source: string,
  caret: number,
): CommandOutcome {
  const next = cloneDocument(doc);
  const block = next.blocks.find((item) => item.id === blockId)!;
  block.source = source;
  return {
    doc: next,
    selection: { blockId, anchor: caret, head: caret },
  };
}

export function htmlTagCompletionOutcome(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  typed: string,
): CommandOutcome | null {
  if (typed !== ">" && typed !== "/") return null;
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || !TEXT_BLOCKS.has(block.type)) return null;
  const source = block.source;
  if (offset < 0 || offset > source.length) return null;
  const tokens = lexInline(source);
  for (const token of tokens) {
    if (token.start >= offset || token.end < offset) continue;
    if (
      token.type === "code" || token.type === "inlineMath" ||
      token.type === "html" || token.type === "autolink"
    ) {
      return null;
    }
  }
  const before = source.slice(0, offset);
  if (typed === ">") {
    const closing = /<\/([A-Za-z][A-Za-z0-9:-]*)\s*$/.exec(before);
    if (closing) {
      const closer = `</${closing[1]}>`;
      const suffix = source.slice(offset);
      if (suffix.toLowerCase().startsWith(closer.toLowerCase())) {
        const next = `${before}>${suffix.slice(closer.length)}`;
        return completionOutcome(doc, blockId, next, offset + 1);
      }
    }
  }
  const lineStart = source.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
  const segment = source.slice(lineStart, offset);
  const open = segment.lastIndexOf("<");
  if (open < 0) return null;
  if (open > 0 && segment[open - 1] === "\\") return null;
  const tagText = segment.slice(open + 1);
  if (!tagText || /^[\/!?]/.test(tagText)) return null;
  const match = /^([A-Za-z][A-Za-z0-9:-]*)([\s\S]*)$/.exec(tagText);
  if (!match) return null;
  const tag = match[1]!;
  const attrs = match[2] ?? "";
  if (attrs.includes("<") || attrs.includes(">")) return null;
  if (typed === "/") {
    if (/\s/.test(attrs)) return null;
    const next = `${source.slice(0, offset)}/>${source.slice(offset)}`;
    return completionOutcome(doc, blockId, next, offset + 2);
  }
  const suffix = source.slice(offset);
  if (suffix.startsWith(">")) {
    return completionOutcome(doc, blockId, source, offset + 1);
  }
  if (VOID_TAGS.has(tag.toLowerCase())) return null;
  const closer = `</${tag}>`;
  if (suffix.toLowerCase().startsWith(closer.toLowerCase())) {
    const next = `${before}>${suffix}`;
    return completionOutcome(doc, blockId, next, offset + 1);
  }
  const next = `${before}>${closer}${suffix}`;
  return completionOutcome(doc, blockId, next, offset + 1);
}
