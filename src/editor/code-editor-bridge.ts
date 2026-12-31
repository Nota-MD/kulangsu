import type { DocumentModel, EditorSnapshot, SourceSelection } from "../model/types.ts";
import {
  backspaceAtBoundary, replaceBlockSource, verticalNavigation,
} from "./block-commands.ts";
import type { CommandOutcome } from "./block-commands.ts";
import { refreshActiveCodePreview } from "../render/active-blocks.ts";
import { syncPreviewPanelLayout } from "../render/preview-layout.ts";
import { CodeEditorController, type CodeEditorHost } from "./code-editor.ts";
import { deleteForward, finishRawBlock, rawBlockBackspace } from "./delete-commands.ts";

export interface CodeBridgeHost {
  codeEditor(): CodeEditorController;
  doc(): DocumentModel;
  lastSelection(): SourceSelection | null;
  setLastSelection(selection: SourceSelection): void;
  record(snapshot: EditorSnapshot): void;
  setDoc(doc: DocumentModel): void;
  snapshot(): EditorSnapshot;
  emitChange(): void;
  applyCommandOutcome(outcome: CommandOutcome): void;
  renderSelection(selection: SourceSelection): void;
  applySelection(selection: SourceSelection): void;
  blockElement(id: string): HTMLElement | null;
  select(blockId: string, offset: number): void;
  undo(): void;
  redo(): void;
}

export function createCodeEditor(host: CodeBridgeHost): CodeEditorController {
  const leave = (blockId: string, direction: "up" | "down"): boolean => {
    const selection = host.codeEditor().selection() ?? host.lastSelection();
    if (!selection || selection.blockId !== blockId) return false;
    const target = verticalNavigation(
      host.doc(), blockId, selection.anchor, direction === "up" ? -1 : 1,
    );
    if (!target) return false;
    host.setLastSelection(target);
    host.renderSelection(target);
    host.applySelection(target);
    return true;
  };
  const backspace = (blockId: string): boolean => {
    const selection = host.codeEditor().selection();
    if (!selection || selection.blockId !== blockId ||
      selection.anchor !== selection.head) return false;
    const raw = rawBlockBackspace(host.doc(), blockId, selection.anchor);
    if (raw) {
      if (raw.outcome) host.applyCommandOutcome(raw.outcome);
      return true;
    }
    const outcome = backspaceAtBoundary(host.doc(), blockId, selection.anchor);
    if (!outcome) return false;
    host.applyCommandOutcome(outcome);
    return true;
  };
  const deleteEmpty = (blockId: string): boolean => {
    const selection = host.codeEditor().selection();
    if (!selection || selection.blockId !== blockId) return false;
    const outcome = deleteForward(host.doc(), blockId, selection.anchor);
    if (!outcome) return false;
    host.applyCommandOutcome(outcome);
    return true;
  };
  const exitTail = (blockId: string): boolean => {
    if (!host.doc().blocks.some((item) => item.id === blockId)) return false;
    const outcome = finishRawBlock(host.doc(), blockId);
    if (!outcome) return false;
    host.applyCommandOutcome(outcome);
    return true;
  };
  const changed = (
    blockId: string, newSource: string, anchor: number, head: number,
  ): void => {
    host.record({
      markdown: serialize(host.doc()),
      selection: host.lastSelection() ?? { blockId, anchor, head },
    });
    const outcome = replaceBlockSource(
      host.doc(), blockId, newSource, anchor, { keepType: true },
    );
    host.setDoc(outcome.doc);
    host.setLastSelection({ blockId, anchor, head });
    const block = host.doc().blocks.find((item) => item.id === blockId);
    const element = host.blockElement(blockId);
    if (block && element && refreshActiveCodePreview(element, block)) syncPreviewPanelLayout(element);
    host.emitChange();
  };
  const callbacks: CodeEditorHost = {
    blockElement: host.blockElement,
    leave,
    backspaceAtStart: backspace,
    deleteEmpty,
    exitTail,
    undo: host.undo,
    redo: host.redo,
    select: host.select,
    changed,
    selected: (blockId, anchor, head) => {
      host.setLastSelection({ blockId, anchor, head });
    },
  };
  return new CodeEditorController(callbacks);
}

function serialize(doc: DocumentModel): string {
  let output = "";
  for (let index = 0; index < doc.blocks.length; index += 1) {
    if (index > 0) output += "\n";
    output += doc.blocks[index]!.source;
  }
  return output;
}
