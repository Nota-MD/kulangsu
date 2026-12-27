import { findBlock } from "../model/document.ts";
import { isRawBlockType } from "../model/block-types.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { currentBlockSelection } from "./dom-selection.ts";

export type SourceChangeHandler = (
  blockId: string,
  newSource: string,
  anchor: number,
  head: number,
  keepType?: boolean,
) => void;

export function finishComposition(
  root: HTMLElement,
  doc: DocumentModel,
  lastSelection: SourceSelection | null,
  blockElements: Map<string, HTMLElement>,
  applySourceChange: SourceChangeHandler,
): void {
  if (!lastSelection) return;
  const blockElement = blockElements.get(lastSelection.blockId);
  if (!blockElement) return;
  const block = findBlock(doc, lastSelection.blockId);
  if (!block) return;
  const newSource = blockElement.textContent ?? "";
  if (newSource === block.source) return;
  const domSelection = currentBlockSelection(root);
  const anchor =
    domSelection && domSelection.blockId === block.id
      ? domSelection.anchor
      : newSource.length;
  applySourceChange(block.id, newSource, anchor, anchor, isRawBlockType(block.type));
}

export interface CompositionSettleHost {
  root: HTMLElement;
  lastSelection(): SourceSelection | null;
  blockElements(): Map<string, HTMLElement>;
  doc(): DocumentModel;
  applySourceChange(
    blockId: string,
    newSource: string,
    anchor: number,
    head: number,
    keepType?: boolean,
  ): void;
  setComposing(value: boolean): void;
}

export class CompositionSettler {
  private timer = 0;
  private preedit = "";
  constructor(private readonly host: CompositionSettleHost) {}
  cancel(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
  }
  begin(): void {
    this.cancel();
    this.preedit = "";
  }
  update(data: string): void {
    this.preedit = data;
  }
  end(committed: string): void {
    this.cancel();
    const preedit = this.preedit;
    this.preedit = "";
    const deadline = Date.now() + 200;
    const settle = () => {
      const selection = this.host.lastSelection();
      const blockElement = selection
        ? this.host.blockElements().get(selection.blockId)
        : null;
      const domText = blockElement?.textContent ?? "";
      if (
        committed &&
        preedit &&
        preedit !== committed &&
        domText === preedit &&
        Date.now() < deadline
      ) {
        this.timer = window.setTimeout(settle, 20);
        return;
      }
      this.timer = 0;
      this.host.setComposing(false);
      finishComposition(
        this.host.root,
        this.host.doc(),
        selection,
        this.host.blockElements(),
        (blockId, newSource, anchor, head, keepType) => {
          this.host.applySourceChange(blockId, newSource, anchor, head, keepType);
        },
      );
    };
    this.timer = window.setTimeout(settle, 25);
  }
}
