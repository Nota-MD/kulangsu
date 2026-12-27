import type { InlineToken } from "../parse/inline-lexer.ts";
import type { InlineRenderOptions } from "./inline-render.ts";
import { attachHtmlHost } from "./html-render.ts";
import { resolveImageLocation } from "./image-resolve.ts";
import { decodeCommonMark } from "../parse/commonmark.ts";
import {
  applyImageLoadState, defaultImageLoadStore, imageLoadKey,
} from "./image-load.ts";
import { parseHtmlImageInfo } from "../parse/image-syntax.ts";

function span(
  doc: Document,
  className: string,
  text?: string,
): HTMLSpanElement {
  const element = doc.createElement("span");
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function tokenAttrs(token: InlineToken): Record<string, string> {
  return {
    "data-token-start": String(token.start),
    "data-token-end": String(token.end),
    "data-kind": token.type,
  };
}

function renderTitle(token: InlineToken): string | null {
  if (token.attrs.titlePresent !== true && !token.attrs.title) return null;
  return decodeCommonMark(token.attrs.title ?? "");
}

export function isHtmlImageToken(token: InlineToken): boolean {
  return token.type === "html" && token.attrs.tagName === "img" &&
    (token.attrs.htmlKind === "void" || token.attrs.htmlKind === "tag");
}

function resolveForToken(
  rawSrc: string,
  options: InlineRenderOptions,
): ReturnType<typeof resolveImageLocation> {
  return resolveImageLocation(rawSrc, {
    documentDir: options.imageDocumentDir,
    rootUrl: options.imageRootUrl ?? options.rootUrl,
    imageRoots: options.imageRoots,
    cacheBust: options.imageCacheBust,
  });
}

function renderExpandedImage(
  doc: Document,
  source: string,
  token: InlineToken,
  className: string,
): HTMLElement {
  const outer = span(doc, `${className} ne-expanded md-expand`);
  for (const [name, value] of Object.entries(tokenAttrs(token))) {
    outer.setAttribute(name, value);
  }
  outer.setAttribute("md-inline", token.attrs.imageSyntax === "html"
    ? "imgtag" : token.attrs.imageSyntax === "reference" ? "refimg" : "image");
  const meta = span(doc, "ne-meta md-meta md-content ne-image-src", token.raw);
  outer.append(meta);
  void source;
  return outer;
}

function imageMetaComponents(
  source: string,
  token: InlineToken,
): { before: string; middle: string; after: string } {
  if (token.attrs.imageSyntax === "reference") {
    const labelEnd = (token.attrs.labelEnd ?? token.start) + 1;
    return {
      before: source.slice(token.start, labelEnd),
      middle: source.slice(labelEnd, token.end),
      after: "",
    };
  }
  const open = token.attrs.openParen;
  const close = token.attrs.closeParen;
  if (open !== undefined && close !== undefined) {
    return {
      before: source.slice(token.start, open + 1),
      middle: source.slice(open + 1, close),
      after: source.slice(close, token.end),
    };
  }
  return {
    before: source.slice(token.start, token.end),
    middle: "",
    after: "",
  };
}

function emptyImageButtons(
  doc: Document,
  outer: HTMLElement,
  token: InlineToken,
): void {
  const actions = span(doc, "ne-image-actions md-image-actions");
  actions.contentEditable = "false";
  const input = doc.createElement("button");
  input.type = "button";
  input.className = "ne-image-button ne-image-input md-image-btn md-image-input-src-btn";
  input.setAttribute("data-label", "Enter image path");
  input.setAttribute("aria-label", "Enter image path");
  input.setAttribute("data-token-start", String(token.start));
  input.setAttribute("data-token-end", String(token.end));
  const pick = doc.createElement("button");
  pick.type = "button";
  pick.className = "ne-image-button ne-image-pick md-image-btn md-image-pick-file-btn";
  pick.setAttribute("data-label", "");
  pick.setAttribute("aria-label", "Select local image");
  pick.setAttribute("title", "Select local image");
  pick.setAttribute("data-token-start", String(token.start));
  pick.setAttribute("data-token-end", String(token.end));
  actions.append(input, pick);
  outer.append(actions);
}

function resolveWithHost(
  rawSrc: string,
  token: InlineToken,
  resolved: ReturnType<typeof resolveImageLocation>,
  options: InlineRenderOptions,
): string | Promise<string> | null {
  if (!options.imageResolver) return null;
  const request = {
    src: rawSrc,
    syntax: (token.attrs.imageSyntax === "html"
      ? "html"
      : token.attrs.imageSyntax === "reference" ? "reference" : "markdown") as
      "markdown" | "reference" | "html",
    alt: token.attrs.altText ?? token.attrs.alt ?? "",
    title: token.attrs.title ?? "",
    ...(token.attrs.ref ? { ref: token.attrs.ref } : {}),
    blockId: options.imageBlockId ?? "",
    tokenStart: token.start,
    tokenEnd: token.end,
    ...(options.imageDocumentDir ? { documentDir: options.imageDocumentDir } : {}),
    ...(options.imageRootUrl || options.rootUrl
      ? { rootUrl: options.imageRootUrl ?? options.rootUrl ?? "" } : {}),
    ...(options.imageRoots ? { imageRoots: options.imageRoots } : {}),
    kind: resolved.kind,
    ...(resolved.absolutePath ? { absolutePath: resolved.absolutePath } : {}),
  };
  try {
    return options.imageResolver(request);
  } catch {
    return null;
  }
}

function appendMarkdownImagePreview(
  doc: Document,
  outer: HTMLElement,
  token: InlineToken,
  options: InlineRenderOptions,
): void {
  const rawSrc = token.attrs.src ?? "";
  const resolved = resolveForToken(rawSrc, options);
  const hostUrl = resolveWithHost(rawSrc, token, resolved, options);
  const initialUrl = typeof hostUrl === "string" && hostUrl
    ? hostUrl : resolved.loadUrl;
  const image = doc.createElement("img");
  image.className = "ne-image-preview";
  image.setAttribute("src", initialUrl);
  image.setAttribute("data-image-src", initialUrl);
  image.setAttribute("data-load-key", imageLoadKey(initialUrl));
  if (resolved.absolutePath) image.setAttribute("data-absolute-path", resolved.absolutePath);
  if (hostUrl && typeof hostUrl !== "string") {
    void hostUrl.then((value) => {
      if (!value || !image.isConnected) return;
      image.setAttribute("src", value);
      image.setAttribute("data-image-src", value);
      image.setAttribute("data-load-key", imageLoadKey(value));
      applyImageLoadState(
        outer, image, value,
        options.imageLoadStore ?? defaultImageLoadStore(),
      );
    }).catch(() => undefined);
  }
  image.setAttribute("alt", token.attrs.altText ?? token.attrs.alt ?? "");
  image.setAttribute("data-src", rawSrc);
  image.setAttribute("data-syntax", token.attrs.imageSyntax ?? "markdown");
  image.setAttribute("data-kulangsu-source", rawSrc);
  image.setAttribute("data-kulangsu-image-syntax", token.attrs.imageSyntax === "html" ? "html" : "markdown");
  image.setAttribute("data-kulangsu-image-zoom", "100");
  const title = renderTitle(token);
  if (title !== null) image.setAttribute("title", title);
  image.setAttribute("data-token-start", String(token.start));
  image.setAttribute("data-token-end", String(token.end));
  image.setAttribute("referrerpolicy", "no-referrer");
  image.setAttribute("draggable", "false");
  if (resolved.kind === "data") outer.setAttribute("data-is-data-src", "true");
  const cleanSrc = rawSrc.split(/[?#]/, 1)[0] ?? rawSrc;
  if (/\.svg$/i.test(cleanSrc)) outer.classList.add("md-svg-img");
  if (token.raw.includes("\n")) outer.classList.add("md-image-multi-line");
  applyImageLoadState(
    outer, image, initialUrl,
    options.imageLoadStore ?? defaultImageLoadStore(),
  );
  outer.append(image);
}

function appendHtmlImageHost(
  doc: Document,
  outer: HTMLElement,
  token: InlineToken,
  info: ReturnType<typeof parseHtmlImageInfo>,
  options: InlineRenderOptions,
): void {
  const host = span(doc, "ne-html-host");
  attachHtmlHost(host, token.raw, false, false, {
    rootUrl: options.imageRootUrl ?? options.rootUrl,
    imageRoots: options.imageRoots,
    documentDir: options.imageDocumentDir,
  });
  const shadowImage = host.shadowRoot?.querySelector("img");
  if (shadowImage) {
    shadowImage.setAttribute("data-kulangsu-source", info.src);
    shadowImage.setAttribute("data-kulangsu-image-syntax", "html");
    shadowImage.setAttribute("data-kulangsu-image-zoom", String(info.zoom));
    if (options.imageResolver && info.src) {
      const resolved = resolveForToken(info.src, options);
      const hostUrl = resolveWithHost(info.src, token, resolved, options);
      const apply = (value: string): void => {
        if (!value) return;
        shadowImage.setAttribute("src", value);
        shadowImage.setAttribute("data-image-src", value);
        shadowImage.setAttribute("data-load-key", imageLoadKey(value));
      };
      if (typeof hostUrl === "string") apply(hostUrl);
      else if (hostUrl) void hostUrl.then(apply).catch(() => undefined);
    }
  }
  outer.append(host);
}

export function renderImageToken(
  doc: Document,
  source: string,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLElement {
  const syntax = token.attrs.imageSyntax ?? "markdown";
  const missingRef = token.attrs.missingRef === true;
  if (options.expanded.has(token.start)) {
    const outer = renderExpandedImage(
      doc, source, token,
      missingRef ? "ne-token ne-image md-image md-no-ref" : "ne-token ne-image md-image",
    );
    outer.setAttribute("data-syntax", syntax);
    outer.setAttribute("data-src", token.attrs.src ?? "");
    outer.setAttribute("data-alt", token.attrs.altText ?? token.attrs.alt ?? "");
    if (!missingRef) appendMarkdownImagePreview(doc, outer, token, options);
    return outer;
  }
  const outer = span(doc, "ne-token ne-image md-image");
  for (const [name, value] of Object.entries(tokenAttrs(token))) {
    outer.setAttribute(name, value);
  }
  outer.setAttribute(
    "md-inline",
    syntax === "reference" ? "refimg" : "image",
  );
  outer.setAttribute("data-syntax", syntax);
  outer.setAttribute("data-src", token.attrs.src ?? "");
  outer.setAttribute("data-alt", token.attrs.altText ?? token.attrs.alt ?? "");
  if (missingRef) {
    outer.classList.add("md-no-ref");
    outer.setAttribute("data-ref", token.attrs.ref ?? "");
    const hint = `Please define image reference by \n[${token.attrs.ref ?? ""}]: http://example.png`;
    outer.setAttribute("data-hint", hint);
    outer.append(doc.createTextNode(token.raw));
    return outer;
  }
  if (syntax === "reference") {
    outer.setAttribute("data-ref", token.attrs.ref ?? "");
  }
  const components = imageMetaComponents(source, token);
  const open = token.attrs.openParen;
  const close = token.attrs.closeParen;
  const inner = open !== undefined && close !== undefined
    ? source.slice(open + 1, close)
    : "";
  const empty = syntax === "markdown" && inner.trim() === "";
  if (empty) {
    outer.classList.add("ne-image-empty");
    outer.append(span(doc, "ne-meta ne-image-edge md-meta md-content md-image-before-src", components.before));
    outer.append(span(doc, "ne-meta ne-image-dest md-meta md-content md-image-src-span", components.middle));
    emptyImageButtons(doc, outer, token);
    outer.append(span(doc, "ne-meta ne-image-edge md-meta md-content md-image-after-src", components.after));
    return outer;
  }
  outer.append(span(doc, "ne-meta ne-image-src md-meta md-content md-image-before-src", components.before));
  if (components.middle) {
    const middleClass = syntax === "reference"
      ? "ne-meta ne-image-src md-meta md-content md-image-src-span"
      : "ne-meta ne-image-src md-meta md-content md-image-src-span";
    outer.append(span(doc, middleClass, components.middle));
  }
  if (components.after) {
    outer.append(span(doc, "ne-meta ne-image-src md-meta md-content md-image-after-src", components.after));
  }
  appendMarkdownImagePreview(doc, outer, token, options);
  return outer;
}

export function renderHtmlImageToken(
  doc: Document,
  source: string,
  token: InlineToken,
  options: InlineRenderOptions,
): HTMLElement {
  if (options.expanded.has(token.start)) {
    const outer = renderExpandedImage(
      doc, source, token, "ne-token ne-html md-html-inline md-image ne-html-image",
    );
    const info = parseHtmlImageInfo(source, token.start, token.end);
    outer.setAttribute("data-syntax", "html");
    outer.setAttribute("data-src", info.src);
    appendHtmlImageHost(doc, outer, token, info, options);
    return outer;
  }
  const outer = span(doc, "ne-token ne-html md-html-inline md-image ne-html-image");
  for (const [name, value] of Object.entries(tokenAttrs(token))) {
    outer.setAttribute(name, value);
  }
  outer.setAttribute("md-inline", "imgtag");
  outer.setAttribute("data-syntax", "html");
  const info = parseHtmlImageInfo(source, token.start, token.end);
  outer.setAttribute("data-src", info.src);
  outer.setAttribute("data-alt", info.alt);
  if (info.width) outer.setAttribute("data-width", info.width);
  if (info.height) outer.setAttribute("data-height", info.height);
  if (info.zoom !== 100) outer.setAttribute("data-zoom", String(info.zoom));
  if (info.align) outer.setAttribute("data-align", info.align);
  const meta = span(doc, "ne-meta ne-html-source md-meta", token.raw);
  outer.append(meta);
  appendHtmlImageHost(doc, outer, token, info, options);
  return outer;
}
