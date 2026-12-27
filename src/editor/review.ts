import { cloneDocument, ensureDocument } from "../model/document.ts";
import { parseDocument } from "../parse/block-parser.ts";
import type { BlockNode, DocumentModel, ImageRoot } from "../model/types.ts";
import type { SmartRenderOptions } from "../text/smart-render.ts";
import {
  buildRenderContexts,
  createBlockElement,
  updateBlockElement,
  type RenderContext,
} from "../render/block-renderer.ts";
import { diffBlockSteps, inlineDiff } from "./review-diff.ts";

export type ReviewMode = "diff" | "result";

export interface ReviewControllerOptions {
  readonly root: HTMLElement;
  readonly sourceDoc: () => DocumentModel;
  readonly documentDir?: string;
  readonly imageRootUrl?: string;
  readonly imageRoots?: ImageRoot[];
  readonly smartRender?: () => SmartRenderOptions | null | undefined;
}

const STYLE_ID = "ne-review-style";
const INLINE_TYPES = new Set([
  "paragraph", "heading", "listItem", "quote", "footnoteDef",
]);
const ATOMIC_SELECTOR = [
  ".ne-math-host", ".ne-html-host", ".ne-diagram-host",
  ".ne-mermaid-host", ".ne-sequence-host", ".ne-flow-host",
  "img", "svg", "canvas", "table", "pre", "hr",
].join(", ");

function ensureReviewStyle(): void {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.setAttribute("data-ne-review", "true");
  style.textContent = `
.ne-review-active > :not(.ne-review-root) { display: none !important; }
.ne-review-root { display: block; }
.ne-review-active, .ne-review-root .ne-block { cursor: default; }
.ne-review-del, .ne-review-del-block {
  color: var(--doc-fg, var(--text-color, inherit));
  background: var(--diff-del-bg, rgba(229, 115, 115, 0.22));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--danger, #d44) 45%, transparent);
  text-decoration: line-through;
  text-decoration-color: var(--danger, #d44);
  border-radius: 3px;
  box-decoration-break: clone;
  padding: 0 2px;
  margin: 0 1px;
}
.ne-review-del-block { display: block; padding: 0 4px; }
.ne-review-add, .ne-review-add-block {
  color: var(--doc-fg, var(--text-color, inherit));
  background: var(--diff-add-bg, rgba(110, 192, 138, 0.22));
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--success, #2f855a) 55%, transparent);
  text-decoration: underline;
  text-decoration-color: var(--success, #2f855a);
  text-underline-offset: 0.14em;
  border-radius: 3px;
  box-decoration-break: clone;
  padding: 0 2px;
  margin: 0 1px;
}
.ne-review-add-block { display: block; padding: 0 4px; }
.ne-review-result .ne-review-del, .ne-review-result .ne-review-del-block,
.ne-review-result .ne-review-add, .ne-review-result .ne-review-add-block {
  background: transparent;
  box-shadow: none;
  text-decoration: none;
  padding: 0;
  margin: 0;
}
`;
  document.head.append(style);
}

interface VisibleEntry {
  readonly node: Text;
  readonly start: number;
  readonly end: number;
}

function visibleEntries(root: HTMLElement): VisibleEntry[] {
  const entries: VisibleEntry[] = [];
  let offset = 0;
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    const node = current as Text;
    const parent = node.parentElement;
    const skipped = !parent ||
      Boolean(parent.closest(".ne-meta, .ne-task-toggle, script, style")) ||
      parent.closest(".ne-review-add") !== null;
    if (!skipped && node.data.length > 0) {
      entries.push({ node, start: offset, end: offset + node.data.length });
      offset += node.data.length;
    }
    current = walker.nextNode();
  }
  return entries;
}

function visibleText(root: HTMLElement): string {
  return visibleEntries(root).map((entry) => entry.node.data).join("");
}

function wrapRange(root: HTMLElement, from: number, to: number, className: string): void {
  if (to <= from) return;
  for (const entry of visibleEntries(root)) {
    const localFrom = Math.max(0, from - entry.start);
    const localTo = Math.min(entry.end - entry.start, to - entry.start);
    if (localFrom >= localTo) continue;
    let target = entry.node;
    if (localTo < target.data.length) target.splitText(localTo);
    if (localFrom > 0) target = target.splitText(localFrom);
    if (!target.parentNode) continue;
    const span = root.ownerDocument.createElement("span");
    span.className = className;
    target.parentNode.insertBefore(span, target);
    span.append(target);
  }
}

function insertAt(root: HTMLElement, offset: number, text: string, className: string): void {
  if (!text) return;
  const span = root.ownerDocument.createElement("span");
  span.className = className;
  span.textContent = text;
  const entries = visibleEntries(root);
  if (entries.length === 0) { root.append(span); return; }
  for (const entry of entries) {
    if (offset < entry.end || (offset === entry.start && entry.start === 0)) {
      let target = entry.node;
      const local = Math.max(0, Math.min(target.data.length, offset - entry.start));
      if (local > 0 && local < target.data.length) target = target.splitText(local);
      else if (local >= target.data.length) {
        target.parentNode?.insertBefore(span, target.nextSibling);
        return;
      }
      target.parentNode?.insertBefore(span, target);
      return;
    }
  }
  const last = entries[entries.length - 1]!;
  last.node.parentNode?.insertBefore(span, last.node.nextSibling);
}

function applyInlineReview(element: HTMLElement, oldText: string, newText: string): boolean {
  const parts = inlineDiff(oldText, newText);
  if (!parts || parts.length === 0) return false;
  if (!parts.some((part) => part.kind !== "same")) return false;
  const ordered = [...parts].sort((left, right) => {
    const leftAt = left.kind === "insert" ? left.at : left.from;
    const rightAt = right.kind === "insert" ? right.at : right.from;
    return rightAt - leftAt;
  });
  for (const part of ordered) {
    if (part.kind === "delete") wrapRange(element, part.from, part.to, "ne-review-del");
    else if (part.kind === "insert") insertAt(element, part.at, part.text, "ne-review-add");
  }
  return true;
}

export class ReviewController {
  private overlay: HTMLElement | null = null;
  private previousEditable: string | null = null;
  private active = false;
  private proposed: string | null = null;
  private mode: ReviewMode = "diff";

  constructor(private readonly options: ReviewControllerOptions) {
    ensureReviewStyle();
  }

  isActive(): boolean { return this.active; }

  show(proposedMarkdown: string, mode: ReviewMode = "diff"): void {
    this.proposed = proposedMarkdown;
    this.mode = mode === "result" ? "result" : "diff";
    this.open();
    this.render();
  }

  setMode(mode: ReviewMode): void {
    if (!this.active) return;
    this.mode = mode === "result" ? "result" : "diff";
    this.render();
  }

  close(): void {
    if (!this.active) return;
    if (this.overlay) { this.overlay.remove(); this.overlay = null; }
    this.options.root.classList.remove("ne-review-active");
    if (this.previousEditable === null) this.options.root.removeAttribute("contenteditable");
    else this.options.root.setAttribute("contenteditable", this.previousEditable);
    this.previousEditable = null;
    this.active = false;
    this.proposed = null;
  }

  destroy(): void { this.close(); }

  private open(): void {
    if (!this.active) {
      this.previousEditable = this.options.root.getAttribute("contenteditable");
      this.options.root.setAttribute("contenteditable", "false");
      this.options.root.classList.add("ne-review-active");
      this.active = true;
    }
    if (!this.overlay) {
      this.overlay = this.options.root.ownerDocument.createElement("div");
      this.overlay.className = "ne-review-root";
      this.overlay.setAttribute("contenteditable", "false");
      this.options.root.append(this.overlay);
    }
  }

  private render(): void {
    if (!this.overlay || this.proposed === null) return;
    this.overlay.classList.toggle("ne-review-diff", this.mode === "diff");
    this.overlay.classList.toggle("ne-review-result", this.mode === "result");
    this.overlay.replaceChildren();
    const sourceDoc = ensureDocument(cloneDocument(this.options.sourceDoc()));
    const targetDoc = ensureDocument(parseDocument(this.proposed));
    if (this.mode === "result") this.renderDocument(this.overlay, targetDoc);
    else this.renderDiff(this.overlay, sourceDoc, targetDoc);
  }

  private contexts(blocks: readonly BlockNode[]) {
    return buildRenderContexts([...blocks]);
  }

  private renderBlock(
    parent: HTMLElement,
    block: BlockNode,
    contexts: ReturnType<ReviewController["contexts"]>,
    className = "",
  ): HTMLElement {
    const element = createBlockElement(block);
    const context: RenderContext = {
      definitions: contexts.definitions,
      headings: contexts.headings,
      alertKind: contexts.alertKinds.get(block.id) ?? null,
      rowHeaders: contexts.rowHeaders.get(block.id) ?? false,
      footnotes: contexts.footnotes,
      smartRender: this.options.smartRender?.() ?? undefined,
      rootUrl: contexts.rootUrl,
      imageRoots: this.options.imageRoots ?? contexts.imageRoots,
      imageDocumentDir: this.options.documentDir,
      imageRootUrl: this.options.imageRootUrl ?? contexts.rootUrl,
    };
    updateBlockElement(element, block, new Set(), false, context);
    element.classList.add("ne-review-block");
    if (className) element.classList.add(className);
    element.setAttribute("contenteditable", "false");
    parent.append(element);
    return element;
  }

  private renderDocument(parent: HTMLElement, doc: DocumentModel): void {
    const contexts = this.contexts(doc.blocks);
    for (const block of doc.blocks) this.renderBlock(parent, block, contexts);
  }

  private renderDiff(parent: HTMLElement, source: DocumentModel, target: DocumentModel): void {
    const sourceContexts = this.contexts(source.blocks);
    const targetContexts = this.contexts(target.blocks);
    for (const step of diffBlockSteps(source.blocks, target.blocks)) {
      if (step.kind === "same") { this.renderBlock(parent, step.block, targetContexts); continue; }
      if (step.kind === "delete") {
        this.renderBlock(parent, step.block, sourceContexts, "ne-review-del-block");
        continue;
      }
      if (step.kind === "add") {
        this.renderBlock(parent, step.block, targetContexts, "ne-review-add-block");
        continue;
      }
      const oldElement = createBlockElement(step.oldBlock);
      const newElement = createBlockElement(step.newBlock);
      updateBlockElement(oldElement, step.oldBlock, new Set(), false, {
        definitions: sourceContexts.definitions,
        headings: sourceContexts.headings,
        alertKind: sourceContexts.alertKinds.get(step.oldBlock.id) ?? null,
        rowHeaders: sourceContexts.rowHeaders.get(step.oldBlock.id) ?? false,
        footnotes: sourceContexts.footnotes,
        smartRender: this.options.smartRender?.() ?? undefined,
      });
      updateBlockElement(newElement, step.newBlock, new Set(), false, {
        definitions: targetContexts.definitions,
        headings: targetContexts.headings,
        alertKind: targetContexts.alertKinds.get(step.newBlock.id) ?? null,
        rowHeaders: targetContexts.rowHeaders.get(step.newBlock.id) ?? false,
        footnotes: targetContexts.footnotes,
        smartRender: this.options.smartRender?.() ?? undefined,
      });
      const inline = INLINE_TYPES.has(step.oldBlock.type) &&
        INLINE_TYPES.has(step.newBlock.type) &&
        !oldElement.querySelector(ATOMIC_SELECTOR) &&
        !newElement.querySelector(ATOMIC_SELECTOR);
      const oldText = visibleText(oldElement);
      const newText = visibleText(newElement);
      if (inline && oldText && newText && applyInlineReview(oldElement, oldText, newText)) {
        oldElement.classList.add("ne-review-block");
        oldElement.setAttribute("contenteditable", "false");
        parent.append(oldElement);
      } else {
        oldElement.classList.add("ne-review-block", "ne-review-del-block");
        newElement.classList.add("ne-review-block", "ne-review-add-block");
        oldElement.setAttribute("contenteditable", "false");
        newElement.setAttribute("contenteditable", "false");
        parent.append(oldElement, newElement);
      }
    }
  }
}
