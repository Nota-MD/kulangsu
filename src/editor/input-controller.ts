import { findBlock } from "../model/document.ts";
import { isRawBlockType } from "../model/block-types.ts";
import { fenceHeaderParts } from "../model/markers.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { languageInputFromEvent } from "./code-language.ts";
import { currentBlockSelection } from "./dom-selection.ts";
import { EmojiSuggestController } from "./emoji-suggest.ts";
import { MathSuggestController } from "./math-suggest.ts";
import { InlineMathPreviewController } from "./math-preview.ts";
import { CompositionPruneGuard } from "./composition-prune.ts";

export interface InputControllerHost {
  root: HTMLElement;
  composing(): boolean;
  doc(): DocumentModel;
  lastSelection(): SourceSelection | null;
  currentSelection(): SourceSelection | null;
  blockElements(): Map<string, HTMLElement>;
  undo(): void;
  redo(): void;
  recordInput(): void;
  replaceSelection(text: string, caret?: number): void;
  applySourceChange(
    blockId: string,
    newSource: string,
    anchor: number,
    head: number,
    keepType?: boolean,
  ): void;
  handleLanguageInput(event: Event): void;
}

export class InputController {
  private pendingInputUndo = false;
  private readonly emoji: EmojiSuggestController;
  private readonly math: MathSuggestController;
  private readonly preview: InlineMathPreviewController;
  private readonly prune: CompositionPruneGuard;

  constructor(private readonly host: InputControllerHost) {
    this.prune = new CompositionPruneGuard(host.root);
    const suggestions = {
      root: host.root,
      composing: () => host.composing(),
      doc: () => host.doc(),
      selection: () => host.currentSelection() ?? host.lastSelection(),
      recordInput: () => host.recordInput(),
      applySourceChange: (blockId: string, newSource: string, anchor: number, head: number, keepType?: boolean) => {
        host.applySourceChange(blockId, newSource, anchor, head, keepType);
      },
    };
    this.emoji = new EmojiSuggestController(suggestions);
    this.math = new MathSuggestController(suggestions);
    this.preview = new InlineMathPreviewController({
      root: host.root,
      doc: () => host.doc(),
      selection: () => host.currentSelection() ?? host.lastSelection(),
    });
  }

  refreshSuggestions(): void {
    this.emoji.update();
    this.math.update();
    this.preview.update();
  }

  destroy(): void {
    this.emoji.destroy();
    this.math.destroy();
    this.preview.destroy();
  }

  handleBeforeInput(event: InputEvent): void {
    this.prune.beforeInput(event);
    if (languageInputFromEvent(event)) return;
    if (this.host.composing() || event.isComposing) return;
    if (event.inputType === "historyUndo") {
      event.preventDefault();
      this.host.undo();
      return;
    }
    if (event.inputType === "historyRedo") {
      event.preventDefault();
      this.host.redo();
      return;
    }
    if (event.inputType === "insertText" && event.data) {
      const selection = this.host.currentSelection() ?? this.host.lastSelection();
      if (selection) {
        event.preventDefault();
        this.host.recordInput();
        this.host.replaceSelection(event.data, event.data.length);
        this.pendingInputUndo = false;
        this.refreshSuggestions();
      }
      return;
    }
    if (!this.pendingInputUndo) {
      this.host.recordInput();
      this.pendingInputUndo = true;
    }
  }

  handleInput(event: Event): void {
    this.prune.input(event as InputEvent);
    if (languageInputFromEvent(event)) {
      this.host.handleLanguageInput(event);
      return;
    }
    if (this.host.composing() || (event as InputEvent).isComposing) return;
    this.pendingInputUndo = false;
    const root = this.host.root;
    const domSelection = currentBlockSelection(root);
    const target = event.target instanceof Element ? event.target : null;
    const lastSelection = this.host.lastSelection();
    const blockId =
      domSelection?.blockId ??
      target?.closest(".ne-block")?.getAttribute("data-block-id") ??
      lastSelection?.blockId ?? "";
    const blockElement = this.host.blockElements().get(blockId);
    if (!blockElement) return;
    const block = findBlock(this.host.doc(), blockId);
    if (!block) return;
    const newSource = blockElement.textContent ?? "";
    if (newSource === block.source) return;
    const same = domSelection?.blockId === blockId ? domSelection : null;
    const anchor = same ? same.anchor : lastSelection?.anchor ?? newSource.length;
    const head = same ? same.head : anchor;
    const pendingFenceHeader = block.type === "code" &&
      fenceHeaderParts(block.source) !== null;
    this.host.applySourceChange(
      blockId,
      newSource,
      anchor,
      head,
      isRawBlockType(block.type) && !pendingFenceHeader,
    );
    this.emoji.update();
  }
}
