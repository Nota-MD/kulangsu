import {
  fenceEnd,
  fenceHeaderParts,
  fenceStart,
} from "../model/markers.ts";
import { isDiagramBlock } from "../model/block-types.ts";
import type { BlockNode } from "../model/types.ts";
import { hasBlockPrefix, splitBlockLines } from "../model/prefix.ts";
import {
  highlightCodeLines,
  parseFenceNumberOptions,
} from "./code-highlight.ts";

export interface CodeRenderContext {
  showLineNumbers?: boolean;
}

export function fenceLineNumbersEnabled(
  block: BlockNode,
  context?: CodeRenderContext,
): boolean {
  const parsed = parseFenceNumberOptions(String(block.attrs.info ?? ""));
  return Boolean(context?.showLineNumbers) || parsed.lineNumbers;
}

function hiddenSpan(doc: Document, className: string, text: string): HTMLSpanElement {
  const span = doc.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}

export function renderFenceHeader(
  doc: Document,
  element: HTMLElement,
  block: BlockNode,
): boolean {
  if (block.type !== "code") return false;
  if (hasBlockPrefix(block.attrs)) return false;
  const parts = fenceHeaderParts(block.source);
  if (!parts) return false;
  if (parts.leading) element.append(doc.createTextNode(parts.leading));
  const wrap = doc.createElement("span");
  wrap.className = "ne-block-like md-block-like";
  wrap.setAttribute("mdlike", "fences");
  const marker = doc.createElement("span");
  marker.className = "md-blockmeta";
  marker.textContent = parts.marker;
  const lang = doc.createElement("span");
  lang.className = "md-lang";
  lang.textContent = parts.info;
  wrap.append(marker, lang);
  element.append(wrap);
  return true;
}

function fenceLanguageLabel(block: BlockNode): string {
  const info = String(block.attrs.info ?? "").trim();
  const token = info.split(/\s+/, 1)[0] ?? "";
  if (!token || token.startsWith("{")) return "";
  return token;
}

function languageTooltip(doc: Document, block: BlockNode): HTMLElement {
  const tooltip = doc.createElement("div");
  tooltip.className = "code-tooltip md-tooltip-remove ne-code-tooltip";
  tooltip.setAttribute("align", "right");
  tooltip.setAttribute("contenteditable", "false");
  const input = doc.createElement("input");
  input.type = "text";
  input.className = "ty-input ty-input-after ty-cm-lang-input";
  input.value = fenceLanguageLabel(block);
  input.placeholder = "Code language";
  input.spellcheck = false;
  input.autocomplete = "off";
  input.setAttribute("aria-label", "Code language");
  input.setAttribute("tabindex", "-1");
  tooltip.append(input);
  return tooltip;
}

export interface CodeMirrorOverride {
  lang?: string;
  lineNumbers?: boolean;
  startFrom?: number;
}

export function appendSourceCodeMirror(
  doc: Document,
  element: HTMLElement,
  content: string,
  block: BlockNode,
  context: CodeRenderContext | undefined,
  active: boolean,
  linePrefixes: string[] = [],
  override: CodeMirrorOverride = {},
): void {
  const declared = String(block.attrs.lang ?? "");
  const lang = override.lang ?? (isDiagramBlock(block) ? "mermaid" : declared);
  const parsed = parseFenceNumberOptions(String(block.attrs.info ?? ""));
  const lineNumbers = override.lineNumbers ?? fenceLineNumbersEnabled(block, context);
  const fragments = highlightCodeLines(doc, content, lang);
  const trailingNewline = content.endsWith("\n");
  const visual = trailingNewline ? fragments.slice(0, -1) : fragments;
  const lines = visual.length > 0 ? visual : [doc.createDocumentFragment()];
  const firstNumber = override.startFrom ?? parsed.startFrom;
  const digits = String(Math.max(1, firstNumber + lines.length - 1)).length;
  const gutterContent = `calc(${digits} * 0.58em + 1.32em)`;
  const gutterTotal = `calc(${digits} * 0.58em + 1.32em + 1px)`;
  const numberWidth = `calc(${digits} * 0.58em + 1.32em - 8px)`;

  const cm = doc.createElement("div");
  cm.className = "CodeMirror cm-s-inner cm-s-null-scroll CodeMirror-wrap";
  cm.setAttribute("lang", declared);
  if (active) cm.classList.add("CodeMirror-focused");
  if (lineNumbers) {
    const gutters = doc.createElement("div");
    gutters.className = "CodeMirror-gutters";
    gutters.style.width = gutterContent;
    const gutter = doc.createElement("div");
    gutter.className = "CodeMirror-gutter CodeMirror-linenumbers";
    gutters.append(gutter);
    cm.append(gutters);
  }
  const scroll = doc.createElement("div");
  scroll.className = "CodeMirror-scroll";
  const sizer = doc.createElement("div");
  sizer.className = "CodeMirror-sizer";
  if (lineNumbers) sizer.style.marginLeft = gutterTotal;
  const linesEl = doc.createElement("div");
  linesEl.className = "CodeMirror-lines";
  linesEl.setAttribute("role", "presentation");
  const codeEl = doc.createElement("div");
  codeEl.className = "CodeMirror-code";
  codeEl.setAttribute("role", "presentation");

  for (let index = 0; index < lines.length; index += 1) {
    const line = doc.createElement("pre");
    line.className = "CodeMirror-line";
    line.setAttribute("role", "presentation");
    if (lineNumbers) {
      const wrapper = doc.createElement("div");
      wrapper.className = "CodeMirror-gutter-wrapper";
      wrapper.setAttribute("contenteditable", "false");
      wrapper.style.left = `calc(-1 * ${gutterTotal})`;
      wrapper.style.width = numberWidth;
      const number = doc.createElement("div");
      number.className = "CodeMirror-linenumber CodeMirror-gutter-elt";
      number.setAttribute("data-line-number", String(firstNumber + index));
      number.setAttribute("aria-hidden", "true");
      number.style.width = "100%";
      wrapper.append(number);
      line.append(wrapper);
    }
    const span = doc.createElement("span");
    span.setAttribute("role", "presentation");
    const linePrefix = linePrefixes[index] ?? "";
    if (linePrefix) {
      span.append(hiddenSpan(doc, "ne-meta ne-code-prefix", linePrefix));
    }
    span.append(lines[index]!);
    if (lines[index]!.childNodes.length === 0) span.append(doc.createElement("br"));
    line.append(span);
    codeEl.append(line);
    if (index < lines.length - 1 || trailingNewline) {
      codeEl.append(
        hiddenSpan(doc, "ne-meta ne-code-newline", "\n"),
      );
    }
  }
  linesEl.append(codeEl);
  sizer.append(linesEl);
  scroll.append(sizer);
  cm.append(scroll);
  element.append(cm);
}

export function appendCodeFence(
  doc: Document,
  element: HTMLElement,
  block: BlockNode,
  context: CodeRenderContext | undefined,
  active: boolean,
): void {
  const source = block.source;
  const layout = splitBlockLines(source, block.attrs);
  const rawLines = layout.rawLines;
  const lines = layout.lines;
  const prefixes = layout.prefixes;
  const firstRaw = rawLines[0] ?? "";
  const first = lines[0] ?? "";
  const opener = fenceStart(first);
  if (!opener) {
    element.append(doc.createTextNode(source));
    return;
  }
  if (lines.length === 1) {
    element.append(hiddenSpan(doc, "ne-meta ne-fence", source));
    element.append(doc.createElement("br"));
    return;
  }
  const lastRaw = rawLines[rawLines.length - 1] ?? "";
  const last = lines[lines.length - 1] ?? "";
  const closed = lines.length >= 2 && fenceEnd(last, opener);
  element.append(hiddenSpan(doc, "ne-meta ne-fence", `${firstRaw}\n`));
  const openerIndent = /^ */.exec(first)?.[0]?.length ?? 0;
  const stripLine = (
    line: string,
    prefix: string,
  ): { line: string; prefix: string } => {
    let count = 0;
    while (count < openerIndent && line[count] === " ") count += 1;
    return { line: line.slice(count), prefix: prefix + line.slice(0, count) };
  };
  if (closed) {
    const middle: string[] = [];
    const middlePrefixes: string[] = [];
    for (let index = 1; index < lines.length - 1; index += 1) {
      const stripped = stripLine(lines[index] ?? "", prefixes[index] ?? "");
      middle.push(stripped.line);
      middlePrefixes.push(stripped.prefix);
    }
    const content = middle.length > 0 ? `${middle.join("\n")}\n` : "";
    appendSourceCodeMirror(
      doc, element, content, block, context, active, middlePrefixes,
    );
    element.append(hiddenSpan(doc, "ne-meta ne-fence", lastRaw));
  } else {
    const middle: string[] = [];
    const middlePrefixes: string[] = [];
    for (let index = 1; index < lines.length; index += 1) {
      const stripped = stripLine(lines[index] ?? "", prefixes[index] ?? "");
      middle.push(stripped.line);
      middlePrefixes.push(stripped.prefix);
    }
    appendSourceCodeMirror(
      doc,
      element,
      middle.join("\n"),
      block,
      context,
      active,
      middlePrefixes,
    );
  }
  if (active) element.append(languageTooltip(doc, block));
}
