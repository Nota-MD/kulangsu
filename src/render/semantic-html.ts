import type { DocumentModel } from "../model/types.ts";
import { lexInline } from "../parse/inline-lexer.ts";
import { alertLabel, normalizeAlertKind, parseLinkDefinitionLine } from "../parse/reference.ts";
import { renderInline } from "./inline-render.ts";
import {
  decodeCommonMark, firstInfoWord, normalizeCodeSpan, normalizeHref,
} from "../parse/commonmark.ts";
import { rawInlinePlaceholder } from "./export-raw.ts";
import { normalizeExportLists, normalizeIndentedCode } from "./export-lists.ts";
import { normalizeExportImages } from "../export/image-export.ts";

const SHADOW_HOSTS = [
  ".ne-math-host",
  ".ne-diagram-host",
  ".ne-mermaid-host",
  ".ne-sequence-host",
  ".ne-flow-host",
  ".ne-html-host",
  ".ne-toc-host",
].join(", ");
export function sanitizeExportHtml(raw: string, doc: Document): Node[] {
  const template = doc.createElement("template");
  template.innerHTML = raw;
  for (const script of Array.from(template.content.querySelectorAll("script"))) {
    script.remove();
  }
  for (const element of Array.from(template.content.querySelectorAll("*"))) {
    for (const attr of Array.from(element.attributes)) {
      if (/^on/i.test(attr.name)) element.removeAttribute(attr.name);
      if (
        /^\s*javascript:/i.test(attr.value) &&
        (attr.name === "href" || attr.name === "src" || attr.name === "xlink:href")
      ) {
        element.removeAttribute(attr.name);
      }
    }
    if (element.tagName.toLowerCase() === "iframe") {
      element.setAttribute(
        "sandbox",
        "allow-scripts allow-forms allow-popups allow-modals allow-presentation allow-same-origin",
      );
    }
  }
  return Array.from(template.content.childNodes).map((node) => node.cloneNode(true));
}

export function rawHtmlNodes(host: HTMLElement): Node[] | null {
  if (!host.classList.contains("ne-html-host") || host.classList.contains("ne-toc-host")) {
    return null;
  }
  if (!host.closest(".ne-html-block, .md-html-inline")) return null;
  const meta = host.previousElementSibling;
  if (!meta || !meta.classList.contains("ne-meta")) return null;
  const raw = meta.textContent ?? "";
  if (!raw) return null;
  return sanitizeExportHtml(raw, host.ownerDocument ?? window.document);
}
function shadowContent(host: HTMLElement): Node[] {
  const rawNodes = rawHtmlNodes(host);
  if (rawNodes) return rawNodes;
  const shadow = host.shadowRoot;
  if (!shadow) return [];
  const output: Node[] = [];
  for (const child of Array.from(shadow.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      const element = child as Element;
      if (element.tagName === "STYLE") continue;
      if (element.classList.contains("ne-shadow-html")) {
        for (const inner of Array.from(element.childNodes)) {
          output.push(inner.cloneNode(true));
        }
        continue;
      }
    }
    output.push(child.cloneNode(true));
  }
  return output;
}

export function unwrapShadowHosts(root: ParentNode): void {
  for (const host of Array.from(root.querySelectorAll<HTMLElement>(SHADOW_HOSTS))) {
    const nodes = shadowContent(host);
    if (nodes.length === 0) continue;
    if (host.classList.contains("ne-math-host") &&
      host.getAttribute("data-display") === "true") {
      const wrapper = host.ownerDocument.createElement("div");
      wrapper.className = "md-math-block";
      wrapper.append(...nodes);
      host.replaceWith(wrapper);
    } else if (host.classList.contains("ne-diagram-host")) {
      const wrapper = host.ownerDocument.createElement("div");
      wrapper.className = "md-diagram";
      wrapper.append(...nodes);
      host.replaceWith(wrapper);
    } else {
      host.replaceWith(...nodes);
    }
  }
}
function codeLineText(line: HTMLElement): string {
  let text = "";
  for (const node of Array.from(line.childNodes)) {
    if (node instanceof Element && node.classList.contains("ne-meta")) continue;
    text += node.textContent ?? "";
  }
  return text;
}

function codeTextFromFence(fence: HTMLElement): string {
  const lines = Array.from(fence.querySelectorAll<HTMLElement>(".CodeMirror-line"));
  if (lines.length > 0) {
    return lines.map((line) => codeLineText(line)).join("\n");
  }
  return fence.textContent ?? "";
}

function languageFromFence(fence: HTMLElement): string {
  const lang = fence.getAttribute("data-lang") ??
    fence.getAttribute("lang") ?? "";
  return lang.split(/\s+/, 1)[0] ?? "";
}
function convertCodeFences(root: ParentNode): void {
  const document = root.ownerDocument ?? window.document;
  for (const mirror of Array.from(root.querySelectorAll<HTMLElement>(".CodeMirror"))) {
    if (mirror.closest(".md-fences")) continue;
    const code = Array.from(mirror.querySelectorAll<HTMLElement>(".CodeMirror-line"))
      .map((line) => codeLineText(line))
      .join("\n");
    const pre = document.createElement("pre");
    const codeEl = document.createElement("code");
    codeEl.textContent = code;
    pre.append(codeEl);
    mirror.replaceWith(pre);
  }
  for (const fence of Array.from(root.querySelectorAll<HTMLElement>(".md-fences"))) {
    const code = codeTextFromFence(fence);
    const lang = languageFromFence(fence);
    const pre = document.createElement("pre");
    const codeEl = document.createElement("code");
    codeEl.className = lang ? `language-${lang}` : "";
    codeEl.textContent = code;
    pre.append(codeEl);
    fence.replaceWith(pre);
  }
}

function literalizeGlyphs(root: ParentNode): void {
  const document = root.ownerDocument ?? window.document;
  for (const glyph of Array.from(root.querySelectorAll<HTMLElement>(".ne-emoji-glyph"))) {
    const value = glyph.getAttribute("data-emoji") ?? glyph.textContent ?? "";
    glyph.replaceWith(document.createTextNode(value));
  }
  for (const glyph of Array.from(root.querySelectorAll<HTMLElement>(".ne-entity-glyph"))) {
    const value = glyph.getAttribute("data-entity") ?? glyph.textContent ?? "";
    glyph.replaceWith(document.createTextNode(value));
  }
  for (const sup of Array.from(root.querySelectorAll<HTMLElement>("sup.md-footnote"))) {
    const label = sup.getAttribute("data-label") ?? sup.textContent ?? "";
    const next = document.createElement("sup");
    next.className = "md-footnote-ref";
    next.textContent = label;
    sup.replaceWith(next);
  }
  for (const container of Array.from(
    root.querySelectorAll<HTMLElement>(".md-alert-text-container"),
  )) {
    const kind = container.getAttribute("data-text") ??
      container.className.match(/md-alert-text-([a-z]+)/)?.[1] ?? "note";
    const label = kind.slice(0, 1).toUpperCase() + kind.slice(1);
    const title = document.createElement("span");
    title.className = "md-alert-title";
    const strong = document.createElement("strong");
    strong.textContent = label;
    title.append(strong);
    container.replaceWith(title);
  }
  for (const def of Array.from(
    root.querySelectorAll<HTMLElement>(".md-footnote-definition"),
  )) {
    const label = def.getAttribute("data-label") ?? "";
    if (!label) continue;
    const prefix = document.createElement("span");
    prefix.className = "md-footnote-label";
    prefix.textContent = `[${label}] `;
    def.prepend(prefix);
  }
  for (const name of Array.from(root.querySelectorAll<HTMLElement>(".md-def-name"))) {
    name.classList.remove("md-def-name");
  }
  for (const title of Array.from(root.querySelectorAll<HTMLElement>(".md-def-title"))) {
    title.classList.remove("md-def-title");
  }
}
function convertTaskToggles(root: ParentNode): void {
  const document = root.ownerDocument ?? window.document;
  for (const button of Array.from(root.querySelectorAll(".ne-task-toggle"))) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.disabled = true;
    input.checked = button.getAttribute("data-checked") === "true";
    button.replaceWith(input);
  }
}

function simplifyClassesAndAttributes(root: ParentNode): void {
  for (const element of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
    for (const attr of Array.from(element.attributes)) {
      if (
        attr.name === "contenteditable" || attr.name === "spellcheck" ||
        attr.name === "draggable" || attr.name.startsWith("data-token-") ||
        attr.name === "data-kind" || attr.name === "data-block-id" ||
        attr.name === "data-block-type" || attr.name === "data-type" ||
        attr.name === "data-order" || attr.name === "data-ordered" ||
        attr.name === "data-task" || attr.name === "data-checked" ||
        attr.name === "data-depth" || attr.name === "data-lang" ||
        attr.name === "data-info" || attr.name === "data-github-alert" ||
        attr.name === "data-alert-body" || attr.name === "data-label" ||
        attr.name === "data-html-block" || attr.name === "data-display" ||
        attr.name === "mdlike" || attr.name === "align" ||
        attr.name === "role" || attr.name === "aria-hidden" ||
        attr.name === "aria-label" || attr.name === "tabindex"
      ) {
        element.removeAttribute(attr.name);
      }
    }
    const kept = Array.from(element.classList).filter(
      (name) => !name.startsWith("ne-") && name !== "CodeMirror-line" &&
        name !== "CodeMirror-code" && name !== "CodeMirror-lines",
    );
    if (kept.length > 0) element.className = kept.join(" ");
    else element.removeAttribute("class");
  }
}

function cleanClipboardTree(root: HTMLElement, doc: DocumentModel): void {
  const document = root.ownerDocument;
  for (const expanded of Array.from(root.querySelectorAll(".ne-expanded"))) {
    const raw = expanded.textContent ?? "";
    if (!raw) {
      expanded.remove();
      continue;
    }
    const tokens = lexInline(raw);
    const fragment = renderInline(document, raw, tokens, { expanded: new Set() });
    const wrapper = document.createElement("div");
    wrapper.append(fragment);
    expanded.replaceWith(...Array.from(wrapper.childNodes));
  }
  for (const element of Array.from(root.querySelectorAll("p, div"))) {
    if (element.children.length > 0) continue;
    const match = /^>\s*\[!([A-Za-z][A-Za-z0-9_-]*)\]\s*(.*)$/.exec(
      (element.textContent ?? "").trim(),
    );
    if (!match) continue;
    const kind = normalizeAlertKind(match[1] ?? "");
    if (!kind) continue;
    const label = (match[2] ?? "").trim() || alertLabel(kind);
    const title = document.createElement("span");
    title.className = "md-alert-title";
    const strong = document.createElement("strong");
    strong.textContent = label;
    title.append(strong);
    element.replaceWith(title);
  }
  convertTaskToggles(root);
  unwrapShadowHosts(root);
  convertCodeFences(root);
  for (const element of Array.from(root.querySelectorAll(
    ".ne-meta, .ne-image-actions, .code-tooltip, .md-rawblock-tooltip, " +
    ".ne-table-toolbar, .ne-table-delimiter, .ne-table-button, " +
    ".ne-image-button, .CodeMirror-gutters",
  ))) {
    element.remove();
  }
  for (const item of Array.from(
    root.querySelectorAll<HTMLElement>(".md-list-item > .ne-block.ne-list-item"),
  )) {
    const wrapper = item.parentElement;
    if (!wrapper) continue;
    item.replaceWith(...Array.from(item.childNodes));
  }
  for (const row of Array.from(root.querySelectorAll(".ne-table-wrap"))) {
    row.replaceWith(...Array.from(row.childNodes));
  }
  literalizeGlyphs(root);
  flattenNestedStrong(root);
  simplifyClassesAndAttributes(root);
  void doc;
}

export function clipboardHtmlFromElement(
  container: HTMLElement,
  doc: DocumentModel,
): string {
  cleanClipboardTree(container, doc);
  return container.innerHTML;
}

export function clipboardHtmlFromFragment(
  fragment: DocumentFragment,
  doc: DocumentModel,
): string {
  const container = document.createElement("div");
  container.append(fragment);
  return clipboardHtmlFromElement(container, doc);
}


function convertRawInlineHtml(root: HTMLElement): void {
  const document = root.ownerDocument;
  for (const token of Array.from(root.querySelectorAll<HTMLElement>(".ne-token.ne-html"))) {
    if (!token.isConnected) continue;
    const direct = Array.from(token.children).find(
      (child) => child.classList.contains("md-raw-inline"),
    );
    if (!direct) continue;
    const raw = direct.textContent ?? "";
    token.replaceWith(
      document.createTextNode(rawInlinePlaceholder(root, raw)),
    );
  }
}

function convertEmptyImages(root: HTMLElement): void {
  const document = root.ownerDocument;
  for (const token of Array.from(root.querySelectorAll<HTMLElement>(".ne-image-empty"))) {
    const image = document.createElement("img");
    image.className = "ne-image-preview";
    image.setAttribute("src", normalizeHref(token.getAttribute("data-src") ?? ""));
    image.setAttribute("alt", token.getAttribute("data-alt") ?? "");
    token.replaceWith(image);
  }
}

function normalizeCodeSpanElements(root: HTMLElement): void {
  for (const code of Array.from(root.querySelectorAll<HTMLElement>("code.ne-token.ne-code"))) {
    code.textContent = normalizeCodeSpan(code.textContent ?? "");
  }
}

function normalizeFenceLanguages(root: HTMLElement): void {
  for (const block of Array.from(root.querySelectorAll<HTMLElement>(".ne-block.ne-code"))) {
    const info = block.getAttribute("data-info");
    if (info === null) continue;
    const decoded = decodeCommonMark(info.trim());
    block.setAttribute("data-info", decoded);
    block.setAttribute("data-lang", firstInfoWord(info));
    if (block.hasAttribute("lang")) block.setAttribute("lang", firstInfoWord(info));
  }
}

function convertListThematicBreaks(root: HTMLElement): void {
  const document = root.ownerDocument;
  for (const item of Array.from(root.querySelectorAll<HTMLElement>(".ne-block.ne-list-item"))) {
    if (item.children.length > 0) continue;
    const text = (item.textContent ?? "").trim();
    if (!/^([-*_])(?:[ \t]*\1){2,}$/.test(text)) continue;
    const hr = document.createElement("hr");
    item.replaceChildren(hr);
  }
}

function unwrapSimpleTokens(root: HTMLElement): void {
  const document = root.ownerDocument;
  for (const token of Array.from(root.querySelectorAll<HTMLElement>(
    ".ne-token.ne-entity, .ne-token.ne-emoji, .ne-token.ne-escape",
  ))) {
    token.replaceWith(document.createTextNode(token.textContent ?? ""));
  }
}

function flattenNestedStrong(root: HTMLElement): void {
  const nested = Array.from(root.querySelectorAll<HTMLElement>(
    ".ne-token.ne-strong > .ne-content > .ne-token.ne-strong",
  ));
  for (const element of nested.reverse()) {
    if (!element.isConnected) continue;
    element.replaceWith(...Array.from(element.childNodes));
  }
}

function mergeAdjacentTextNodes(node: Node): void {
  const children = Array.from(node.childNodes);
  for (const child of children) {
    if (child.nodeType === 8) continue;
    if (child.nodeType === 1) {
      const element = child as HTMLElement;
      if (element.tagName !== "CODE" && element.tagName !== "PRE") {
        mergeAdjacentTextNodes(element);
      }
    }
  }
  let child = node.firstChild;
  while (child) {
    const next = child.nextSibling;
    if (
      child.nodeType === 3 && next && next.nodeType === 3
    ) {
      child.textContent = (child.textContent ?? "") + (next.textContent ?? "");
      next.remove();
      continue;
    }
    child = next;
  }
}

function trimParagraphBoundaries(root: HTMLElement): void {
  for (const block of Array.from(root.querySelectorAll<HTMLElement>(
    "p.ne-block, h1.ne-block, h2.ne-block, h3.ne-block, h4.ne-block, h5.ne-block, h6.ne-block",
  ))) {
    if (block.matches("h1, h2, h3, h4, h5, h6")) {
      for (const br of Array.from(block.querySelectorAll(":scope > br"))) br.remove();
    }
    const first = block.firstChild;
    if (first && first.nodeType === 3) {
      first.textContent = (first.textContent ?? "").replace(/^[ \t\n\r]+/, "");
    }
    const last = block.lastChild;
    if (last && last.nodeType === 3) {
      last.textContent = (last.textContent ?? "").replace(/[ \t\n\r]+$/, "");
    }
  }
}

function emptyDefinitionBlockquotes(root: HTMLElement): void {
  for (const quote of Array.from(root.querySelectorAll<HTMLElement>("blockquote"))) {
    const blocks = Array.from(quote.querySelectorAll<HTMLElement>(".ne-block"));
    if (blocks.length === 0) continue;
    if (blocks.every((block) => (block.textContent ?? "").trim() === "")) continue;
    const onlyDefinitions = blocks.every((block) => {
      const text = (block.textContent ?? "").trim();
      return text.split("\n").every((line) => parseLinkDefinitionLine(line) !== null);
    });
    if (!onlyDefinitions) continue;
    const hasOther = Array.from(quote.childNodes).some((node) => {
      if (node.nodeType === 3) return (node.textContent ?? "").trim().length > 0;
      if (node.nodeType === 1) {
        const element = node as HTMLElement;
        if (element.classList.contains("ne-block")) return false;
        return (element.textContent ?? "").trim().length > 0;
      }
      return false;
    });
    if (hasOther) continue;
    for (const block of blocks) block.remove();
  }
}

function mergeQuoteParagraphs(root: HTMLElement): void {
  for (const quote of Array.from(root.querySelectorAll<HTMLElement>("blockquote"))) {
    if (quote.classList.contains("md-alert")) continue;
    let lastParagraph: HTMLElement | null = null;
    for (const child of Array.from(quote.children)) {
      const element = child as HTMLElement;
      if (
        element.tagName === "P" &&
        element.classList.contains("ne-quote")
      ) {
        const text = (element.textContent ?? "").trim();
        if (!text && !element.querySelector("img, code, a, hr")) {
          element.remove();
          lastParagraph = null;
          continue;
        }
        if (lastParagraph) {
          lastParagraph.append(" ", ...Array.from(element.childNodes));
          element.remove();
          continue;
        }
        lastParagraph = element;
        continue;
      }
      lastParagraph = null;
    }
  }
}

export function transformExportDom(
  root: HTMLElement,
  options: { wrapOnlyChildImages?: boolean } = {},
): void {
  const document = root.ownerDocument;
  convertRawInlineHtml(root);
  convertEmptyImages(root);
  normalizeCodeSpanElements(root);
  normalizeIndentedCode(root);
  normalizeFenceLanguages(root);
  emptyDefinitionBlockquotes(root);
  convertListThematicBreaks(root);
  mergeQuoteParagraphs(root);
  trimParagraphBoundaries(root);
  for (const table of Array.from(root.querySelectorAll("table.ne-table-grid"))) {
    table.classList.add("md-table");
    if (table.parentElement?.tagName.toLowerCase() === "figure") continue;
    const outer = table.closest<HTMLElement>(".ne-block.ne-table");
    const figure = document.createElement("figure");
    figure.className = "md-table-fig table-figure md-table";
    if (outer) {
      const blockId = outer.getAttribute("data-block-id");
      if (blockId) figure.setAttribute("data-block-id", blockId);
      outer.replaceWith(figure);
    } else {
      table.replaceWith(figure);
    }
    figure.append(table);
  }
  for (const container of Array.from(
    root.querySelectorAll<HTMLElement>(".md-alert-text-container"),
  )) {
    const kind = container.getAttribute("data-text") ??
      container.className.match(/md-alert-text-([a-z]+)/)?.[1] ?? "note";
    const label = kind.slice(0, 1).toUpperCase() + kind.slice(1);
    const title = document.createElement("span");
    title.className = "md-alert-text";
    title.textContent = label;
    container.replaceWith(title);
  }
  for (const glyph of Array.from(root.querySelectorAll<HTMLElement>(".ne-emoji-glyph"))) {
    glyph.replaceWith(document.createTextNode(
      glyph.getAttribute("data-emoji") ?? glyph.textContent ?? "",
    ));
  }
  for (const glyph of Array.from(root.querySelectorAll<HTMLElement>(".ne-entity-glyph"))) {
    glyph.replaceWith(document.createTextNode(
      glyph.getAttribute("data-entity") ?? glyph.textContent ?? "",
    ));
  }
  unwrapSimpleTokens(root);
  flattenNestedStrong(root);
  const definitions = Array.from(
    root.querySelectorAll<HTMLElement>(".ne-block.ne-footnote-def, dl.md-footnote-definition"),
  );
  const labels = new Set<string>();
  for (const sup of Array.from(root.querySelectorAll<HTMLElement>("sup.md-footnote"))) {
    const label = sup.getAttribute("data-label") ?? "";
    if (!label) continue;
    labels.add(label);
    sup.className = "md-footnote";
    sup.removeAttribute("data-label");
    sup.removeAttribute("data-type");
    sup.removeAttribute("title");
    sup.removeAttribute("data-footnote-tooltip");
    const anchor = document.createElement("a");
    anchor.href = `#fn-${label}`;
    anchor.id = `fnref-${label}`;
    anchor.textContent = label;
    sup.replaceChildren(anchor);
  }
  if (definitions.length > 0) {
    const section = document.createElement("section");
    section.className = "footnotes-area md-footnotes";
    const rule = document.createElement("hr");
    section.append(rule);
    for (const definition of definitions) {
      const label = definition.getAttribute("data-label") ?? "";
      const line = document.createElement("div");
      line.className = "footnote-line";
      if (labels.has(label)) line.id = `fn-${label}`;
      const count = document.createElement("span");
      count.className = "md-fn-count";
      count.textContent = label ? `${label}. ` : "";
      line.append(count);
      const body = document.createElement("span");
      body.className = "md-fn-content";
      body.append(...Array.from(definition.childNodes));
      for (const meta of Array.from(body.querySelectorAll(".ne-meta, .md-meta"))) {
        meta.remove();
      }
      line.append(body);
      if (labels.has(label)) {
        const back = document.createElement("a");
        back.className = "footnote-backref";
        back.href = `#fnref-${label}`;
        back.textContent = "\u21a9";
        line.append(back);
      }
      section.append(line);
    }
    definitions[0]!.replaceWith(section);
    for (let index = 1; index < definitions.length; index += 1) {
      definitions[index]!.remove();
    }
  }
  for (const element of Array.from(root.querySelectorAll(
    ".ne-table-toolbar, .ne-image-actions, .code-tooltip",
  ))) {
    element.remove();
  }
  for (const wrapper of Array.from(root.querySelectorAll(".ne-block.ne-html"))) {
    wrapper.replaceWith(...Array.from(wrapper.childNodes));
  }
  normalizeExportImages(root, options.wrapOnlyChildImages === true);
  mergeAdjacentTextNodes(root);
  normalizeExportLists(root);
}
