import { findBlock } from "../model/document.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import { attachMathHost } from "../render/math-render.ts";

export interface InlineMathPreviewHost {
  root: HTMLElement;
  doc(): DocumentModel;
  selection(): SourceSelection | null;
}

function inlineMathAt(tokens: InlineToken[], offset: number): InlineToken | null {
  for (const token of tokens) {
    if (token.type !== "inlineMath") continue;
    const start = token.attrs.contentStart;
    const end = token.attrs.contentEnd;
    if (
      start !== undefined &&
      end !== undefined &&
      offset >= token.start &&
      offset <= token.end
    ) {
      return token;
    }
  }
  return null;
}

export class InlineMathPreviewController {
  private readonly card: HTMLElement;
  private readonly host: HTMLElement;
  private frame = 0;
  private readonly schedule = (): void => {
    if (this.frame) return;
    this.frame = window.requestAnimationFrame(() => {
      this.frame = 0;
      this.update();
    });
  };

  constructor(private readonly options: InlineMathPreviewHost) {
    this.card = document.createElement("div");
    this.card.className = "ne-math-preview ne-math-preview-floating";
    this.card.setAttribute("contenteditable", "false");
    this.card.setAttribute("aria-hidden", "true");
    this.host = document.createElement("div");
    this.host.className = "ne-math-preview-host";
    this.card.append(this.host);
    document.body.append(this.card);
    document.addEventListener("selectionchange", this.schedule);
    options.root.addEventListener("input", this.schedule, true);
    window.addEventListener("resize", this.schedule);
    window.addEventListener("scroll", this.schedule, true);
  }

  update(): void {
    const selection = this.options.selection();
    if (!selection || selection.anchor !== selection.head) {
      this.hide();
      return;
    }
    const doc = this.options.doc();
    if (!doc || !doc.blocks) {
      this.hide();
      return;
    }
    const block = findBlock(doc, selection.blockId);
    if (!block || block.type === "math" || block.type === "code") {
      this.hide();
      return;
    }
    const token = inlineMathAt(lexInline(block.source), selection.anchor);
    if (!token) {
      this.hide();
      return;
    }
    const source = block.source.slice(
      token.attrs.contentStart ?? token.start,
      token.attrs.contentEnd ?? token.end,
    ).trim();
    if (!source) {
      this.hide();
      return;
    }
    const blockElement = this.options.root.querySelector<HTMLElement>(
      `.ne-block[data-block-id="${selection.blockId}"]`,
    );
    const tokenElement = Array.from(
      blockElement?.querySelectorAll<HTMLElement>(
        ".ne-token.ne-inlineMath.ne-expanded",
      ) ?? [],
    ).find((item) => item.getAttribute("data-token-start") === String(token.start));
    if (!tokenElement) {
      this.hide();
      return;
    }
    const rect = tokenElement.getBoundingClientRect();
    attachMathHost(this.host, source, false);
    this.card.style.left = `${rect.left + rect.width / 2}px`;
    this.card.style.top = `${rect.bottom + 7}px`;
    this.card.classList.add("ne-math-preview-visible");
  }

  hide(): void {
    this.card.classList.remove("ne-math-preview-visible");
    this.host.classList.remove("ne-math-host");
  }

  destroy(): void {
    if (this.frame) window.cancelAnimationFrame(this.frame);
    document.removeEventListener("selectionchange", this.schedule);
    this.options.root.removeEventListener("input", this.schedule, true);
    window.removeEventListener("resize", this.schedule);
    window.removeEventListener("scroll", this.schedule, true);
    this.card.remove();
  }
}
