import { blockContentRange } from "../model/markers.ts";
import type { BlockNode } from "../model/types.ts";
import { sentenceRangeAt } from "./selection-commands.ts";
import type { CodeLanguageController } from "./code-language.ts";

export interface FocusState {
  composing(): boolean;
  clearTimer(): void;
  render(): void;
}

export function finishEditorFocusOut(
  event: FocusEvent,
  codeLanguage: CodeLanguageController,
  root: HTMLElement,
  state: FocusState,
): void {
  codeLanguage.handleFocusOut(event);
  const next = event.relatedTarget;
  if (next instanceof Node && root.contains(next)) return;
  state.clearTimer();
  window.setTimeout(() => {
    if (state.composing()) return;
    if (root.contains(document.activeElement)) return;
    state.render();
  }, 0);
}

export function sentenceFocusRange(
  block: BlockNode,
  offset: number,
): { start: number; end: number } | undefined {
  if (
    block.type === "code" || block.type === "math" ||
    block.type === "frontMatter" || block.type === "html" ||
    block.type === "table" || block.type === "hr" || block.type === "blank"
  ) return undefined;
  const range = blockContentRange(block);
  const content = block.source.slice(range.contentStart, range.contentEnd);
  const local = Math.max(0, Math.min(content.length, offset - range.contentStart));
  const found = sentenceRangeAt(content, local);
  if (!found) return undefined;
  return {
    start: range.contentStart + found.start,
    end: range.contentStart + found.end,
  };
}
