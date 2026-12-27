import { findBlock } from "../model/document.ts";
import { isRawBlockType } from "../model/block-types.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { lexInline } from "../parse/inline-lexer.ts";
import { EMOJI } from "../parse/emoji.ts";

const SUGGEST_LIMIT = 8;

class EmojiSuggestPopup {
  private element: HTMLElement | null = null;
  private list: HTMLUListElement | null = null;
  private items: string[] = [];
  private active = -1;
  private query = "";
  private onPick: ((name: string) => void) | null = null;
  private readonly outside = (event: Event): void => {
    if (!this.element) return;
    if (event.target instanceof Node && this.element.contains(event.target)) return;
    if (this.element.classList.contains("ty-show")) this.hide();
  };

  private ensure(): void {
    if (this.element) return;
    const container = document.createElement("div");
    container.id = "ne-emoji-suggest";
    container.className = "auto-suggest-container ne-emoji-suggest";
    const list = document.createElement("ul");
    list.className = "auto-suggest-for-fences";
    container.append(list);
    container.addEventListener("mousedown", (event) => event.preventDefault());
    container.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const item = target?.closest<HTMLElement>("li[data-content]");
      const name = item?.getAttribute("data-content");
      if (!name) return;
      event.preventDefault();
      event.stopPropagation();
      this.pick(name);
    });
    document.body.append(container);
    document.addEventListener("mousedown", this.outside, true);
    this.element = container;
    this.list = list;
  }

  isShown(): boolean {
    return Boolean(this.element?.classList.contains("ty-show"));
  }

  show(
    items: string[],
    query: string,
    anchor: DOMRect | null,
    onPick: (name: string) => void,
  ): void {
    if (items.length === 0) {
      this.hide();
      return;
    }
    this.ensure();
    if (this.query !== query) {
      this.query = query;
      this.active = this.active >= 0 ? 0 : -1;
    }
    this.items = items;
    this.onPick = onPick;
    const list = this.list!;
    list.replaceChildren();
    items.forEach((name, index) => {
      const item = document.createElement("li");
      item.setAttribute("data-content", name);
      if (index === this.active) item.classList.add("active");
      const glyph = document.createElement("span");
      glyph.className = "ne-emoji-suggest-glyph";
      glyph.textContent = EMOJI[name] ?? "";
      const label = document.createElement("span");
      label.textContent = `:${name}:`;
      item.append(glyph, label);
      list.append(item);
    });
    const element = this.element!;
    element.style.minWidth = "160px";
    element.classList.add("ty-show");
    const width = element.offsetWidth;
    const left = anchor
      ? Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))
      : 8;
    element.style.left = `${left}px`;
    element.style.top = `${anchor ? anchor.bottom + 6 : 8}px`;
  }

  hide(): void {
    if (this.element) this.element.classList.remove("ty-show");
    this.items = [];
    this.active = -1;
    this.query = "";
    this.onPick = null;
  }

  private updateActive(): void {
    if (!this.list) return;
    const children = Array.from(this.list.children);
    children.forEach((child, index) => {
      child.classList.toggle("active", index === this.active);
    });
    const activeItem = children[this.active];
    if (activeItem instanceof HTMLElement) activeItem.scrollIntoView({ block: "nearest" });
  }

  private pick(name: string): void {
    const callback = this.onPick;
    this.hide();
    callback?.(name);
  }

  handleKeyDown(event: KeyboardEvent): boolean {
    if (!this.isShown() || this.items.length === 0) return false;
    const count = this.items.length;
    if (event.key === "ArrowDown") {
      this.active = this.active < 0 ? 0 : Math.min(this.active + 1, count - 1);
      this.updateActive();
      event.preventDefault();
      return true;
    }
    if (event.key === "ArrowUp") {
      if (this.active < 0) return false;
      this.active = Math.max(this.active - 1, 0);
      this.updateActive();
      event.preventDefault();
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      if (this.active >= 0) {
        event.preventDefault();
        this.pick(this.items[this.active]!);
        return true;
      }
      this.hide();
      return false;
    }
    if (event.key === "Escape") {
      this.hide();
      event.preventDefault();
      return true;
    }
    return false;
  }

  destroy(): void {
    document.removeEventListener("mousedown", this.outside, true);
    this.element?.remove();
    this.element = null;
    this.list = null;
  }
}

export interface EmojiSuggestHost {
  root: HTMLElement;
  composing(): boolean;
  doc(): DocumentModel;
  selection(): SourceSelection | null;
  recordInput(): void;
  applySourceChange(
    blockId: string,
    newSource: string,
    anchor: number,
    head: number,
    keepType?: boolean,
  ): void;
}

function caretRect(): DOMRect | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0).cloneRange();
  range.collapse(false);
  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return range.startContainer instanceof Element
      ? range.startContainer.getBoundingClientRect()
      : null;
  }
  return rect;
}

export class EmojiSuggestController {
  private readonly popup = new EmojiSuggestPopup();
  private readonly keyHandler = (event: KeyboardEvent): void => {
    if (this.popup.handleKeyDown(event)) {
      event.stopImmediatePropagation();
      return;
    }
    if (
      this.popup.isShown() &&
      ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
    ) {
      this.popup.hide();
    }
  };

  constructor(private readonly host: EmojiSuggestHost) {
    host.root.addEventListener("keydown", this.keyHandler, true);
  }

  hide(): void {
    this.popup.hide();
  }

  update(): void {
    if (this.host.composing()) {
      this.popup.hide();
      return;
    }
    const selection = this.host.selection();
    if (!selection || selection.anchor !== selection.head) {
      this.popup.hide();
      return;
    }
    const block = findBlock(this.host.doc(), selection.blockId);
    if (!block || isRawBlockType(block.type)) {
      this.popup.hide();
      return;
    }
    const offset = Math.max(0, Math.min(block.source.length, selection.anchor));
    const before = block.source.slice(0, offset);
    const match = /(^|[^A-Za-z0-9_\\]):([A-Za-z0-9_+-]{1,})$/.exec(before);
    if (!match) {
      this.popup.hide();
      return;
    }
    const query = (match[2] ?? "").toLowerCase();
    const start = offset - query.length - 1;
    const tokens = lexInline(block.source);
    const blocked = tokens.some((token) =>
      (token.type === "code" || token.type === "inlineMath" ||
        token.type === "html" || token.type === "autolink") &&
      token.start < offset && start < token.end,
    );
    if (blocked || block.type === "table") {
      this.popup.hide();
      return;
    }
    const items = Object.keys(EMOJI)
      .filter((name) => name.toLowerCase().startsWith(query))
      .sort((left, right) => {
        if (left.length !== right.length) return left.length - right.length;
        return left.localeCompare(right);
      })
      .slice(0, SUGGEST_LIMIT);
    if (items.length === 0) {
      this.popup.hide();
      return;
    }
    this.popup.show(items, query, caretRect(), (name) => {
      const latest = this.host.selection();
      if (
        !latest || latest.blockId !== block.id ||
        latest.anchor !== offset || latest.head !== offset
      ) return;
      const current = findBlock(this.host.doc(), block.id);
      if (!current) return;
      const replacement = `:${name}:`;
      const newSource = current.source.slice(0, start) +
        replacement + current.source.slice(offset);
      const caret = start + replacement.length;
      this.host.recordInput();
      this.host.applySourceChange(block.id, newSource, caret, caret, false);
    });
  }

  destroy(): void {
    this.host.root.removeEventListener("keydown", this.keyHandler, true);
    this.popup.destroy();
  }
}
