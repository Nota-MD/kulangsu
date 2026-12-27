import { lexInline } from "../parse/inline-lexer.ts";
import { parseTableBlock } from "../parse/table.ts";
import {
  alertCustomTitle,
  alertKind,
  collectFootnoteDefinitions,
  collectLinkDefinitions,
  type LinkDefinitions,
} from "../parse/reference.ts";
import { isDiagramBlock, isMathFenceBlock } from "../model/block-types.ts";
import { blockContentRange, fenceHeaderParts, listInfoForBlock } from "../model/markers.ts";
import type { BlockNode, BlockType, EditorHost } from "../model/types.ts";
import { hasBlockPrefix, splitBlockLines, stripPrefixSource } from "../model/prefix.ts";
import { renderInline } from "./inline-render.ts";
import type { ImageLoadStore } from "./image-load.ts";
import { inlineOptionsFor } from "./render-options.ts";
import { applyListItemRenderAttrs } from "./list-attrs.ts";
import { renderSetextListItem } from "./list-setext-render.ts";
import { dimOutsideRange } from "./focus-render.ts";
import type { ImageRoot } from "./root-url.ts";
import type { SmartRenderOptions } from "../text/smart-render.ts";
import { documentProfileFromBlocks } from "../model/document-profile.ts";
import { attachHtmlHost, isInvisibleHtmlSource } from "./html-render.ts";
import { pendingHeadingInfo } from "../editor/pending-heading.ts";
import { renderTableContent } from "./table-render.ts";
import { fenceInnerContent, hiddenRaw } from "./fence-content.ts";
import {
  appendDiagramPreview,
  appendInactiveDiagramPanel,
  appendInactiveMathBlock,
  appendInactiveMathFencePreview,
  appendMathFencePreview,
  renderActiveMathBlock,
  rawblockTooltip, renderActiveHtmlBlock,
} from "./active-blocks.ts";
import { renderLinkDefinition } from "./def-render.ts";
import {
  appendCodeFence,
  fenceLineNumbersEnabled,
  renderFenceHeader,
} from "./code-block.ts";
export interface OutlineEntry {
  blockId: string;
  level: number;
  text: string;
  slug: string;
}
export interface RenderContext {
  definitions?: LinkDefinitions;
  alertKind?: string | null;
  headings?: OutlineEntry[];
  showLineNumbers?: boolean;
  rootUrl?: string;
  imageRoots?: ImageRoot[];
  rowHeaders?: boolean;
  footnotes?: Map<string, string>;
  smartRender?: SmartRenderOptions;
  focusRange?: { start: number; end: number };
  anchor?: number;
  focused?: boolean;
  imageDocumentDir?: string;
  imageRootUrl?: string;
  imageCacheBust?: number;
  imageLoadStore?: ImageLoadStore;
  imageResolver?: EditorHost["resolveImageUrl"];
  blockId?: string;
}
export function blockTokens(block: BlockNode, context?: RenderContext) {
  const range = blockContentRange(block);
  if (block.type === "table") {
    const model = parseTableBlock(block.source);
    const tokens = [];
    if (model) {
      for (const row of [model.header, ...model.body]) {
        for (const cell of row.cells) {
          if (cell.end > cell.start) {
            tokens.push(
              ...lexInline(
                block.source,
                cell.start,
                cell.end,
                context?.definitions,
              ),
            );
          }
        }
      }
    }
    return {
      range: { prefixLength: 0, contentStart: 0, contentEnd: block.source.length },
      tokens,
    };
  }
  return {
    range,
    tokens: lexInline(
      block.source,
      range.contentStart,
      range.contentEnd,
      context?.definitions,
    ),
  };
}
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
function tocMarkup(entries: OutlineEntry[]): string {
  const items = entries
    .map((entry) => {
      const level = Math.max(1, Math.min(6, entry.level));
      return `<div class="md-toc-item md-toc-h${level}"><a class="md-toc-inner" href="#${escapeHtml(entry.slug)}">${escapeHtml(entry.text)}</a></div>`;
    })
    .join("");
  return `<div class="md-toc"><div class="md-toc-content">${items}</div></div>`;
}
function headingSlug(text: string, used: Map<string, number>): string {
  const base =
    text
      .toLowerCase()
      .replace(/[`*_~^=\\]/g, "")
      .replace(/[^\p{L}\p{N}\s_-]+/gu, "")
      .trim()
      .replace(/\s+/g, "-") || "heading";
  const count = used.get(base) ?? 0;
  used.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}
export function outlineEntries(blocks: BlockNode[]): OutlineEntry[] {
  const entries: OutlineEntry[] = [];
  const used = new Map<string, number>();
  for (const block of blocks) {
    if (block.type !== "heading") continue;
    let text = block.source;
    const newline = text.indexOf("\n");
    if (newline >= 0) text = text.slice(0, newline);
    text = text.replace(/^ {0,3}#{1,6}[ \t]+/, "").replace(/[ \t]+#+[ \t]*$/, "");
    entries.push({
      blockId: block.id,
      level: Number(block.attrs.level ?? 1),
      text,
      slug: headingSlug(text, used),
    });
  }
  return entries;
}
export interface DocumentRenderContexts {
  definitions: LinkDefinitions;
  definitionsKey: string;
  rootUrl: string;
  imageRoots: ImageRoot[];
  headings: OutlineEntry[];
  headingsKey: string;
  alertKinds: Map<string, string | null>;
  rowHeaders: Map<string, boolean>;
  footnotes: Map<string, string>;
}
export function buildRenderContexts(blocks: BlockNode[]): DocumentRenderContexts {
  const definitions = collectLinkDefinitions(blocks);
  const footnoteDefinitions = collectFootnoteDefinitions(blocks);
  const footnotes = new Map<string, string>();
  for (const [label, definition] of footnoteDefinitions.entries()) {
    footnotes.set(label, definition.body);
  }
  const profile = documentProfileFromBlocks(blocks);
  const headings = outlineEntries(blocks);
  const alertKinds = new Map<string, string | null>();
  const rowHeaders = new Map<string, boolean>();
  let currentAlert: string | null = null;
  let inRowHeaders = false;
  for (const block of blocks) {
    const directive = block.type === "paragraph" ? block.source.trim() : "";
    if (directive === "{% rowheaders %}") {
      inRowHeaders = true;
      continue;
    }
    if (directive === "{% endrowheaders %}") {
      inRowHeaders = false;
      continue;
    }
    if (block.type === "table" && inRowHeaders) rowHeaders.set(block.id, true);
    let kind: string | null = null;
    if (block.type === "quote") {
      const header = alertKind(block.source);
      if (header) {
        currentAlert = header;
        kind = header;
      } else if (currentAlert) {
        kind = currentAlert;
      }
    } else if (block.type !== "blank") {
      currentAlert = null;
    }
    alertKinds.set(block.id, kind);
  }
  return {
    definitions,
    definitionsKey: JSON.stringify(Array.from(definitions.entries())),
    rootUrl: profile.rootUrl,
    imageRoots: profile.imageRoots,
    headings,
    headingsKey: JSON.stringify(headings),
    alertKinds,
    rowHeaders,
    footnotes,
  };
}
const BLOCK_CLASS = new Map<string, string>([
  ["listItem", "list-item"],
  ["frontMatter", "front-matter"],
  ["footnoteDef", "footnote-def"],
  ["linkDef", "link-def"],
]);
function blockClassName(type: BlockType): string {
  return `ne-block ne-${BLOCK_CLASS.get(type) ?? type}`;
}
export function blockTagName(block: BlockNode): string {
  if (block.type === "heading") {
    const level = Math.max(1, Math.min(6, Number(block.attrs.level ?? 1)));
    return `h${level}`;
  }
  if (block.type === "paragraph") return "p";
  if (block.type === "quote") return "p";
  if (block.type === "code") {
    return fenceHeaderParts(block.source) ? "p" : "pre";
  }
  if (block.type === "frontMatter") return "pre";
  if (block.type === "hr") return "hr";
  if (block.type === "footnoteDef") return "dl";
  return "div";
}
export function createBlockElement(block: BlockNode): HTMLElement {
  return document.createElement(blockTagName(block));
}
export function blockTagMatches(element: HTMLElement, block: BlockNode): boolean {
  return element.tagName.toLowerCase() === blockTagName(block);
}
function applyCommonAttrs(
  element: HTMLElement,
  block: BlockNode,
  context?: RenderContext,
  active = false,
): void {
  element.className = blockClassName(block.type);
  const extra: string[] = [];
  if (block.type === "paragraph") extra.push("md-end-block");
  const pending = pendingHeadingInfo(block);
  if (pending) {
    extra.push("ne-heading-pending");
    element.setAttribute("data-heading-level", String(pending.level));
  } else {
    element.removeAttribute("data-heading-level");
  }
  if (block.type === "paragraph" && /^\{%\s*(?:end)?rowheaders\s*%\}$/.test(block.source.trim())) {
    extra.push("ne-rowheaders-directive", "md-rowheaders-directive");
  }
  if (block.type === "quote") extra.push("md-quote");
  if (block.type === "listItem") {
    extra.push("md-list-item", "md-end-block");
    const task = block.attrs.task || listInfoForBlock(block.source)?.task;
    if (task) {
      const checked = block.attrs.checked ?? listInfoForBlock(block.source)?.checked;
      extra.push(
        "md-task-list-item", "task-list-item",
        checked ? "task-list-done" : "task-list-not-done",
      );
    }
  }
  if (block.type === "code") {
    if (fenceHeaderParts(block.source)) {
      if (active) extra.push("md-focus");
    } else {
      extra.push("md-fences", "md-end-block", "ty-contain-cm", "modeLoaded");
      if (!isDiagramBlock(block) && fenceLineNumbersEnabled(block, context)) {
        extra.push("md-fences-with-lineno");
      }
      if (isMathFenceBlock(block)) {
        extra.push("md-fences-advanced", "md-fences-math");
        if (active) extra.push("md-fences-with-lineno");
      }
      if (active) extra.push("md-focus");
    }
  }
  if (block.type === "math") {
    extra.push("mathjax-block", "md-math-block", "md-rawblock", "md-end-block");
    if (active) extra.push("md-rawblock-on-edit", "md-focus");
  }
  if (block.type === "table") extra.push("md-table", "md-end-block");
  if (block.type === "frontMatter") extra.push("md-meta-block");
  if (block.type === "footnoteDef") extra.push("md-footnote-definition");
  if (block.type === "heading") extra.push("md-end-block", "md-heading");
  if (context?.focused) extra.push("md-focus");
  if (block.type === "linkDef") extra.push("footnotes", "md-def-link", "md-end-block");
  if (block.type === "html") {
    extra.push("md-html-block", "md-htmlblock", "ne-html-block", "md-rawblock", "md-end-block");
    if (active) extra.push("md-rawblock-on-edit");
  }
  if (block.type === "toc") extra.push("md-toc-block", "md-end-block");
  if (isDiagramBlock(block)) {
    extra.push("ne-diagram", "md-diagram", "md-fences-advanced");
  }
  if (extra.length > 0) element.classList.add(...extra);
  element.setAttribute("data-block-id", block.id);
  element.setAttribute("data-block-type", block.type);
  element.removeAttribute("contenteditable");
  element.removeAttribute("id");
  element.removeAttribute("data-level");
  element.removeAttribute("data-depth");
  element.removeAttribute("data-ordered");
  element.removeAttribute("data-task");
  element.removeAttribute("data-checked");
  element.removeAttribute("data-order");
  element.removeAttribute("data-lang");
  element.removeAttribute("data-info");
  element.removeAttribute("lang");
  element.removeAttribute("data-github-alert");
  element.removeAttribute("data-alert-body");
  element.removeAttribute("data-label");
  element.removeAttribute("data-type");
  element.style.removeProperty("padding-left");
  const listIndent = Number(block.attrs.listIndent ?? 0);
  if (listIndent > 0) element.setAttribute("data-ne-indent", String(listIndent));
  const quoteDepth = Number(block.attrs.quoteDepth ?? 0) ||
    (block.type === "quote" && block.attrs.listIndent !== undefined
      ? Number(block.attrs.depth ?? 0) : 0);
  if (quoteDepth > 0) element.setAttribute("data-ne-quote", String(quoteDepth));
  if (block.type === "heading") {
    element.setAttribute("data-level", String(block.attrs.level ?? 1));
    const entry = context?.headings?.find((item) => item.blockId === block.id);
    if (entry) element.id = entry.slug;
  } else if (block.type === "quote") {
    element.setAttribute("data-depth", String(block.attrs.depth ?? 1));
    const headerKind = alertKind(block.source);
    const kind = headerKind ?? context?.alertKind ?? null;
    if (kind && !headerKind) {
      element.classList.add("md-alert-body", "ne-alert-body");
      element.setAttribute("data-alert-body", "true");
    }
    if (kind) element.setAttribute("data-github-alert", kind);
  } else if (block.type === "listItem") {
    const info = listInfoForBlock(block.source);
    const ordered = block.attrs.ordered ?? info?.ordered ?? false;
    element.setAttribute("data-ordered", String(ordered));
    element.setAttribute("data-task", String(block.attrs.task ?? info?.task ?? false));
    element.setAttribute("data-checked", String(block.attrs.checked ?? info?.checked ?? false));
    element.setAttribute(
      "data-order",
      `${block.attrs.marker ?? info?.marker ?? "-"} `,
    );
    applyListItemRenderAttrs(element, block, info);
  } else if (block.type === "code" || block.type === "math") {
    element.setAttribute("data-lang", block.attrs.lang ?? "");
    element.setAttribute("data-info", block.attrs.info ?? "");
    if (block.type === "code") {
      element.setAttribute("lang", String(block.attrs.lang ?? ""));
    }
  } else if (block.type === "footnoteDef") {
    element.setAttribute("data-type", "footnote_definition");
    element.setAttribute("data-label", String(block.attrs.label ?? ""));
  }
}
function renderDerivedBlock(
  doc: Document,
  element: HTMLElement,
  block: BlockNode,
  context?: RenderContext,
): void {
  element.append(hiddenRaw(doc, block.source));
  if (block.type === "math") {
    appendInactiveMathBlock(doc, element, fenceInnerContent(block));
    return;
  }
  if (isMathFenceBlock(block)) {
    appendInactiveMathFencePreview(doc, element, fenceInnerContent(block));
    return;
  }
  if (isDiagramBlock(block)) {
    appendInactiveDiagramPanel(doc, element, block, fenceInnerContent(block));
    return;
  }
  const host = doc.createElement("div");
  if (block.type === "html") {
    element.insertBefore(rawblockTooltip(doc, "HTML"), element.firstChild);
    const htmlSource = hasBlockPrefix(block.attrs)
      ? stripPrefixSource(block.source, block.attrs) : block.source;
    attachHtmlHost(host, htmlSource, true, isInvisibleHtmlSource(htmlSource), {
      rootUrl: context?.rootUrl,
      imageRoots: context?.imageRoots,
    });
  } else if (block.type === "toc") {
    host.className = "ne-toc-host";
    attachHtmlHost(host, tocMarkup(context?.headings ?? []), false);
  }
  element.append(host);
}
function renderPrefixedParagraph(
  doc: Document,
  element: HTMLElement,
  block: BlockNode,
  expanded: Set<number>,
  context?: RenderContext,
): void {
  const layout = splitBlockLines(block.source, block.attrs);
  let cursor = 0;
  for (let index = 0; index < layout.rawLines.length; index += 1) {
    const raw = layout.rawLines[index]!;
    const prefix = layout.prefixes[index] ?? "";
    const content = layout.lines[index] ?? "";
    if (prefix) {
      const marker = doc.createElement("span");
      marker.className = "ne-meta ne-block-prefix";
      marker.textContent = prefix;
      element.append(marker);
    }
    if (content) {
      const start = cursor + prefix.length;
      const tokens = lexInline(block.source, start, start + content.length, context?.definitions);
      element.append(renderInline(
        doc, block.source, tokens, inlineOptionsFor(expanded, context),
      ));
    }
    if (index < layout.rawLines.length - 1) {
      const newline = doc.createElement("span");
      newline.className = "ne-meta ne-block-newline";
      newline.textContent = "\n";
      element.append(newline);
      const br = doc.createElement("br");
      br.className = "md-hardbreak ne-softbreak-line";
      element.append(br);
    }
    cursor += raw.length + 1;
  }
}
export function renderBlockContent(
  element: HTMLElement,
  block: BlockNode,
  expanded: Set<number>,
  active = false,
  context?: RenderContext,
): void {
  const doc = element.ownerDocument;
  element.replaceChildren();
  if (block.type === "math") {
    if (active) renderActiveMathBlock(doc, element, block);
    else renderDerivedBlock(doc, element, block, context);
    return;
  }
  if (block.type === "html" || block.type === "toc") {
    if (active && block.type === "html") {
      renderActiveHtmlBlock(doc, element, block, { rootUrl: context?.rootUrl, imageRoots: context?.imageRoots, documentDir: context?.imageDocumentDir });
    } else if (active) {
      element.append(doc.createTextNode(block.source));
    } else {
      renderDerivedBlock(doc, element, block, context);
    }
    return;
  }
  if (block.type === "quote") {
    if (block.attrs.definition === true) {
      const meta = doc.createElement("span");
      meta.className = "ne-meta md-meta";
      meta.textContent = block.source;
      element.append(meta);
      return;
    }
    const kind = alertKind(block.source);
    if (kind) {
      if (active) {
        element.append(doc.createTextNode(block.source));
      } else {
        element.append(hiddenRaw(doc, block.source));
        const container = doc.createElement("div");
        container.className = `md-alert-text-container md-alert-text-${kind}`;
        const custom = alertCustomTitle(block.source);
        container.setAttribute("data-text", custom || kind);
        const label = doc.createElement("span");
        label.className = "md-alert-text";
        label.setAttribute("data-alert-label", custom || kind.toUpperCase());
        container.append(label);
        element.append(container);
      }
      return;
    }
  }
  if (block.type === "code") {
    if (renderFenceHeader(doc, element, block)) return;
    if (isDiagramBlock(block)) {
      if (!active) {
        renderDerivedBlock(doc, element, block, context);
        return;
      }
      appendCodeFence(doc, element, block, { ...context, showLineNumbers: true }, active);
      appendDiagramPreview(doc, element, block, fenceInnerContent(block));
      return;
    }
    if (isMathFenceBlock(block)) {
      if (!active) {
        renderDerivedBlock(doc, element, block, context);
        return;
      }
      appendCodeFence(doc, element, block, { ...context, showLineNumbers: true }, active);
      appendMathFencePreview(doc, element, fenceInnerContent(block));
      return;
    }
    appendCodeFence(doc, element, block, context, active);
    return;
  }
  if (block.type === "frontMatter") {
    element.append(doc.createTextNode(block.source));
    return;
  }
  if (block.type === "table") {
    element.append(renderTableContent(doc, block, expanded, context));
    return;
  }
  if (block.type === "paragraph" && hasBlockPrefix(block.attrs)) {
    renderPrefixedParagraph(doc, element, block, expanded, context);
    return;
  }
  if (block.type === "listItem" && block.attrs.setextLevel &&
    renderSetextListItem(doc, element, block, expanded, context)) return;
  const pending = pendingHeadingInfo(block);
  if (pending && pending.body.length > 0) {
    const prefix = doc.createElement("span");
    prefix.className = "ne-meta ne-heading-prefix";
    prefix.textContent = block.source.slice(0, pending.prefixLength);
    element.append(prefix);
    const tokens = lexInline(
      block.source, pending.prefixLength, block.source.length, context?.definitions,
    );
    element.append(renderInline(
      doc, block.source, tokens, inlineOptionsFor(expanded, context),
    ));
    if (context?.focusRange) dimOutsideRange(element, context.focusRange);
    return;
  }
  if (block.type === "linkDef") {
    renderLinkDefinition(doc, element, block.source);
    return;
  }
  if (block.type === "hr") {
    const meta = doc.createElement("span");
    meta.className = "ne-meta md-meta ne-hr-source";
    meta.textContent = block.source;
    element.append(meta);
    return;
  }
  const { range, tokens } = blockTokens(block, context);
  if (range.prefixLength > 0) {
    const marker = doc.createElement("span");
    marker.className = "ne-meta ne-block-marker";
    marker.textContent = block.source.slice(0, range.prefixLength);
    element.append(marker);
  }
  if (block.type === "listItem") {
    const info = listInfoForBlock(block.source);
    if (info?.task) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "ne-task-toggle";
      button.setAttribute("contenteditable", "false");
      button.setAttribute("data-checked", String(info.checked));
      button.setAttribute("aria-label", "Toggle task");
      element.append(button);
    }
  }
  if (block.source.length <= range.prefixLength) {
    element.append(doc.createElement("br"));
    return;
  }
  const fragment = renderInline(
    doc, block.source, tokens, inlineOptionsFor(expanded, context),
  );
  element.append(fragment);
  if (context?.focusRange) dimOutsideRange(element, context.focusRange);
  if (block.type === "heading" && range.contentEnd < block.source.length) {
    const suffix = doc.createElement("span");
    suffix.className = "ne-meta ne-heading-underline";
    suffix.textContent = block.source.slice(range.contentEnd);
    element.append(suffix);
  }
}
export function updateBlockElement(
  element: HTMLElement,
  block: BlockNode,
  expanded: Set<number>,
  active = false,
  context?: RenderContext,
): void {
  applyCommonAttrs(element, block, context, active);
  renderBlockContent(element, block, expanded, active, context);
}
export function blockClassesForType(type: BlockType): string {
  return blockClassName(type);
}
