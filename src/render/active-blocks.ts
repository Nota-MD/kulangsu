import { diagramKind, isDiagramBlock, isMathFenceBlock } from "../model/block-types.ts";
import { mathFenceLine } from "../model/markers.ts";
import { hasBlockPrefix, stripPrefixSource } from "../model/prefix.ts";
import type { BlockNode } from "../model/types.ts";
import { appendSourceCodeMirror } from "./code-block.ts";
import { highlightCodeLines } from "./code-highlight.ts";
import { fenceInnerContent } from "./fence-content.ts";
import { attachFlowHost } from "./flow-render.ts";
import { attachHtmlHost, isInvisibleHtmlSource, type HtmlHostMediaOptions } from "./html-render.ts";
import { attachMathHost } from "./math-render.ts";
import { attachMermaidHost } from "./mermaid-render.ts";
import { attachSequenceHost } from "./sequence-render.ts";

export const EMPTY_MATH_BLOCK = "<Empty \\space Math \\space Block>";

function emptyMathSource(source: string): string {
  return source.trim().length > 0 ? source : EMPTY_MATH_BLOCK;
}

export function rawblockTooltip(doc: Document, label = "Math"): HTMLElement {
  const tooltip = doc.createElement("div");
  tooltip.className = "md-rawblock-tooltip md-rawblock-control ne-rawblock-tooltip";
  tooltip.setAttribute("contenteditable", "false");
  const name = doc.createElement("span");
  name.className = "md-rawblock-tooltip-name";
  name.setAttribute("data-label", label);
  const edit = doc.createElement("span");
  edit.className = "md-rawblock-tooltip-btn md-rawblock-tooltip-edit-btn";
  edit.setAttribute("aria-hidden", "true");
  const ok = doc.createElement("span");
  ok.className = "md-rawblock-tooltip-btn md-rawblock-tooltip-ok-btn";
  ok.setAttribute("aria-hidden", "true");
  tooltip.append(name, edit, ok);
  return tooltip;
}

function tagInput(doc: Document, side: "before" | "after"): HTMLElement {
  const input = doc.createElement("span");
  input.className = `md-math-tag-input ty-input ty-input-${side}`;
  input.setAttribute("contenteditable", "false");
  input.setAttribute("tabindex", "-1");
  return input;
}

function mathPreviewCard(doc: Document, source: string): HTMLElement {
  const card = doc.createElement("div");
  card.className = "code-tooltip ne-math-block-preview";
  card.setAttribute("contenteditable", "false");
  const preview = doc.createElement("div");
  preview.className = "md-mathjax-preview ne-edit-preview-host";
  const rendered = emptyMathSource(source);
  preview.setAttribute("data-math-source", rendered);
  attachMathHost(preview, rendered, true);
  card.append(preview);
  return card;
}

function hiddenNewline(doc: Document): HTMLSpanElement {
  const newline = doc.createElement("span");
  newline.className = "ne-meta ne-source-newline";
  newline.textContent = "\n";
  return newline;
}

function appendRawblockRow(
  doc: Document,
  panel: HTMLElement,
  className: string,
  marker: string,
  side: "before" | "after",
): void {
  const row = doc.createElement("div");
  row.className = `md-rawblock-control ${className}`;
  row.setAttribute("contenteditable", "false");
  row.textContent = marker;
  if (side === "before") row.append(tagInput(doc, "before"));
  else row.append(tagInput(doc, "after"));
  panel.append(row);
}

export function renderActiveHtmlBlock(
  doc: Document,
  element: HTMLElement,
  block: BlockNode,
  media?: HtmlHostMediaOptions,
): void {
  element.append(rawblockTooltip(doc, "HTML"));
  const panel = doc.createElement("div");
  panel.className = "md-htmlblock-panel md-rawblock-panel md-rawblock-control";
  panel.setAttribute("contenteditable", "false");
  const source = doc.createElement("div");
  source.className = "md-rawblock-input md-rawblock-control ne-html-source-input";
  source.setAttribute("contenteditable", "true");
  source.setAttribute("spellcheck", "false");
  const lines = highlightCodeLines(doc, block.source, "html");
  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0) source.append(doc.createTextNode("\n"));
    source.append(lines[index]!);
  }
  panel.append(source);
  const previewSource = hasBlockPrefix(block.attrs)
    ? stripPrefixSource(block.source, block.attrs) : block.source;
  if (previewSource.trim() && !isInvisibleHtmlSource(previewSource)) {
    const preview = doc.createElement("div");
    preview.className = "md-htmlblock-preview ne-html-preview";
    preview.setAttribute("contenteditable", "false");
    const host = doc.createElement("div");
    host.className = "ne-html-preview-host";
    attachHtmlHost(host, previewSource, true, false, media);
    preview.append(host);
    panel.append(preview);
  }
  element.append(panel);
}

export function renderActiveMathBlock(
  doc: Document,
  element: HTMLElement,
  block: BlockNode,
) {
  element.append(rawblockTooltip(doc));
  const lines = block.source.split("\n");
  const first = lines[0] ?? "";
  const last = lines[lines.length - 1] ?? "";
  const dollar = lines.length >= 2 && mathFenceLine(first) && mathFenceLine(last);
  const bracket = lines.length >= 2 &&
    first.trim() === "\\[" && last.trim() === "\\]";
  const separated = dollar || bracket;
  const inner = separated
    ? lines.slice(1, -1).join("\n")
    : block.source;
  const panel = doc.createElement("div");
  panel.className = "md-mathblock-panel md-rawblock-panel";
  if (separated) {
    appendRawblockRow(doc, panel, "md-rawblock-before", first, "before");
    panel.append(hiddenNewline(doc));
  }
  const input = doc.createElement("div");
  input.className = "md-rawblock-control md-rawblock-input md-mathblock-input";
  appendSourceCodeMirror(doc, input, inner, block, undefined, true, [], {
    lang: "latex",
    lineNumbers: true,
    startFrom: 1,
  });
  panel.append(input);
  if (separated) {
    panel.append(hiddenNewline(doc));
    appendRawblockRow(doc, panel, "md-rawblock-after", last, "after");
  }
  panel.append(mathPreviewCard(doc, inner));
  element.append(panel);
}

export function appendInactiveMathBlock(
  doc: Document,
  element: HTMLElement,
  innerSource: string,
): void {
  element.append(rawblockTooltip(doc));
  const container = doc.createElement("div");
  container.className = "md-math-container md-rawblock-container ne-math-container";
  container.setAttribute("contenteditable", "false");
  const rendered = emptyMathSource(innerSource);
  container.setAttribute("data-math-source", rendered);
  attachMathHost(container, rendered, true);
  element.append(container);
}

function diagramPanel(
  doc: Document,
  label: string,
): { panel: HTMLElement; preview: HTMLElement; error: HTMLElement } {
  const panel = doc.createElement("div");
  panel.className = "md-fences-adv-panel md-diagram-panel";
  panel.setAttribute("contenteditable", "false");
  const header = doc.createElement("div");
  header.className = "md-fences-adv-panel-header md-diagram-panel-header";
  if (label) header.setAttribute("data-label", label);
  const preview = doc.createElement("div");
  preview.className = "md-fences-adv-panel-preview md-diagram-panel-preview";
  const error = doc.createElement("div");
  error.className = "md-fences-adv-panel-error md-diagram-panel-error";
  panel.append(header, preview, error);
  return { panel, preview, error };
}

export function appendDiagramPreview(
  doc: Document,
  element: HTMLElement,
  block: BlockNode,
  innerSource: string,
): void {
  const label = String(block.attrs.lang ?? "mermaid") || "mermaid";
  const { panel, preview, error } = diagramPanel(doc, label);
  panel.classList.add("ne-diagram-block-preview");
  if (!innerSource.trim()) {
    const empty = doc.createElement("div");
    empty.className = "ne-edit-preview-empty";
    empty.setAttribute("data-empty", "Empty Diagram");
    preview.append(empty);
  } else {
    const host = doc.createElement("div");
    host.className = "ne-edit-preview-host";
    const kind = diagramKind(block);
    if (kind === "sequence") attachSequenceHost(host, innerSource);
    else if (kind === "flow") attachFlowHost(host, innerSource);
    else attachMermaidHost(host, innerSource);
    preview.append(host);
  }
  panel.append(error);
  element.append(panel);
  element.setAttribute("data-ne-preview-source", innerSource);
}

export function appendMathFencePreview(
  doc: Document,
  element: HTMLElement,
  innerSource: string,
): void {
  const { panel, preview } = diagramPanel(doc, "math");
  panel.classList.add("ne-math-block-preview", "md-fences-math-panel");
  const header = panel.firstElementChild as HTMLElement;
  header.setAttribute("data-label", "math");
  const host = doc.createElement("div");
  host.className = "ne-edit-preview-host";
  const rendered = emptyMathSource(innerSource);
  host.setAttribute("data-math-source", rendered);
  attachMathHost(host, rendered, true);
  preview.append(host);
  element.append(panel);
  element.setAttribute("data-ne-preview-source", innerSource);
}

export function appendInactiveMathFencePreview(
  doc: Document,
  element: HTMLElement,
  innerSource: string,
): void {
  const { panel, preview } = diagramPanel(doc, "");
  panel.classList.add("ne-math-fence-panel");
  const host = doc.createElement("div");
  host.className = "ne-edit-preview-host";
  const rendered = emptyMathSource(innerSource);
  host.setAttribute("data-math-source", rendered);
  attachMathHost(host, rendered, true);
  preview.append(host);
  element.append(panel);
}

export function appendInactiveDiagramPanel(
  doc: Document,
  element: HTMLElement,
  block: BlockNode,
  innerSource: string,
): void {
  const label = String(block.attrs.lang ?? "mermaid") || "mermaid";
  const { panel, preview } = diagramPanel(doc, label);
  const host = doc.createElement("div");
  host.className = "ne-edit-preview-host";
  const kind = diagramKind(block);
  if (kind === "sequence") attachSequenceHost(host, innerSource);
  else if (kind === "flow") attachFlowHost(host, innerSource);
  else attachMermaidHost(host, innerSource);
  preview.append(host);
  element.append(panel);
}

/**
 * Refresh the derived preview of an active code block in place while its
 * CodeMirror source editor stays mounted. Returns true when the preview
 * changed and its layout should be resynchronized.
 */
export function refreshActiveCodePreview(element: HTMLElement, block: BlockNode): boolean {
  if (block.type !== "code") return false;
  const math = isMathFenceBlock(block);
  const diagram = isDiagramBlock(block);
  if (!math && !diagram) return false;
  const inner = fenceInnerContent(block);
  if (element.getAttribute("data-ne-preview-source") === inner) return false;
  if (math) {
    const host = element.querySelector<HTMLElement>(
      ":scope > .md-fences-math-panel .ne-edit-preview-host",
    );
    if (!host) return false;
    const rendered = emptyMathSource(inner);
    host.setAttribute("data-math-source", rendered);
    attachMathHost(host, rendered, true);
  } else {
    const panel = element.querySelector<HTMLElement>(":scope > .md-fences-adv-panel");
    if (!panel) return false;
    panel.remove();
    appendDiagramPreview(element.ownerDocument, element, block, inner);
  }
  element.setAttribute("data-ne-preview-source", inner);
  return true;
}
