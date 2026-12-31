import type { Extension } from "@codemirror/state";
import { ViewPlugin, type ViewUpdate } from "@codemirror/view";
import type { EditorView } from "@codemirror/view";

const CARET_VISIBLE = "ne-code-caret-visible";

/**
 * Draw a font-proportional caret for fenced code blocks. CodeMirror's own
 * caret takes its height from the browser's text-range rect, which varies by
 * engine and font and can sit off-center in an empty line; this uses the
 * same clamped height as the legacy Nota editor so active and empty code
 * lines share one pixel geometry.
 */
export function codeCaretExtension(): Extension {
  return ViewPlugin.fromClass(class {
    private readonly caret: HTMLElement;
    private resizeObserver: ResizeObserver | null = null;
    private frame = 0;
    private destroyed = false;
    private readonly onLayout = () => this.schedule();

    constructor(private readonly view: EditorView) {
      const caret = document.createElement("div");
      caret.className = "ne-code-caret";
      caret.setAttribute("aria-hidden", "true");
      view.dom.append(caret);
      this.caret = caret;
      view.contentDOM.addEventListener("focusin", this.onLayout);
      view.contentDOM.addEventListener("focusout", this.onLayout);
      view.scrollDOM.addEventListener("scroll", this.onLayout, { passive: true });
      window.addEventListener("resize", this.onLayout);
      if (typeof ResizeObserver !== "undefined") {
        this.resizeObserver = new ResizeObserver(this.onLayout);
        this.resizeObserver.observe(view.dom);
      }
      this.schedule();
    }

    update(update: ViewUpdate): void {
      if (
        update.selectionSet || update.docChanged ||
        update.geometryChanged || update.focusChanged
      ) {
        this.schedule();
      }
    }

    private schedule(): void {
      if (this.destroyed || this.frame) return;
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        if (!this.destroyed) this.draw();
      });
    }

    private lineElement(position: number, side: -1 | 1): HTMLElement | null {
      try {
        const dom = this.view.domAtPos(position, side);
        const node = dom.node.nodeType === Node.ELEMENT_NODE
          ? dom.node
          : dom.node.parentNode;
        return node instanceof Element
          ? node.closest<HTMLElement>(".cm-line")
          : null;
      } catch {
        return null;
      }
    }

    private hide(): void {
      this.caret.classList.remove(CARET_VISIBLE);
    }

    private draw(): void {
      const view = this.view;
      if (!view.dom.isConnected) return;
      const selection = view.state.selection.main;
      if (!selection.empty) {
        this.hide();
        return;
      }
      const coords = view.coordsAtPos(selection.head, selection.assoc || 1);
      if (!coords) {
        this.hide();
        return;
      }
      const editor = view.dom.getBoundingClientRect();
      if (coords.bottom < editor.top || coords.top > editor.bottom) {
        this.hide();
        return;
      }
      const fontSize = Number.parseFloat(
        getComputedStyle(view.contentDOM).fontSize,
      ) || 16;
      let naturalTop = coords.top;
      let naturalHeight = Math.max(1, coords.bottom - coords.top);
      const assoc = selection.assoc < 0 ? -1 : 1;
      const line = this.lineElement(selection.head, assoc);
      if (line) {
        const lineRect = line.getBoundingClientRect();
        const lineHeight = Number.parseFloat(getComputedStyle(line).lineHeight) ||
          lineRect.height;
        if (lineRect.height <= lineHeight * 1.5 + 1) {
          naturalTop = lineRect.top;
          naturalHeight = Math.max(1, lineRect.height);
        }
      }
      const height = Math.max(1, Math.min(naturalHeight, fontSize * 1.25));
      const top = naturalTop - editor.top + (naturalHeight - height) / 2;
      const left = Math.max(
        0,
        Math.min(coords.left - editor.left, Math.max(0, editor.width - 1)),
      );
      this.caret.style.left = `${left}px`;
      this.caret.style.top = `${top}px`;
      this.caret.style.height = `${height}px`;
      const active = view.root.activeElement === view.contentDOM;
      if (view.hasFocus || active) this.caret.classList.add(CARET_VISIBLE);
      else this.hide();
    }

    destroy(): void {
      this.destroyed = true;
      if (this.frame) cancelAnimationFrame(this.frame);
      this.view.contentDOM.removeEventListener("focusin", this.onLayout);
      this.view.contentDOM.removeEventListener("focusout", this.onLayout);
      this.view.scrollDOM.removeEventListener("scroll", this.onLayout);
      window.removeEventListener("resize", this.onLayout);
      this.resizeObserver?.disconnect();
      this.caret.remove();
    }
  });
}
