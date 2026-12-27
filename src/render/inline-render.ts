import type { InlineToken } from "../parse/inline-lexer.ts";
import type { EditorHost } from "../model/types.ts";
import { attachMathHost } from "./math-render.ts";
import { attachHtmlHost, sanitizeHtml } from "./html-render.ts";
import { type ImageRoot } from "./root-url.ts";
import { decodeCommonMark, normalizeHref } from "../parse/commonmark.ts";
import {
  isHtmlImageToken, renderHtmlImageToken, renderImageToken,
} from "./image-render.ts";
import type { ImageLoadStore } from "./image-load.ts";
import {
  scanSmartMatches, type SmartRenderOptions,
} from "../text/smart-render.ts";

export interface SmartInlineState extends SmartRenderOptions {
  previous: string;
}

export interface InlineRenderOptions {
  expanded: Set<number>;
  host?: EditorHost;
  rootUrl?: string;
  imageRoots?: ImageRoot[];
  smartRender?: SmartRenderOptions;
  smartState?: SmartInlineState;
  footnotes?: Map<string, string>;
  imageDocumentDir?: string;
  imageRootUrl?: string;
  imageCacheBust?: number;
  imageLoadStore?: ImageLoadStore;
  imageResolver?: EditorHost["resolveImageUrl"];
  imageBlockId?: string;
  tableCell?: boolean;
}

function span(
  doc: Document,
  className: string,
  text?: string,
): HTMLSpanElement {
  const element = doc.createElement("span");
  element.className = className.includes("ne-meta")
    ? `${className} md-meta`
    : className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function tokenAttrs(
  token: InlineToken,
): Record<string, string> {
  return {
    "data-token-start": String(token.start),
    "data-token-end": String(token.end),
    "data-kind": token.type,
  };
}

function setAttrs(element: HTMLElement, attrs: Record<string, string>): void {
  for (const [name, value] of Object.entries(attrs)) {
    element.setAttribute(name, value);
  }
}

function safeHref(href: string): string | null {
  const clean = href.trim();
  if (/^(javascript|vbscript|data):/i.test(clean)) return null;
  return clean;
}

function renderHref(raw: string | undefined): string | null {
  return safeHref(normalizeHref(raw ?? ""));
}

function renderTitle(token: InlineToken): string | null {
  if (token.attrs.titlePresent !== true && !token.attrs.title) return null;
  return decodeCommonMark(token.attrs.title ?? "");
}

function renderExpanded(
  doc: Document,
  token: InlineToken,
): HTMLSpanElement {
  const element = span(doc, `ne-token ne-expanded ne-${token.type}`, token.raw);
  setAttrs(element, tokenAttrs(token));
  return element;
}

function appendChildren(
  doc: Document,
  parent: HTMLElement,
  source: string,
  tokens: InlineToken[] | undefined,
  options: InlineRenderOptions,
): void {
  for (const child of tokens ?? []) {
    parent.append(renderToken(doc, source, child, options));
  }
}

const DELIMITED_TAGS: Record<string, string> = {
  strong: "strong",
  em: "em",
  strike: "del",
  highlight: "mark",
  subscript: "sub",
  superscript: "sup",
};

function renderDelimited(
  doc: Document,
  source: string,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLElement {
  const expanded = options.expanded.has(token.start);
  const contentStart = token.attrs.contentStart ?? token.start;
  const contentEnd = token.attrs.contentEnd ?? token.end;
  const marker = token.attrs.marker ?? "";
  const tag = DELIMITED_TAGS[token.type];
  const outer = tag ? doc.createElement(tag) : span(doc, `ne-token ne-${token.type}`);
  if (tag) outer.className = `ne-token ne-${token.type}`;
  if (expanded) outer.classList.add("ne-expanded");
  setAttrs(outer, tokenAttrs(token));
  outer.append(span(doc, "ne-meta ne-marker", source.slice(token.start, contentStart)));
  const content = span(doc, "ne-content");
  appendChildren(doc, content, source, token.children, options);
  if (!token.children) content.textContent = source.slice(contentStart, contentEnd);
  outer.append(content);
  outer.append(span(doc, "ne-meta ne-marker", source.slice(contentEnd, token.end)));
  if (!marker) outer.setAttribute("data-marker", "");
  return outer;
}

function renderEscape(
  doc: Document,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLSpanElement {
  const expanded = options.expanded.has(token.start);
  const outer = span(doc, `ne-token ne-escape${expanded ? " ne-expanded" : ""}`);
  setAttrs(outer, tokenAttrs(token));
  outer.append(span(doc, "ne-meta", token.raw.slice(0, 1)));
  outer.append(span(doc, "ne-content", token.raw.slice(1)));
  return outer;
}

function renderCode(
  doc: Document,
  source: string,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLElement {
  const expanded = options.expanded.has(token.start);
  const contentStart = token.attrs.contentStart ?? token.start;
  const contentEnd = token.attrs.contentEnd ?? token.end;
  const inner = source.slice(contentStart, contentEnd);
  const outer = doc.createElement("code");
  outer.className = `ne-token ne-code md-inline-code${expanded ? " ne-expanded" : ""}`;
  setAttrs(outer, tokenAttrs(token));
  outer.append(span(doc, "ne-meta ne-marker", source.slice(token.start, contentStart)));
  const content = span(doc, "ne-content");
  if (options.tableCell && inner.includes("\\|")) {
    let cursor = 0;
    while (cursor < inner.length) {
      const pipe = inner.indexOf("\\|", cursor);
      if (pipe < 0) {
        content.append(doc.createTextNode(inner.slice(cursor)));
        break;
      }
      if (pipe > cursor) content.append(doc.createTextNode(inner.slice(cursor, pipe)));
      content.append(span(doc, "ne-meta ne-table-pipe-escape", "\\"));
      content.append(doc.createTextNode("|"));
      cursor = pipe + 2;
    }
  } else {
    content.textContent = inner;
  }
  outer.append(content);
  outer.append(span(doc, "ne-meta ne-marker", source.slice(contentEnd, token.end)));
  return outer;
}

function renderLink(
  doc: Document,
  source: string,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLSpanElement {
  const expanded = options.expanded.has(token.start);
  const labelStart = token.attrs.labelStart ?? token.start + 1;
  const labelEnd = token.attrs.labelEnd ?? token.end;
  const outer = span(doc, `ne-token ne-link${expanded ? " ne-expanded" : ""}`);
  setAttrs(outer, tokenAttrs(token));
  outer.append(span(doc, "ne-meta ne-marker", source.slice(token.start, labelStart)));
  const anchor = doc.createElement("a");
  anchor.className = "ne-anchor";
  const href = renderHref(token.attrs.href);
  if (href !== null) anchor.setAttribute("href", href);
  const title = renderTitle(token);
  if (title !== null) anchor.setAttribute("title", title);
  anchor.setAttribute("data-token-start", String(token.start));
  anchor.setAttribute("data-token-end", String(token.end));
  appendChildren(doc, anchor, source, token.children, options);
  if (!token.children) {
    anchor.textContent = source.slice(labelStart, labelEnd);
  }
  const content = span(doc, "ne-content");
  content.append(anchor);
  outer.append(content);
  outer.append(span(doc, "ne-meta ne-marker", source.slice(labelEnd, token.end)));
  return outer;
}

function renderInlineMath(
  doc: Document,
  source: string,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLSpanElement {
  const expanded = options.expanded.has(token.start);
  const contentStart = token.attrs.contentStart ?? token.start;
  const contentEnd = token.attrs.contentEnd ?? token.end;
  const inner = source.slice(contentStart, contentEnd);
  const outer = span(doc, `ne-token ne-inlineMath${expanded ? " ne-expanded" : ""}`);
  setAttrs(outer, tokenAttrs(token));
  outer.append(span(doc, "ne-meta ne-marker", source.slice(token.start, contentStart)));
  outer.append(span(
    doc,
    expanded ? "ne-content ne-math-source" : "ne-meta ne-math-source",
    inner,
  ));
  if (!expanded) {
    const host = span(doc, "ne-math-host");
    attachMathHost(host, inner, false);
    outer.append(host);
  }
  outer.append(span(doc, "ne-meta ne-marker", source.slice(contentEnd, token.end)));
  return outer;
}

function renderAutolink(
  doc: Document,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLSpanElement {
  if (options.expanded.has(token.start)) return renderExpanded(doc, token);
  const outer = span(doc, "ne-token ne-autolink");
  setAttrs(outer, tokenAttrs(token));
  const anchor = doc.createElement("a");
  anchor.className = "ne-anchor";
  const href = renderHref(token.attrs.href);
  if (href !== null) anchor.setAttribute("href", href);
  anchor.setAttribute("data-token-start", String(token.start));
  anchor.setAttribute("data-token-end", String(token.end));
  if (token.attrs.angle) {
    outer.append(span(doc, "ne-meta ne-autolink-open", "<"));
    anchor.textContent = token.attrs.label ?? token.raw;
    outer.append(anchor);
    outer.append(span(doc, "ne-meta ne-autolink-close", ">"));
    return outer;
  }
  anchor.textContent = token.attrs.label ?? token.raw;
  outer.append(anchor);
  return outer;
}

function renderBreak(
  doc: Document,
  token: InlineToken,
  options: InlineRenderOptions,
  inline: boolean,
): HTMLSpanElement {
  if (options.expanded.has(token.start)) return renderExpanded(doc, token);
  const outer = span(
    doc,
    `ne-token ne-break ${inline ? "ne-softbreak" : "ne-hardbreak"}`,
  );
  setAttrs(outer, tokenAttrs(token));
  outer.append(span(doc, "ne-meta", token.raw));
  const br = doc.createElement("br");
  br.className = "md-hardbreak";
  br.setAttribute("data-type", "hardbreak");
  br.setAttribute("data-is-inline", String(inline));
  outer.append(br);
  return outer;
}

function renderEmoji(
  doc: Document,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLSpanElement {
  if (options.expanded.has(token.start)) return renderExpanded(doc, token);
  const outer = span(doc, "ne-token ne-emoji md-emoji");
  setAttrs(outer, tokenAttrs(token));
  outer.append(span(doc, "ne-meta ne-emoji-source", token.raw));
  const glyph = span(doc, "ne-emoji-glyph");
  glyph.setAttribute("data-emoji", token.attrs.emoji ?? "");
  outer.append(glyph);
  return outer;
}

function renderEntity(
  doc: Document,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLSpanElement {
  if (options.expanded.has(token.start)) return renderExpanded(doc, token);
  const outer = span(doc, "ne-token ne-entity");
  setAttrs(outer, tokenAttrs(token));
  outer.append(span(doc, "ne-meta ne-entity-source", token.raw));
  const glyph = span(doc, "ne-entity-glyph");
  glyph.setAttribute("data-entity", token.attrs.entity ?? "");
  outer.append(glyph);
  return outer;
}

function renderFootnoteRef(
  doc: Document,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLSpanElement {
  if (options.expanded.has(token.start)) return renderExpanded(doc, token);
  const outer = span(doc, "ne-token ne-footnoteRef");
  setAttrs(outer, tokenAttrs(token));
  outer.append(span(doc, "ne-meta ne-footnote-source", token.raw));
  const sup = doc.createElement("sup");
  sup.className = "ne-footnote-ref md-footnote";
  sup.setAttribute("data-type", "footnote_reference");
  const label = token.attrs.label ?? "";
  sup.setAttribute("data-label", label);
  const body = options.footnotes?.get(label);
  if (body !== undefined) {
    const summary = body.replace(/\s+/g, " ").trim();
    sup.setAttribute("title", summary);
    sup.setAttribute("data-footnote-tooltip", summary);
  }
  outer.append(sup);
  return outer;
}

const HTML_SENTINEL = "\uE000";

function replaceSentinel(
  doc: Document,
  root: ParentNode,
  inner: Element,
): boolean {
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node.textContent ?? "";
    if (text.includes(HTML_SENTINEL)) {
      const pieces = text.split(HTML_SENTINEL);
      const fragment = doc.createDocumentFragment();
      pieces.forEach((piece, index) => {
        if (index > 0) fragment.append(...Array.from(inner.childNodes));
        if (piece) fragment.append(doc.createTextNode(piece));
      });
      node.parentNode?.replaceChild(fragment, node);
      return true;
    }
    node = walker.nextNode();
  }
  return false;
}

function renderPairedHtml(
  doc: Document,
  token: InlineToken,
  source: string,
  options: InlineRenderOptions,
  openTag: string,
  closeTag: string,
  innerSource: string,
): HTMLElement | null {
  if (innerSource.length === 0) return null;
  const safe = sanitizeHtml(`${openTag}${HTML_SENTINEL}${closeTag}`, false);
  const template = doc.createElement("template");
  template.innerHTML = safe;
  const inner = doc.createElement("span");
  appendChildren(doc, inner, source, token.children, options);
  if (!replaceSentinel(doc, template.content, inner)) return null;
  const outer = span(doc, "ne-token ne-html md-html-inline");
  setAttrs(outer, tokenAttrs(token));
  outer.setAttribute("md-inline", "html_inline");
  if (options.expanded.has(token.start)) outer.classList.add("ne-expanded");
  const before = span(doc, "ne-meta ne-marker md-before md-raw-inline", openTag);
  const after = span(doc, "ne-meta ne-marker md-after md-raw-inline", closeTag);
  outer.append(before, ...Array.from(template.content.childNodes), after);
  return outer;
}

function renderRawHtml(
  doc: Document,
  token: InlineToken,
  className: string,
  text: string,
  expanded: boolean,
): HTMLElement {
  const outer = span(doc, `ne-token ne-html ${className}`);
  setAttrs(outer, tokenAttrs(token));
  if (expanded) outer.classList.add("ne-expanded");
  outer.append(span(doc, "md-raw-inline", text));
  return outer;
}

function renderHtml(
  doc: Document,
  token: InlineToken,
  source: string,
  options: InlineRenderOptions,
): HTMLElement {
  const expanded = options.expanded.has(token.start);
  const openEnd = token.attrs.openEnd;
  const closeStart = token.attrs.closeStart;
  if (isHtmlImageToken(token)) {
    return renderHtmlImageToken(doc, source, token, options);
  }
  const kind = token.attrs.htmlKind ?? "tag";
  if (
    kind === "paired" &&
    openEnd !== undefined &&
    closeStart !== undefined &&
    closeStart >= openEnd
  ) {
    const openTag = source.slice(token.start, openEnd);
    const closeTag = source.slice(closeStart, token.end);
    const innerSource = source.slice(openEnd, closeStart);
    const paired = renderPairedHtml(
      doc, token, source, options, openTag, closeTag, innerSource,
    );
    if (paired) return paired;
  }
  if (kind === "comment") {
    return renderRawHtml(
      doc, token, "md-html-inline md-comment", token.raw, expanded,
    );
  }
  const tagName = token.attrs.tagName;
  if ((kind === "embed") || (kind === "void" && (tagName === "img" || tagName === "br" || tagName === "wbr"))) {
    const outer = span(doc, "ne-token ne-html md-html-inline");
    setAttrs(outer, tokenAttrs(token));
    outer.append(span(doc, "ne-meta ne-html-source", token.raw));
    const host = span(doc, "ne-html-host");
    attachHtmlHost(host, token.raw, false, false, {
      rootUrl: options.rootUrl,
      imageRoots: options.imageRoots,
    });
    outer.append(host);
    return outer;
  }
  return renderRawHtml(
    doc, token, "md-html-inline md-raw-inline", token.raw, expanded,
  );
}

function renderSmartText(
  doc: Document,
  token: InlineToken,
  options: InlineRenderOptions,
): Node {
  const state = options.smartState;
  if (!state) return doc.createTextNode(token.raw);
  const result = scanSmartMatches(token.raw, state, state.previous);
  state.previous = result.previous;
  if (result.matches.length === 0) return doc.createTextNode(token.raw);
  const fragment = doc.createDocumentFragment();
  let cursor = 0;
  for (const match of result.matches) {
    if (match.start > cursor) {
      fragment.append(doc.createTextNode(token.raw.slice(cursor, match.start)));
    }
    const globalStart = token.start + match.start;
    if (options.expanded.has(globalStart)) {
      fragment.append(
        doc.createTextNode(token.raw.slice(match.start, match.end)),
      );
    } else {
      const outer = span(doc, "ne-token ne-smartPunct");
      outer.setAttribute("data-smart-start", String(globalStart));
      outer.setAttribute("data-smart-end", String(token.start + match.end));
      outer.append(span(
        doc, "ne-meta ne-smart-source", token.raw.slice(match.start, match.end),
      ));
      const glyph = span(doc, "ne-smart-glyph");
      glyph.setAttribute("data-glyph", match.text);
      outer.append(glyph);
      fragment.append(outer);
    }
    cursor = match.end;
  }
  if (cursor < token.raw.length) {
    fragment.append(doc.createTextNode(token.raw.slice(cursor)));
  }
  return fragment;
}

function renderToken(
  doc: Document,
  source: string,
  token: InlineToken,
  options: InlineRenderOptions,
): Node {
  if (token.type === "text") return renderSmartText(doc, token, options);
  const state = options.smartState;
  if (state) {
    if (token.type === "softBreak" || token.type === "hardBreak") {
      state.previous = "\n";
    } else if (
      token.type === "code" || token.type === "inlineMath" ||
      token.type === "image" || token.type === "html" ||
      token.type === "autolink" || token.type === "emoji"
    ) {
      state.previous = "x";
    }
  }
  if (token.type === "escape") return renderEscape(doc, token, options);
  if (token.type === "code") return renderCode(doc, source, token, options);
  if (token.type === "link") return renderLink(doc, source, token, options);
  if (token.type === "autolink") return renderAutolink(doc, token, options);
  if (token.type === "hardBreak") return renderBreak(doc, token, options, false);
  if (token.type === "softBreak") return renderBreak(doc, token, options, true);
  if (token.type === "emoji") return renderEmoji(doc, token, options);
  if (token.type === "entity") return renderEntity(doc, token, options);
  if (token.type === "footnoteRef") return renderFootnoteRef(doc, token, options);
  if (token.type === "html") return renderHtml(doc, token, source, options);
  if (token.type === "image") return renderImageToken(doc, source, token, options);
  if (token.type === "inlineMath") {
    return renderInlineMath(doc, source, token, options);
  }
  return renderDelimited(doc, source, token, options);
}

export function renderInline(
  doc: Document,
  source: string,
  tokens: InlineToken[],
  options: InlineRenderOptions,
): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  const renderOptions = options.smartRender && !options.smartState
    ? {
      ...options,
      smartState: { ...options.smartRender, previous: "\n" },
    }
    : options;
  for (const token of tokens) {
    fragment.append(renderToken(doc, source, token, renderOptions));
  }
  return fragment;
}
