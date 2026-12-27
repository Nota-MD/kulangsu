import { findBlock } from "../model/document.ts";
import { fenceHeaderParts } from "../model/markers.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { replaceBlockSource, type CommandOutcome } from "./block-commands.ts";
import { commitFenceHeader, setFenceLanguage } from "./fence-commands.ts";
import {
  allCodeLanguages,
  LanguageSuggestPopup,
  matchCodeLanguages,
} from "./lang-suggest.ts";

export interface CodeLanguageHost {
  doc(): DocumentModel;
  lastSelection(): SourceSelection | null;
  applyOutcome(outcome: CommandOutcome): void;
  applyWithoutFocus(outcome: CommandOutcome): void;
  applySelection(selection: SourceSelection): void;
  blockElement(blockId: string): HTMLElement | null;
  rememberLanguage?(language: string): void;
  popupEnabled?(): boolean;
}

export function languageInputFromEvent(event: Event): HTMLInputElement | null {
  const target = event.target;
  if (
    target instanceof HTMLInputElement &&
    target.classList.contains("ty-cm-lang-input")
  ) {
    return target;
  }
  return null;
}

export function fenceBlockLanguage(doc: DocumentModel, blockId: string): string {
  const block = findBlock(doc, blockId);
  if (!block) return "";
  const info = String(block.attrs.info ?? "").trim();
  const token = info.split(/\s+/, 1)[0] ?? "";
  return token.startsWith("{") ? "" : token;
}

function inputBlockId(input: HTMLInputElement): string {
  return (
    input.closest<HTMLElement>(".ne-block")?.getAttribute("data-block-id") ?? ""
  );
}

export class CodeLanguageController {
  private readonly popup = new LanguageSuggestPopup();

  constructor(private readonly host: CodeLanguageHost) {}

  destroy(): void {
    this.popup.destroy();
  }

  isLanguageInputFocused(): boolean {
    return (
      document.activeElement instanceof HTMLInputElement &&
      document.activeElement.classList.contains("ty-cm-lang-input")
    );
  }

  updateSuggest(selection: SourceSelection | null): void {
    if (this.isLanguageInputFocused()) return;
    if (this.host.popupEnabled?.() === false) {
      this.popup.hide();
      return;
    }
    const block = selection ? findBlock(this.host.doc(), selection.blockId) : null;
    const parts =
      block && block.type === "code"
        ? fenceHeaderParts(block.source)
        : null;
    if (!block || !parts) {
      this.popup.hide();
      return;
    }
    const query = parts.info.trim();
    const items = query ? matchCodeLanguages(query) : [];
    if (items.length === 0) {
      this.popup.hide();
      return;
    }
    const element = this.host.blockElement(block.id);
    this.popup.show(
      items,
      query,
      element ? element.getBoundingClientRect() : null,
      (language) => {
        const outcome = commitFenceHeader(this.host.doc(), block.id, language);
        if (outcome) {
          this.host.rememberLanguage?.(language);
          this.host.applyOutcome(outcome);
        }
      },
    );
  }

  handleKeyDownEvent(event: KeyboardEvent): boolean {
    const input = languageInputFromEvent(event);
    if (input) {
      if (this.popup.isShown() && this.popup.handleKeyDown(event)) return true;
      const blockId = inputBlockId(input);
      if (event.key === "Enter") {
        event.preventDefault();
        this.popup.hide();
        this.commit(input, true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        this.popup.hide();
        input.value = fenceBlockLanguage(this.host.doc(), blockId);
        const selection = this.host.lastSelection();
        if (selection) this.host.applySelection(selection);
      }
      return true;
    }
    return this.popup.handleKeyDown(event);
  }

  handleInput(event: Event): void {
    const input = languageInputFromEvent(event);
    if (input) this.showInputSuggest(input);
  }

  handleFocusOut(event: FocusEvent): void {
    const input = languageInputFromEvent(event);
    if (!input) return;
    this.popup.hide();
    this.commit(input, false);
  }

  private showInputSuggest(input: HTMLInputElement): void {
    if (this.host.popupEnabled?.() === false) {
      this.popup.hide();
      return;
    }
    const query = input.value.trim();
    const items = query ? matchCodeLanguages(query) : allCodeLanguages();
    if (items.length === 0) {
      this.popup.hide();
      return;
    }
    const rect = input.getBoundingClientRect();
    this.popup.show(
      items,
      query,
      rect,
      (language) => this.applyInputPick(input, language),
      { minWidth: rect.width },
    );
  }

  private applyInputPick(input: HTMLInputElement, language: string): void {
    const blockId = inputBlockId(input);
    if (!blockId) return;
    input.value = language;
    this.commit(input, false);
    const fresh = input.isConnected
      ? input
      : this.host.blockElement(blockId)?.querySelector<HTMLInputElement>(
          ".ty-cm-lang-input",
        );
    if (fresh) {
      fresh.focus();
      fresh.select();
    }
  }

  private commit(input: HTMLInputElement, refocus: boolean): void {
    const doc = this.host.doc();
    const blockId = inputBlockId(input);
    const block = findBlock(doc, blockId);
    if (!block || block.type !== "code") return;
    const nextLang = input.value.trim();
    if (nextLang === fenceBlockLanguage(doc, blockId)) {
      if (refocus) {
        const selection = this.host.lastSelection();
        if (selection) this.host.applySelection(selection);
      }
      return;
    }
    const nextSource = setFenceLanguage(block.source, nextLang, block.attrs);
    if (nextSource === block.source) return;
    if (nextLang) this.host.rememberLanguage?.(nextLang);
    const previous = this.host.lastSelection();
    const anchor =
      previous && previous.blockId === blockId
        ? Math.max(0, Math.min(block.source.length, previous.anchor))
        : 0;
    const outcome = replaceBlockSource(doc, blockId, nextSource, anchor);
    if (refocus) this.host.applyOutcome(outcome);
    else this.host.applyWithoutFocus(outcome);
  }
}
