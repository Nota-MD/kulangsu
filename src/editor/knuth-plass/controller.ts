import {
  currentDocumentSelection,
  pointAtSourceOffset,
} from "../dom-selection.ts";
import { applyKpPlan, clearKpLayout } from "./dom.ts";
import { measureParagraphElement } from "./measure.ts";
import { buildKpItems, solveKp } from "./solver.ts";
import type { KpPlan } from "./types.ts";

const KP_BLOCK_TYPES = new Set([
  "paragraph",
  "heading",
  "quote",
  "listItem",
  "footnoteDef",
]);

interface CachedPlan {
  readonly signature: string;
  readonly plan: KpPlan | null;
}

export interface KpControllerOptions {
  readonly root: HTMLElement;
  readonly enabled: () => boolean;
  readonly composing: () => boolean;
}

interface SavedSelection {
  readonly anchorBlockId: string;
  readonly anchorOffset: number;
  readonly headBlockId: string;
  readonly headOffset: number;
}

function blockById(root: HTMLElement, blockId: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(
    `.ne-block[data-block-id="${blockId}"]`,
  );
}

function saveSelection(root: HTMLElement): SavedSelection | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  if (!selection.anchorNode || !root.contains(selection.anchorNode)) {
    return null;
  }
  const range = currentDocumentSelection(root);
  if (!range) return null;
  return {
    anchorBlockId: range.anchor.blockId,
    anchorOffset: range.anchor.offset,
    headBlockId: range.head.blockId,
    headOffset: range.head.offset,
  };
}

function restoreSelection(root: HTMLElement, saved: SavedSelection): void {
  const anchorBlock = blockById(root, saved.anchorBlockId);
  const headBlock = blockById(root, saved.headBlockId);
  if (!anchorBlock || !headBlock) return;
  const anchor = pointAtSourceOffset(
    anchorBlock,
    Math.max(0, Math.min(anchorBlock.textContent?.length ?? 0, saved.anchorOffset)),
  );
  const head = pointAtSourceOffset(
    headBlock,
    Math.max(0, Math.min(headBlock.textContent?.length ?? 0, saved.headOffset)),
  );
  const selection = root.ownerDocument.getSelection();
  if (!selection) return;
  try {
    selection.setBaseAndExtent(anchor.node, anchor.offset, head.node, head.offset);
  } catch {
    // Selection restoration is best effort.
  }
}

export class KpLayoutController {
  private readonly cache = new WeakMap<HTMLElement, CachedPlan>();
  private readonly cleanups: Array<() => void> = [];
  private frame = 0;
  private destroyed = false;
  private width = -1;

  constructor(private readonly options: KpControllerOptions) {
    const { root } = options;
    this.width = root.clientWidth;
    const onResize = (): void => {
      if (root.clientWidth === this.width) return;
      this.width = root.clientWidth;
      this.scheduleRefresh();
    };
    const onAtom = (): void => this.scheduleRefresh();
    window.addEventListener("resize", onResize, { passive: true });
    root.addEventListener("ne-math-rendered", onAtom);
    root.addEventListener("load", onAtom, true);
    this.cleanups.push(
      () => window.removeEventListener("resize", onResize),
      () => root.removeEventListener("ne-math-rendered", onAtom),
      () => root.removeEventListener("load", onAtom, true),
    );

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(onResize);
      observer.observe(root);
      this.cleanups.push(() => observer.disconnect());
    }

    if (typeof MutationObserver !== "undefined") {
      const observer = new MutationObserver(() => this.scheduleRefresh());
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "style", "data-ui-mode", "data-ui-style"],
      });
      observer.observe(document.head, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      this.cleanups.push(() => observer.disconnect());
    }

    const fonts = document.fonts;
    if (fonts && typeof fonts.addEventListener === "function") {
      const onFonts = (): void => this.scheduleRefresh();
      fonts.addEventListener("loadingdone", onFonts);
      this.cleanups.push(() => fonts.removeEventListener("loadingdone", onFonts));
    }
  }

  update(blocks: Iterable<HTMLElement>): void {
    if (this.destroyed) return;
    for (const block of blocks) this.applyBlock(block);
  }

  refreshAll(): void {
    if (this.destroyed) return;
    const { root, composing } = this.options;
    if (composing()) return;
    const saved = saveSelection(root);
    const blocks = root.querySelectorAll<HTMLElement>(".ne-block");
    for (const block of Array.from(blocks)) this.applyBlock(block);
    if (saved) restoreSelection(root, saved);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    for (const block of Array.from(this.options.root.querySelectorAll(".ne-kp-block"))) {
      clearKpLayout(block as HTMLElement);
    }
  }

  private scheduleRefresh(): void {
    if (this.destroyed || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.destroyed) this.refreshAll();
    });
  }

  private applyBlock(block: HTMLElement): void {
    const type = block.getAttribute("data-block-type") ?? "";
    const kpClass = block.classList.contains("ne-kp-block");
    if (!KP_BLOCK_TYPES.has(type)) {
      if (kpClass) clearKpLayout(block);
      this.cache.delete(block);
      return;
    }
    if (
      !this.options.enabled() || this.options.composing() ||
      block.querySelector(".ne-expanded")
    ) {
      if (kpClass) clearKpLayout(block);
      return;
    }
    const pendingMath = Array.from(
      block.querySelectorAll<HTMLElement>(".ne-math-host"),
    ).some((host) => !host.shadowRoot?.querySelector("mjx-container, math"));
    if (pendingMath) {
      if (kpClass) clearKpLayout(block);
      return;
    }
    if (kpClass) clearKpLayout(block);
    const measured = measureParagraphElement(block);
    if (!measured) {
      this.cache.delete(block);
      return;
    }
    let cached = this.cache.get(block);
    let plan: KpPlan | null;
    if (!cached || cached.signature !== measured.signature) {
      plan = solveKp(
        buildKpItems(measured.units),
        measured.contentWidth,
        measured.firstIndent,
        measured.alignment,
        { allowOverfull: false },
      );
      cached = { signature: measured.signature, plan };
      this.cache.set(block, cached);
    } else {
      plan = cached.plan;
    }
    if (!plan || plan.lines.length <= 1) {
      if (kpClass) clearKpLayout(block);
      return;
    }
    applyKpPlan(block, plan);
  }
}
