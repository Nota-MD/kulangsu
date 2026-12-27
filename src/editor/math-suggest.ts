import { findBlock } from "../model/document.ts";
import type { BlockNode, DocumentModel, SourceSelection } from "../model/types.ts";
import { lexInline } from "../parse/inline-lexer.ts";
import { fenceContentRange } from "./code-commands.ts";
import { MATH_COMMAND_DATA } from "./math-commands-data.ts";
import { renderMath } from "../render/math-render.ts";

export interface MathCandidate {
  command: string;
  insert: string;
  sample: string;
  description: string;
}

const COMMON = new Set([
  "frac", "sqrt", "sum", "int", "lim", "alpha", "theta", "left", "right",
  "text", "prod", "begin", "binom", "mathrm", "mathbb", "mathcal", "vec",
]);
const LIMIT = 20;
let allCandidates: MathCandidate[] | null = null;

function candidates(): MathCandidate[] {
  if (allCandidates) return allCandidates;
  const rows = JSON.parse(MATH_COMMAND_DATA) as Array<[
    string, string, string, string
  ]>;
  allCandidates = rows.map(([name, insert, sample, description]) => {
    const command = `\\${name}`;
    const insertion = insert === "" ? command : insert;
    return {
      command,
      insert: insertion,
      sample: sample === "" ? insertion : sample,
      description,
    };
  });
  return allCandidates;
}

export function pickMathCandidates(word: string, limit = LIMIT): MathCandidate[] {
  const items = candidates();
  if (word === "") {
    return items
      .filter((item) => COMMON.has(item.command.slice(1)))
      .slice(0, limit);
  }
  const needle = word.toLowerCase();
  return items
    .filter((item) => item.command.slice(1).toLowerCase().startsWith(needle))
    .sort((left, right) =>
      left.command.length - right.command.length ||
      left.command.localeCompare(right.command),
    )
    .slice(0, limit);
}

interface Scene {
  start: number;
  word: string;
}

function inlineRange(source: string, offset: number): { start: number; end: number } | null {
  const tokens = lexInline(source);
  for (const token of tokens) {
    if (token.type !== "inlineMath") continue;
    const start = token.attrs.contentStart;
    const end = token.attrs.contentEnd;
    if (start === undefined || end === undefined) continue;
    if (offset >= start && offset <= end) return { start, end };
  }
  const lineStart = source.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
  let open = -1;
  for (let index = lineStart; index < offset; index += 1) {
    const char = source[index]!;
    if (char === "\\") {
      const next = source[index + 1];
      if (index + 1 < offset && (next === "$" || next === "\\" || next === "(" || next === ")")) {
        if (next === "(") open = index + 2;
        else if (next === ")" && open >= 0) open = -1;
        index += 1;
        continue;
      }
      if (index + 1 === offset) break;
      continue;
    }
    if (char === "$") {
      if (source[index + 1] === "$") { index += 1; continue; }
      open = open >= 0 ? -1 : index + 1;
    }
  }
  if (open >= 0 && open <= offset) return { start: open, end: source.length };
  return null;
}

function blockMathRange(block: BlockNode): { start: number; end: number } | null {
  const fence = fenceContentRange(block.source, block.attrs);
  if (fence) return fence;
  const open = block.source.indexOf("\\[");
  const close = block.source.lastIndexOf("\\]");
  if (open >= 0 && close > open) return { start: open + 2, end: close };
  if (block.source.trim() === "$$") return { start: 2, end: 2 };
  return { start: 0, end: block.source.length };
}

function sceneAt(block: BlockNode, offset: number): Scene | null {
  let range: { start: number; end: number } | null = null;
  if (block.type === "math") {
    range = blockMathRange(block);
    if (!range || offset < range.start || offset > range.end) return null;
  } else {
    if (
      block.type === "code" || block.type === "html" ||
      block.type === "frontMatter"
    ) return null;
    range = inlineRange(block.source, offset);
    if (!range) return null;
  }
  let cursor = offset;
  while (cursor > range.start && /[A-Za-z]/.test(block.source[cursor - 1]!)) {
    cursor -= 1;
  }
  const slash = cursor - 1;
  if (slash < range.start) return null;
  if (block.source[slash] !== "\\") return null;
  if (slash > 0 && block.source[slash - 1] === "\\") return null;
  return { start: slash, word: block.source.slice(cursor, offset) };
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

class MathSuggestPopup {
  private element: HTMLElement | null = null;
  private list: HTMLUListElement | null = null;
  private active = 0;
  private key = "";
  private onPick: ((item: MathCandidate) => void) | null = null;
  private readonly outside = (event: Event): void => {
    if (!this.element) return;
    if (event.target instanceof Node && this.element.contains(event.target)) return;
    if (this.element.classList.contains("ty-show")) this.hide();
  };

  private ensure(): void {
    if (this.element) return;
    const container = document.createElement("div");
    container.id = "ne-math-suggest";
    container.className = "auto-suggest-container ne-math-suggest";
    container.setAttribute("role", "listbox");
    const list = document.createElement("ul");
    list.className = "auto-suggest-for-fences";
    container.append(list);
    container.addEventListener("mousedown", (event) => event.preventDefault());
    container.addEventListener("click", (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const row = target?.closest<HTMLElement>("li[data-index]");
      const index = Number(row?.getAttribute("data-index"));
      if (!Number.isFinite(index)) return;
      event.preventDefault();
      event.stopPropagation();
      this.pick(index);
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
    items: MathCandidate[],
    key: string,
    anchor: DOMRect | null,
    onPick: (item: MathCandidate) => void,
  ): void {
    if (items.length === 0) {
      this.hide();
      return;
    }
    this.ensure();
    if (this.key !== key) {
      this.key = key;
      this.active = 0;
    }
    this.onPick = onPick;
    const list = this.list!;
    list.replaceChildren();
    items.forEach((item, index) => {
      const row = document.createElement("li");
      row.setAttribute("data-index", String(index));
      row.setAttribute("data-command", item.command);
      row.setAttribute("role", "option");
      row.setAttribute("aria-selected", String(index === this.active));
      if (index === this.active) row.classList.add("active");
      const name = document.createElement("span");
      name.className = "ne-math-suggest-name";
      name.textContent = item.command;
      const description = document.createElement("span");
      description.className = "ne-math-suggest-desc";
      description.textContent = item.description;
      const sample = document.createElement("span");
      sample.className = "ne-math-suggest-sample";
      const preview = renderMath(item.sample, false);
      if (!preview.error && preview.html) sample.innerHTML = preview.html;
      else sample.textContent = item.sample;
      if (item.description.startsWith("physics macro")) {
        const tag = document.createElement("span");
        tag.className = "ne-math-suggest-tag";
        tag.textContent = "physics";
        row.append(name, sample, tag, description);
      } else {
        row.append(name, sample, description);
      }
      list.append(row);
    });
    const element = this.element!;
    element.style.minWidth = "220px";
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
    this.active = 0;
    this.key = "";
    this.onPick = null;
  }

  move(step: number): void {
    if (!this.list) return;
    const children = Array.from(this.list.children);
    if (children.length === 0) return;
    this.active = Math.max(0, Math.min(children.length - 1, this.active + step));
    children.forEach((child, index) => {
      child.classList.toggle("active", index === this.active);
      child.setAttribute("aria-selected", String(index === this.active));
    });
    const active = children[this.active];
    if (active instanceof HTMLElement) active.scrollIntoView({ block: "nearest" });
  }

  pick(index: number): void {
    const callback = this.onPick;
    const items = Array.from(this.list?.children ?? []);
    const target = items[index]?.getAttribute("data-command") ?? "";
    this.hide();
    if (!callback) return;
    const found = candidates().find((item) => item.command === target);
    if (found) callback(found);
  }

  handleKeyDown(event: KeyboardEvent): boolean {
    if (!this.isShown() || !this.list || this.list.children.length === 0) {
      return false;
    }
    if (event.key === "Escape") {
      this.hide();
      event.preventDefault();
      return true;
    }
    if (event.key === "ArrowDown") {
      this.move(1);
      event.preventDefault();
      return true;
    }
    if (event.key === "ArrowUp") {
      this.move(-1);
      event.preventDefault();
      return true;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      this.pick(this.active);
      return true;
    }
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      this.hide();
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

export interface MathSuggestHost {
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

export class MathSuggestController {
  private readonly popup = new MathSuggestPopup();
  private suppressed: { blockId: string; offset: number } | null = null;
  private readonly keyHandler = (event: KeyboardEvent): void => {
    if (this.popup.handleKeyDown(event)) {
      event.stopImmediatePropagation();
    }
  };

  constructor(private readonly host: MathSuggestHost) {
    host.root.addEventListener("keydown", this.keyHandler, true);
    host.root.addEventListener("mousedown", () => this.popup.hide(), true);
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
    if (!block) {
      this.popup.hide();
      return;
    }
    const offset = Math.max(0, Math.min(block.source.length, selection.anchor));
    if (
      this.suppressed &&
      (this.suppressed.blockId !== block.id || this.suppressed.offset !== offset)
    ) {
      this.suppressed = null;
    }
    if (
      this.suppressed &&
      this.suppressed.blockId === block.id &&
      this.suppressed.offset === offset
    ) {
      this.popup.hide();
      return;
    }
    const scene = sceneAt(block, offset);
    if (!scene) {
      this.popup.hide();
      return;
    }
    const items = pickMathCandidates(scene.word);
    if (items.length === 0) {
      this.popup.hide();
      return;
    }
    const blockId = block.id;
    const start = scene.start;
    this.popup.show(
      items,
      `${blockId}:${start}:${scene.word}`,
      caretRect(),
      (item) => {
        const latest = this.host.selection();
        if (
          !latest || latest.blockId !== blockId || latest.anchor !== offset ||
          latest.head !== offset
        ) return;
        const current = findBlock(this.host.doc(), blockId);
        if (!current) return;
        const nextSource = current.source.slice(0, start) + item.insert +
          current.source.slice(offset);
        const hole = item.insert.indexOf("{}");
        const caret = start + (hole >= 0 ? hole + 1 : item.insert.length);
        this.suppressed = { blockId, offset: caret };
        this.host.recordInput();
        this.host.applySourceChange(
          blockId,
          nextSource,
          caret,
          caret,
          current.type === "math",
        );
      },
    );
  }

  destroy(): void {
    this.host.root.removeEventListener("keydown", this.keyHandler, true);
    this.popup.destroy();
  }
}
