import { cloneDocument, serializeDocument } from "../model/document.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { isRawBlockType } from "../model/block-types.ts";
import { lexInline } from "../parse/inline-lexer.ts";
import { parseTableBlock } from "../parse/table.ts";
import { convertPaste } from "../parse/html-paste.ts";
import {
  backspaceAtBoundary,
  indentListItem,
  replaceBlockSource,
  splitBlockOnEnter,
  type CommandOutcome,
} from "./block-commands.ts";
import {
  clearInlineFormat, toggleInlineMark, wrapInlineLink,
} from "./format-commands.ts";
import {
  setHeadingLevel, toggleFenceBlock, toggleListBlock, toggleQuoteBlock,
  toggleTableBlock, toggleTaskBlock,
} from "./paragraph-commands.ts";
import {
  deleteWordCommand, selectLineCommand, selectSentenceCommand,
  selectWordCommand,
} from "./selection-commands.ts";
import {
  copyTableSource, formatTableOutcome, insertFootnoteOutcome,
  moveLinesCommand, removeLinkCommand, toggleAlertBlock,
  toggleTableRowHeadersOutcome, wrapInlineMarkup,
} from "./extra-commands.ts";
import {
  removeImageSourceOutcome, setImageSourceOutcome, setImageSyntaxOutcome,
  setImageZoomOutcome, type ImageCommandPayload,
} from "./image-commands.ts";
import {
  addTableColumn, deleteTableColumn, deleteTableRow, insertTableRow,
  moveTableColumn, moveTableRow, resizeTable, setTableColumnAlignment,
} from "./table-commands.ts";
import { autoIndentCode } from "./code-commands.ts";
import {
  findNextMatch, replaceAllOutcome, replaceNextOutcome,
  selectionForMatch,
} from "./find-commands.ts";
import type { SearchOptions } from "../text/search.ts";

export interface CommandDispatchContext {
  doc: DocumentModel;
  selection: SourceSelection;
  undo(): boolean;
  redo(): boolean;
  focus(): void;
  setMarkdown(markdown: string): void;
  apply(outcome: CommandOutcome): void;
  select(selection: SourceSelection): void;
}

interface FindPayload {
  query?: unknown;
  replacement?: unknown;
  options?: unknown;
}

export function dispatchEditorCommand(
  name: string,
  payload_: unknown,
  context: CommandDispatchContext,
): boolean {
  if (name === "undo") return context.undo();
  if (name === "redo") return context.redo();
  if (name === "focus") {
    context.focus();
    return true;
  }
  if (name === "setMarkdown" && typeof payload_ === "string") {
    context.setMarkdown(payload_);
    return true;
  }
  if (name === "frontMatter") {
    const payload = (payload_ ?? {}) as { frontMatter?: unknown };
    if (typeof payload.frontMatter !== "string") return false;
    const bodyBlocks = context.doc.blocks.filter(
      (block) => block.type !== "frontMatter",
    );
    const body = serializeDocument({ blocks: bodyBlocks });
    const raw = payload.frontMatter.trim();
    const front = raw
      ? (raw.startsWith("---") ? raw : `---\n${raw}\n---`)
      : "";
    context.setMarkdown(front ? `${front}\n${body ? `\n${body}` : ""}` : body);
    return true;
  }
  const selection = context.selection;
  const markPairs: Record<string, [string, string]> = {
    bold: ["**", "**"], italic: ["*", "*"], underline: ["<u>", "</u>"],
    inlineCode: ["`", "`"], strike: ["~~", "~~"], highlight: ["==", "=="],
    superscript: ["^", "^"], subscript: ["~", "~"],
  };
  if (markPairs[name]) {
    const [open, close] = markPairs[name]!;
    const outcome = toggleInlineMark(
      context.doc, selection.blockId, selection.anchor, selection.head, open, close,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (/^h[1-6]$/.test(name) || name === "text") {
    const level = name === "text" ? 0 : Number(name.slice(1));
    const outcome = setHeadingLevel(context.doc, selection.blockId, level, selection.anchor);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "quote" || name === "ul" || name === "ol" || name === "task" ||
    name === "codeBlock" || name === "mathBlock" || name === "table") {
    const block = context.doc.blocks.find((item) => item.id === selection.blockId);
    if (!block) return false;
    const outcome =
      name === "quote" ? toggleQuoteBlock(context.doc, block.id, selection.anchor)
        : name === "ul" ? toggleListBlock(context.doc, block.id, selection.anchor, false)
          : name === "ol" ? toggleListBlock(context.doc, block.id, selection.anchor, true)
            : name === "task" ? toggleTaskBlock(context.doc, block.id, selection.anchor)
              : name === "codeBlock" ? toggleFenceBlock(context.doc, block.id, selection.anchor, "code")
                : name === "mathBlock" ? toggleFenceBlock(context.doc, block.id, selection.anchor, "math")
                  : toggleTableBlock(context.doc, block.id, selection.anchor);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "hr" || name === "toc") {
    const replacement = name === "hr" ? "---" : "[toc]";
    context.apply(replaceBlockSource(context.doc, selection.blockId, replacement, 0));
    return true;
  }
  if (name === "kbd" || name === "comment") {
    const open = name === "kbd" ? "<kbd>" : "<!-- ";
    const close = name === "kbd" ? "</kbd>" : " -->";
    const outcome = wrapInlineMarkup(
      context.doc, selection.blockId, selection.anchor, selection.head, open, close,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "alert" || /^alert[A-Z]/.test(name)) {
    const kind = name === "alert"
      ? payload_
      : name.slice(5).toLowerCase();
    const outcome = toggleAlertBlock(
      context.doc, selection.blockId, selection.anchor, kind,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "footnote") {
    const payload = (payload_ ?? {}) as { label?: unknown };
    const label = typeof payload.label === "string"
      ? payload.label
      : typeof payload_ === "string" ? payload_ : undefined;
    const outcome = insertFootnoteOutcome(context.doc, selection, label);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "linkRemove") {
    const outcome = removeLinkCommand(
      context.doc, selection.blockId, selection.anchor, selection.head,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "imageSourceSet" || name === "imageRemoveSource" ||
    name === "imageSyntaxSet" || name === "imageZoomSet") {
    const payload = (payload_ ?? {}) as ImageCommandPayload;
    const outcome =
      name === "imageSourceSet"
        ? setImageSourceOutcome(context.doc, selection, payload)
        : name === "imageRemoveSource"
          ? removeImageSourceOutcome(context.doc, selection, payload)
          : name === "imageSyntaxSet"
            ? setImageSyntaxOutcome(context.doc, selection, payload)
            : setImageZoomOutcome(context.doc, selection, payload);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "link" || name === "image" || name === "linkSet") {
    const payload = (payload_ ?? {}) as { href?: unknown; src?: unknown; label?: unknown; alt?: unknown };
    const block = context.doc.blocks.find((item) => item.id === selection.blockId);
    if (!block) return false;
    const from = Math.min(selection.anchor, selection.head);
    const to = Math.max(selection.anchor, selection.head);
    const selected = block.source.slice(from, to);
    const isImage = name === "image" || typeof payload.src === "string";
    const target = isImage
      ? (typeof payload.src === "string" ? payload.src : "")
      : (typeof payload.href === "string" ? payload.href : "");
    if (name === "linkSet") {
      const tokens = lexInline(block.source);
      const existing = tokens.find((token) =>
        (token.type === "link" || token.type === "autolink") &&
        token.start <= from && from <= token.end &&
        (from === to || token.start <= to),
      );
      const requestedLabel = typeof payload.label === "string" ? payload.label : "";
      const requestedHref = typeof payload.href === "string" ? payload.href : "";
      if (existing && existing.type === "link") {
        const labelStart = existing.attrs.labelStart ?? existing.start + 1;
        const labelEnd = existing.attrs.labelEnd ?? existing.end;
        const oldLabel = block.source.slice(labelStart, labelEnd);
        const oldHref = existing.attrs.href ?? "";
        const href = requestedHref || oldHref;
        const label = requestedLabel || oldLabel;
        if (!href && !requestedLabel) {
          context.apply(removeLinkCommand(context.doc, block.id, from, to)!);
          return true;
        }
        const inserted = `[${label}](${href})`;
        const next = cloneDocument(context.doc);
        const targetBlock = next.blocks.find((item) => item.id === block.id)!;
        targetBlock.source = block.source.slice(0, existing.start) +
          inserted + block.source.slice(existing.end);
        const caret = existing.start + inserted.length;
        context.apply({
          doc: next,
          selection: { blockId: block.id, anchor: caret, head: caret },
        });
        return true;
      }
      if (!requestedHref && !requestedLabel) return false;
      const inserted = `[${requestedLabel || selected}](${requestedHref})`;
      const next = cloneDocument(context.doc);
      const targetBlock = next.blocks.find((item) => item.id === block.id)!;
      targetBlock.source = block.source.slice(0, from) + inserted + block.source.slice(to);
      const caret = from + inserted.length;
      context.apply({
        doc: next,
        selection: { blockId: block.id, anchor: caret, head: caret },
      });
      return true;
    }
    if (!target) {
      const outcome = wrapInlineLink(context.doc, block.id, from, to, isImage);
      if (!outcome) return false;
      context.apply(outcome);
      return true;
    }
    if (isImage) {
      const existing = lexInline(block.source).find((token) =>
        token.type === "image" && token.start <= from && from <= token.end,
      );
      if (existing) {
        const alt = typeof payload.alt === "string"
          ? payload.alt
          : existing.attrs.alt ?? "";
        const inserted = `![${alt}](${target})`;
        const next = cloneDocument(context.doc);
        const targetBlock = next.blocks.find((item) => item.id === block.id)!;
        targetBlock.source = block.source.slice(0, existing.start) +
          inserted + block.source.slice(existing.end);
        const caret = existing.start + inserted.length;
        context.apply({
          doc: next,
          selection: { blockId: block.id, anchor: caret, head: caret },
        });
        return true;
      }
    }
    const label = isImage
      ? (typeof payload.alt === "string" ? payload.alt : selected)
      : (typeof payload.label === "string" ? payload.label : selected);
    const inserted = isImage ? `![${label}](${target})` : `[${label}](${target})`;
    const next = cloneDocument(context.doc);
    const targetBlock = next.blocks.find((item) => item.id === block.id)!;
    targetBlock.source = `${block.source.slice(0, from)}${inserted}${block.source.slice(to)}`;
    const caret = from + inserted.length;
    context.apply({
      doc: next,
      selection: { blockId: block.id, anchor: caret, head: caret },
    });
    return true;
  }
  if (name === "clearFormat") {
    const outcome = clearInlineFormat(
      context.doc, selection.blockId, selection.anchor, selection.head,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "selectWord" || name === "selectLine" ||
    name === "selectSentence") {
    const outcome = name === "selectWord"
      ? selectWordCommand(context.doc, selection.blockId, selection.anchor)
      : name === "selectSentence"
        ? selectSentenceCommand(context.doc, selection.blockId, selection.anchor)
        : selectLineCommand(context.doc, selection.blockId, selection.anchor);
    if (!outcome) return false;
    context.select(outcome.selection);
    return true;
  }
  if (name === "moveLineUp" || name === "moveLineDown") {
    const outcome = moveLinesCommand(
      context.doc, selection, name === "moveLineUp" ? -1 : 1,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "deleteWord") {
    const outcome = deleteWordCommand(
      context.doc, selection.blockId, selection.anchor, selection.head,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "insertText" || name === "insertClipboard") {
    const payload = (payload_ ?? {}) as { text?: unknown; html?: unknown };
    const html = typeof payload.html === "string" ? payload.html : "";
    const rawText = typeof payload.text === "string" ? payload.text : "";
    const text = name === "insertClipboard" && html.trim()
      ? convertPaste(html, rawText)
      : rawText;
    if (!text) return false;
    const block = context.doc.blocks.find((item) => item.id === selection.blockId);
    if (!block) return false;
    const from = Math.min(selection.anchor, selection.head);
    const to = Math.max(selection.anchor, selection.head);
    const nextSource = `${block.source.slice(0, from)}${text}${block.source.slice(to)}`;
    const outcome = replaceBlockSource(
      context.doc, block.id, nextSource, from + text.length,
      { keepType: isRawBlockType(block.type) },
    );
    context.apply(outcome);
    return true;
  }
  if (name === "tableCopy") {
    const block = context.doc.blocks.find((item) => item.id === selection.blockId);
    if (!block || block.type !== "table") return false;
    return copyTableSource(block.source, block.attrs);
  }
  if (name === "tableFormat") {
    const outcome = formatTableOutcome(
      context.doc, selection.blockId, selection.anchor,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "tableRowHeaders") {
    const outcome = toggleTableRowHeadersOutcome(
      context.doc, selection.blockId, selection.anchor,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "tableRowAbove" || name === "tableRowBelow") {
    const outcome = insertTableRow(
      context.doc,
      selection.blockId,
      selection.anchor,
      name === "tableRowAbove" ? "above" : "below",
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "tableDelRow") {
    const outcome = deleteTableRow(context.doc, selection.blockId, selection.anchor);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "tableColLeft" || name === "tableColRight") {
    const outcome = addTableColumn(
      context.doc,
      selection.blockId,
      selection.anchor,
      name === "tableColLeft" ? "left" : "right",
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "tableDelCol" || name === "tableDel") {
    const outcome = name === "tableDel"
      ? replaceBlockSource(context.doc, selection.blockId, "", 0)
      : deleteTableColumn(context.doc, selection.blockId, selection.anchor);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "tableAlignLeft" || name === "tableAlignCenter" ||
    name === "tableAlignRight") {
    const value = name === "tableAlignLeft" ? "left"
      : name === "tableAlignCenter" ? "center" : "right";
    const outcome = setTableColumnAlignment(
      context.doc, selection.blockId, selection.anchor, value,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "tableMoveRowUp" || name === "tableMoveRowDown" ||
    name === "tableMoveColLeft" || name === "tableMoveColRight") {
    const delta = name.endsWith("Up") || name.endsWith("Left") ? -1 : 1;
    const outcome = name.startsWith("tableMoveRow")
      ? moveTableRow(context.doc, selection.blockId, selection.anchor, delta)
      : moveTableColumn(context.doc, selection.blockId, selection.anchor, delta);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "tableResize") {
    const payload = (payload_ ?? {}) as { rows?: unknown; columns?: unknown };
    const block = context.doc.blocks.find((item) => item.id === selection.blockId);
    const model = block?.type === "table" ? parseTableBlock(block.source) : null;
    const rows = typeof payload.rows === "number" ? payload.rows : (model?.body.length ?? 1);
    const columns = typeof payload.columns === "number" ? payload.columns : (model?.columns ?? 1);
    const outcome = resizeTable(
      context.doc, selection.blockId, selection.anchor, rows, columns,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "findNext" || name === "findPrevious") {
    const payload = (payload_ as FindPayload | null) ?? {};
    const query = typeof payload.query === "string" ? payload.query : "";
    if (!query) return false;
    const options = (payload.options ?? {}) as SearchOptions;
    const match = findNextMatch(
      context.doc, selection, query, options, name === "findPrevious",
    );
    if (!match) return false;
    context.select(selectionForMatch(match));
    return true;
  }
  if (name === "replace" || name === "replaceAll") {
    const payload = (payload_ as FindPayload | null) ?? {};
    const query = typeof payload.query === "string" ? payload.query : "";
    const replacement =
      typeof payload.replacement === "string" ? payload.replacement : "";
    if (!query) return false;
    const options = (payload.options ?? {}) as SearchOptions;
    if (name === "replaceAll") {
      const result = replaceAllOutcome(
        context.doc, selection, query, replacement, options,
      );
      if (!result) return false;
      context.apply(result.outcome);
      return true;
    }
    const result = replaceNextOutcome(
      context.doc, selection, query, replacement, options,
    );
    if (!result) return false;
    context.apply(result.outcome);
    return true;
  }
  if (name === "enter") {
    context.apply(
      splitBlockOnEnter(context.doc, selection.blockId, selection.anchor),
    );
    return true;
  }
  if (name === "backspace") {
    const outcome = backspaceAtBoundary(
      context.doc,
      selection.blockId,
      selection.anchor,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "indent" || name === "outdent") {
    const outcome = indentListItem(
      context.doc,
      selection.blockId,
      name === "indent" ? 1 : -1,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "autoIndentCode") {
    const outcome = autoIndentCode(
      context.doc,
      selection.blockId,
      selection.anchor,
      selection.head,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "moveTableRow" || name === "moveTableColumn") {
    const delta = typeof payload_ === "number" ? payload_ : 0;
    const outcome = name === "moveTableRow"
      ? moveTableRow(context.doc, selection.blockId, selection.anchor, delta)
      : moveTableColumn(context.doc, selection.blockId, selection.anchor, delta);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "resizeTable") {
    const data = (payload_ ?? {}) as { rows?: unknown; columns?: unknown };
    if (typeof data.rows !== "number" || typeof data.columns !== "number") return false;
    const outcome = resizeTable(
      context.doc, selection.blockId, selection.anchor, data.rows, data.columns,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "insertTableColumn" || name === "deleteTableColumn") {
    const outcome = name === "insertTableColumn"
      ? addTableColumn(context.doc, selection.blockId, selection.anchor)
      : deleteTableColumn(context.doc, selection.blockId, selection.anchor);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "alignTableColumn") {
    const value = payload_ === "left" || payload_ === "center" || payload_ === "right"
      ? payload_
      : null;
    const outcome = setTableColumnAlignment(
      context.doc, selection.blockId, selection.anchor, value,
    );
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  if (name === "insertTableRow" || name === "deleteTableRow") {
    const outcome =
      name === "insertTableRow"
        ? insertTableRow(context.doc, selection.blockId, selection.anchor)
        : deleteTableRow(context.doc, selection.blockId, selection.anchor);
    if (!outcome) return false;
    context.apply(outcome);
    return true;
  }
  return false;
}
