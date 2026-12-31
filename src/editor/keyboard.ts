import type { BlockNode, DocumentModel, SourceSelection } from "../model/types.ts";
import { isRawBlockType } from "../model/block-types.ts";
import {
  backspaceAtBoundary,
  indentListItem,
  insertSoftBreak,
  splitBlockOnEnter,
  verticalNavigation,
  type CommandOutcome,
} from "./block-commands.ts";
import { deleteForward, rawBlockBackspace } from "./delete-commands.ts";
import { currentDocumentSelection } from "./dom-selection.ts";
import {
  MARK_SHORTCUTS, clearInlineFormat, toggleInlineMark, wrapInlineLink,
  wrapInlineSelection,
} from "./format-commands.ts";
import {
  decreaseHeadingLevel, increaseHeadingLevel, setHeadingLevel,
  toggleFenceBlock, toggleListBlock, toggleQuoteBlock, toggleTableBlock,
  toggleTaskBlock,
} from "./paragraph-commands.ts";
import { moveLinesCommand } from "./extra-commands.ts";
import { mathHorizontalBoundary } from "./navigation-commands.ts";
import {
  deleteWordCommand, selectLineCommand, selectSentenceCommand,
  selectWordCommand,
} from "./selection-commands.ts";
import { commitFenceHeader } from "./fence-commands.ts";
import { indentCodeLines } from "./code-commands.ts";
import { applySelectAll } from "./select-all.ts";
import { fenceHeaderParts } from "../model/markers.ts";
import {
  smartPunctuationOutcome, type SmartDashStyle, type SmartQuoteStyle,
} from "./smart-punctuation.ts";
import { autoCorrectOutcome } from "./auto-correct.ts";
import { htmlTagCompletionOutcome } from "./html-tags.ts";
import { editAcrossRange } from "./range-commands.ts";
import {
  autoPairBackspaceOutcome,
  autoPairTypingPlan,
  autoPairWrapClose,
  type AutoPairMode,
} from "./auto-pair.ts";
import {
  createTableFromHeader,
  deleteTableRow,
  insertTableRow,
  moveTableCell,
} from "./table-commands.ts";

export interface KeyboardHost {
  root: HTMLElement;
  isComposing(): boolean;
  doc(): DocumentModel;
  lastSelection(): SourceSelection | null;
  currentSelection(): SourceSelection | null;
  setLastSelection(selection: SourceSelection): void;
  renderSelection(selection: SourceSelection | null, expandAll?: boolean): void;
  applySelection(selection: SourceSelection): void;
  applyOutcome(outcome: CommandOutcome): void;
  recordInput(): void;
  replaceSelection(text: string, caret?: number): void;
  clearSelection(): boolean;
  undo(): void;
  redo(): void;
  codeIndentSize?(): number;
  defaultCodeLanguage?(): string;
  smartQuotes?(): boolean;
  smartDashes?(): boolean;
  autoCorrect?(): boolean;
  autoPair?(): boolean;
  htmlTagAutocomplete?(): boolean;
  smartDoubleQuoteStyle?(): SmartQuoteStyle;
  smartSingleQuoteStyle?(): SmartQuoteStyle;
  smartDashStyle?(): SmartDashStyle;
  copyAsMarkdown?(): void;
  pastePlainText?(): void;
}

function autoPairMode(block: BlockNode): AutoPairMode {
  if (block.type === "code" && fenceHeaderParts(block.source) === null) return "code";
  return isRawBlockType(block.type) ? "raw" : "prose";
}

export function handleKeyDown(
  event: KeyboardEvent,
  host: KeyboardHost,
): void {
  if (host.isComposing() || event.isComposing || event.keyCode === 229) return;
  const mod = event.ctrlKey || event.metaKey;
  const lower = event.key.toLowerCase();
  if (mod && lower === "z") {
    event.preventDefault();
    if (event.shiftKey) host.redo();
    else host.undo();
    return;
  }
  if (mod && lower === "y") {
    event.preventDefault();
    host.redo();
    return;
  }
  if (mod && !event.altKey) {
    if (lower === "c" && event.shiftKey) {
      event.preventDefault();
      host.copyAsMarkdown?.();
      return;
    }
    if (lower === "v" && event.shiftKey) {
      event.preventDefault();
      host.pastePlainText?.();
      return;
    }
    const selection = host.currentSelection() ?? host.lastSelection();
    if (lower === "a" && !event.shiftKey) {
      if (applySelectAll(host, event)) return;
    }
    if (selection) {
      const block = host.doc().blocks.find((item) => item.id === selection.blockId);
      if (block) {
        if (lower === "d" && event.shiftKey) {
          const outcome = deleteWordCommand(host.doc(), block.id, selection.anchor, selection.head);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "d" && !event.shiftKey) {
          const outcome = selectWordCommand(host.doc(), block.id, selection.anchor);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "l" && !event.shiftKey) {
          const outcome = selectLineCommand(host.doc(), block.id, selection.anchor);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "e" && !event.shiftKey) {
          const outcome = selectSentenceCommand(host.doc(), block.id, selection.anchor);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "h" && event.shiftKey) {
          const outcome = toggleInlineMark(
            host.doc(), block.id, selection.anchor, selection.head, "==", "==",
          );
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (event.code === "Period") {
          const [open, close] = event.shiftKey ? ["~", "~"] : ["^", "^"];
          const outcome = toggleInlineMark(
            host.doc(), block.id, selection.anchor, selection.head, open, close,
          );
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "x" && event.shiftKey) {
          if (block.type === "listItem") {
            const outcome = toggleTaskBlock(host.doc(), block.id, selection.anchor);
            if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
          }
          const listed = toggleListBlock(host.doc(), block.id, selection.anchor, false);
          if (listed) {
            const task = toggleTaskBlock(
              listed.doc, listed.selection.blockId, listed.selection.anchor,
            );
            if (task) { event.preventDefault(); host.applyOutcome(task); return; }
          }
        }
        if (!event.altKey && !event.shiftKey && /^[1-6]$/.test(lower)) {
          const outcome = setHeadingLevel(host.doc(), block.id, Number(lower), selection.anchor);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (!event.altKey && !event.shiftKey && lower === "0") {
          const outcome = setHeadingLevel(host.doc(), block.id, 0, selection.anchor);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (!event.altKey && !event.shiftKey && (event.key === "=" || event.key === "+")) {
          const outcome = increaseHeadingLevel(host.doc(), block.id, selection.anchor);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (!event.altKey && !event.shiftKey && event.key === "-") {
          const outcome = decreaseHeadingLevel(host.doc(), block.id, selection.anchor);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "k" && event.shiftKey) {
          const outcome = toggleFenceBlock(host.doc(), block.id, selection.anchor, "code", host.defaultCodeLanguage?.() ?? "");
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "m" && event.shiftKey) {
          const outcome = toggleFenceBlock(host.doc(), block.id, selection.anchor, "math");
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "q" && event.shiftKey) {
          const outcome = toggleQuoteBlock(host.doc(), block.id, selection.anchor);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (event.shiftKey && event.code === "BracketLeft") {
          const outcome = toggleListBlock(host.doc(), block.id, selection.anchor, true);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (!event.shiftKey && (event.code === "BracketLeft" || event.code === "BracketRight")) {
          event.preventDefault();
          const outcome = indentListItem(
            host.doc(), block.id, event.code === "BracketLeft" ? 1 : -1,
          );
          if (outcome) host.applyOutcome(outcome);
          return;
        }
        if (event.shiftKey && event.code === "BracketRight") {
          const outcome = toggleListBlock(host.doc(), block.id, selection.anchor, false);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "t" && !event.shiftKey) {
          const outcome = toggleTableBlock(host.doc(), block.id, selection.anchor);
          if (outcome) { event.preventDefault(); host.applyOutcome(outcome); return; }
        }
        if (lower === "k" && !event.shiftKey) {
          event.preventDefault();
          const outcome = wrapInlineLink(host.doc(), block.id, selection.anchor, selection.head, false);
          if (outcome) host.applyOutcome(outcome);
          return;
        }
        if (event.shiftKey && lower === "i") {
          event.preventDefault();
          const outcome = wrapInlineLink(host.doc(), block.id, selection.anchor, selection.head, true);
          if (outcome) host.applyOutcome(outcome);
          return;
        }
        if (event.key === "\\") {
          event.preventDefault();
          const outcome = clearInlineFormat(host.doc(), block.id, selection.anchor, selection.head);
          if (outcome) host.applyOutcome(outcome);
          return;
        }
        if (event.shiftKey && (event.code === "Backquote" || event.key === "~" || event.key === "`")) {
          event.preventDefault();
          const outcome = toggleInlineMark(host.doc(), block.id, selection.anchor, selection.head, "`", "`");
          if (outcome) host.applyOutcome(outcome);
          return;
        }
      }
    }
    if (selection && lower === "enter") {
      const outcome = insertTableRow(
        host.doc(),
        selection.blockId,
        selection.anchor,
      );
      if (outcome) {
        event.preventDefault();
        host.applyOutcome(outcome);
        return;
      }
    }
    if (selection && lower === "backspace" && event.shiftKey) {
      const outcome = deleteTableRow(
        host.doc(),
        selection.blockId,
        selection.anchor,
      );
      if (outcome) {
        event.preventDefault();
        host.applyOutcome(outcome);
        return;
      }
    }
    const pair = MARK_SHORTCUTS[lower];
    if (pair) {
      event.preventDefault();
      if (selection) {
        const outcome = toggleInlineMark(
          host.doc(),
          selection.blockId,
          selection.anchor,
          selection.head,
          pair[0],
          pair[1],
        );
        if (outcome) host.applyOutcome(outcome);
      }
    }
    return;
  }
  if (event.altKey) {
    if (
      !mod && !event.shiftKey &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      const moveSelection = host.currentSelection() ?? host.lastSelection();
      if (moveSelection) {
        const outcome = moveLinesCommand(
          host.doc(), moveSelection, event.key === "ArrowUp" ? -1 : 1,
        );
        if (outcome) {
          event.preventDefault();
          host.applyOutcome(outcome);
          return;
        }
      }
    }
    if (
      event.shiftKey &&
      !mod &&
      (event.code === "Digit5" || event.key === "5" || event.key === "%")
    ) {
      event.preventDefault();
      const selection = host.currentSelection() ?? host.lastSelection();
      const block = selection
        ? host.doc().blocks.find((item) => item.id === selection.blockId)
        : null;
      if (selection && block) {
        const outcome = toggleInlineMark(
          host.doc(), block.id, selection.anchor, selection.head, "~~", "~~",
        );
        if (outcome) host.applyOutcome(outcome);
      }
    }
    return;
  }
  const docRange = currentDocumentSelection(host.root);
  if (docRange && docRange.anchor.blockId !== docRange.head.blockId) {
    const outcome = editAcrossRange(
      host.doc(),
      docRange,
      event.key,
      event.shiftKey,
    );
    if (outcome) {
      event.preventDefault();
      host.applyOutcome(outcome);
    }
    return;
  }
  const selection = host.currentSelection() ?? host.lastSelection();
  if (!selection) return;
  const doc = host.doc();
  const block = doc.blocks.find((item) => item.id === selection.blockId);
  if (!block) return;
  const arrow =
    event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
  if (arrow && !event.shiftKey && selection.anchor === selection.head) {
    const target = verticalNavigation(
      doc,
      selection.blockId,
      selection.anchor,
      arrow,
    );
    if (target) {
      event.preventDefault();
      if (block.type === "math" &&
        (target.blockId !== block.id || target.anchor === selection.anchor)) return;
      host.renderSelection(target);
      host.applySelection(target);
    }
    return;
  }
  if (block.type === "math" && !event.shiftKey && selection.anchor === selection.head) {
    const edge = event.key === "ArrowLeft" || event.key === "ArrowRight"
      ? mathHorizontalBoundary(block, selection.anchor, event.key) : null;
    if (edge !== null) {
      event.preventDefault();
      if (selection.anchor !== edge) {
        host.applySelection({ blockId: block.id, anchor: edge, head: edge });
      }
      return;
    }
  }
  if (event.key === "Enter") {
    event.preventDefault();
    if (event.shiftKey) {
      host.applyOutcome(
        insertSoftBreak(
          doc,
          selection.blockId,
          selection.anchor,
          selection.head,
        ),
      );
      return;
    }
    if (selection.anchor === selection.head && block.type === "paragraph") {
      const table = createTableFromHeader(
        doc,
        selection.blockId,
        block.source,
      );
      if (table) {
        host.applyOutcome(table);
        return;
      }
    }
    if (block.type === "code") {
      const header = fenceHeaderParts(block.source);
      const fallback = header && !header.info.trim()
        ? host.defaultCodeLanguage?.()
        : undefined;
      const fence = commitFenceHeader(doc, selection.blockId, fallback);
      if (fence) {
        host.applyOutcome(fence);
        return;
      }
    }
    if (selection.anchor !== selection.head) {
      const collapsed = host.currentSelection() ?? selection;
      const from = Math.min(collapsed.anchor, collapsed.head);
      const to = Math.max(collapsed.anchor, collapsed.head);
      const wholeSingleBlock =
        doc.blocks.length === 1 && from === 0 && to === block.source.length;
      host.clearSelection();
      if (wholeSingleBlock) return;
    }
    const active = host.lastSelection() ?? selection;
    host.applyOutcome(
      splitBlockOnEnter(host.doc(), active.blockId, active.anchor),
    );
    return;
  }
  if (event.key === "Backspace") {
    if (selection.anchor !== selection.head) return;
    const offset = Math.min(selection.anchor, selection.head);
    const paired = autoPairBackspaceOutcome(doc, selection.blockId, offset, {
      autoPair: host.autoPair?.() ?? true,
      mode: autoPairMode(block),
    });
    if (paired) {
      event.preventDefault();
      host.applyOutcome(paired);
      return;
    }
    const raw = rawBlockBackspace(doc, selection.blockId, offset);
    if (raw) {
      event.preventDefault();
      if (raw.outcome) host.applyOutcome(raw.outcome);
      return;
    }
    const outcome = backspaceAtBoundary(doc, selection.blockId, offset);
    if (outcome) {
      event.preventDefault();
      host.applyOutcome(outcome);
    }
    return;
  }
  if (event.key === "Delete") {
    event.preventDefault();
    if (selection.anchor !== selection.head) {
      host.clearSelection();
      return;
    }
    const outcome = deleteForward(doc, selection.blockId, selection.anchor);
    if (outcome) host.applyOutcome(outcome);
    return;
  }
  if (event.key === "Tab") {
    if (block.type === "table") {
      event.preventDefault();
      const outcome = moveTableCell(
        doc,
        block.id,
        selection.anchor,
        event.shiftKey ? -1 : 1,
      );
      if (outcome && outcome !== null) host.applyOutcome(outcome);
      return;
    }
    if (block.type === "code" && !fenceHeaderParts(block.source)) {
      event.preventDefault();
      const size = host.codeIndentSize?.() ?? 4;
      if (event.shiftKey || selection.anchor !== selection.head) {
        const outcome = indentCodeLines(
          doc,
          block.id,
          selection.anchor,
          selection.head,
          event.shiftKey ? -1 : 1,
          size,
        );
        if (outcome) host.applyOutcome(outcome);
        return;
      }
      host.recordInput();
      host.replaceSelection("\t", 1);
      return;
    }
    event.preventDefault();
    const outcome = indentListItem(
      doc,
      selection.blockId,
      event.shiftKey ? -1 : 1,
    );
    if (outcome) host.applyOutcome(outcome);
    else if (!event.shiftKey) {
      host.recordInput();
      host.replaceSelection("\t", 1);
    }
    return;
  }
  if (
    block.type === "code" &&
    !fenceHeaderParts(block.source) &&
    event.shiftKey &&
    (event.key === "{" || event.code === "BracketLeft") &&
    selection.anchor !== selection.head
  ) {
    const outcome = indentCodeLines(
      doc,
      block.id,
      selection.anchor,
      selection.head,
      1,
      host.codeIndentSize?.() ?? 4,
    );
    if (outcome) {
      event.preventDefault();
      host.applyOutcome(outcome);
      return;
    }
  }
  if (event.key.length !== 1) return;
  if (
    selection.anchor === selection.head && event.key === " " &&
    host.autoCorrect?.()
  ) {
    const fixed = autoCorrectOutcome(doc, block.id, selection.anchor, event.key);
    if (fixed) {
      event.preventDefault();
      host.applyOutcome(fixed);
      return;
    }
  }
  if (selection.anchor === selection.head && event.key.length === 1) {
    const quotes = host.smartQuotes?.() ?? false;
    const dashes = host.smartDashes?.() ?? false;
    if (quotes || dashes) {
      const smart = smartPunctuationOutcome(
        doc,
        block.id,
        selection.anchor,
        event.key,
        {
          quotes,
          dashes,
          doubleQuoteStyle: host.smartDoubleQuoteStyle?.(),
          singleQuoteStyle: host.smartSingleQuoteStyle?.(),
          dashStyle: host.smartDashStyle?.(),
        },
      );
      if (smart) {
        event.preventDefault();
        host.applyOutcome(smart);
        return;
      }
    }
  }
  if (selection.anchor === selection.head && (host.htmlTagAutocomplete?.() ?? true)) {
    const completion = htmlTagCompletionOutcome(doc, block.id, selection.anchor, event.key);
    if (completion) { event.preventDefault(); host.applyOutcome(completion); return; }
  }
  const autoPair = host.autoPair?.() ?? true;
  const mode = autoPairMode(block);
  const collapsed = selection.anchor === selection.head;
  if (collapsed) {
    const plan = autoPairTypingPlan(block.source, selection.anchor, event.key, {
      autoPair,
      mode,
    });
    if (plan.kind === "skip") {
      event.preventDefault();
      const next = selection.anchor + plan.advance;
      const moved = { blockId: selection.blockId, anchor: next, head: next };
      host.setLastSelection(moved);
      host.renderSelection(moved);
      host.applySelection(moved);
      return;
    }
    if (plan.kind === "pair") {
      event.preventDefault();
      host.recordInput();
      host.replaceSelection(`${event.key}${plan.close}`, 1);
      return;
    }
  }
  event.preventDefault();
  if (!collapsed && autoPair && mode !== "raw") {
    const quotedEscaped = (event.key === '"' || event.key === "'") &&
      selection.anchor > 0 && block.source[selection.anchor - 1] === "\\";
    const close = quotedEscaped ? undefined : autoPairWrapClose(event.key, mode);
    if (close) {
      const outcome = wrapInlineSelection(
        host.doc(),
        block.id,
        selection.anchor,
        selection.head,
        event.key,
        close,
      );
      if (outcome) host.applyOutcome(outcome);
      return;
    }
  }
  host.recordInput();
  host.replaceSelection(event.key, 1);
}
