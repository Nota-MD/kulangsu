import DOMPurify from "dompurify";
import { resolveImageSrc, type ImageRoot } from "./root-url.ts";
import { resolveImageLocation } from "./image-resolve.ts";
import { styleWithNonce } from "../styles/page-style.ts";

let cachedCssKey = "";
let cachedCss = "";
let cachedShadowCss = "";
export interface HtmlHostMediaOptions {
  rootUrl?: string;
  imageRoots?: ImageRoot[];
  documentDir?: string;
}

const htmlHosts = new Map<HTMLElement, {
  source: string;
  media?: HtmlHostMediaOptions;
}>();

function collectSheetCss(sheet: CSSStyleSheet): string {
  let css = "";
  for (const rule of Array.from(sheet.cssRules)) {
    if (rule instanceof CSSImportRule) {
      if (rule.styleSheet) {
        try {
          css += collectSheetCss(rule.styleSheet);
        } catch {
          // Cross-origin imported sheets are not inspectable.
        }
      }
      continue;
    }
    css += `${rule.cssText}\n`;
  }
  return css;
}

function splitShadowSelectors(header: string): string[] {
  const selectors: string[] = [];
  let depth = 0;
  let quote = "";
  let current = "";
  for (const char of header) {
    if (quote) {
      current += char;
      if (char === quote) quote = "";
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === "(" || char === "[") depth += 1;
    if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    if (char === "," && depth === 0) {
      selectors.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) selectors.push(current);
  return selectors;
}

function shadowSelector(selector: string): string | null {
  let value = selector.trim();
  if (!value) return null;
  value = value.replace(/\.ne-editor#write(?![\w-])/g, ":host-context(.ne-editor)");
  value = value.replace(/\.ne-editor(?![\w-])/g, ":host-context(.ne-editor)");
  if (value === ":host-context(.ne-editor)") return null;
  return value;
}

function transformShadowRules(css: string): string {
  let output = "";
  let index = 0;
  while (index < css.length) {
    while (index < css.length && /\s/.test(css[index]!)) index += 1;
    if (index >= css.length) break;
    let brace = -1;
    let quote = "";
    for (let cursor = index; cursor < css.length; cursor += 1) {
      const char = css[cursor]!;
      if (quote) {
        if (char === "\\") cursor += 1;
        else if (char === quote) quote = "";
        continue;
      }
      if (char === '"' || char === "'") {
        quote = char;
        continue;
      }
      if (char === "{") {
        brace = cursor;
        break;
      }
    }
    if (brace < 0) break;
    const header = css.slice(index, brace).trim();
    let depth = 1;
    let cursor = brace + 1;
    quote = "";
    while (cursor < css.length && depth > 0) {
      const char = css[cursor]!;
      if (quote) {
        if (char === "\\") cursor += 1;
        else if (char === quote) quote = "";
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === "{") {
        depth += 1;
      } else if (char === "}") {
        depth -= 1;
      }
      cursor += 1;
    }
    const body = css.slice(brace + 1, cursor - 1);
    if (header.startsWith("@media") || header.startsWith("@supports") ||
      header.startsWith("@layer") || header.startsWith("@container")) {
      output += `${header} {\n${transformShadowRules(body)}\n}\n`;
    } else if (header.startsWith("@")) {
      output += `${header} {${body}}\n`;
    } else {
      const selectors = splitShadowSelectors(header)
        .map(shadowSelector)
        .filter((item): item is string => Boolean(item));
      if (selectors.length > 0) {
        output += `${selectors.join(", ")} {${body}}\n`;
      }
    }
    index = cursor;
  }
  return output;
}

function documentCss(): string {
  const sheets = Array.from(document.styleSheets);
  const key = sheets
    .map((sheet) => sheet.href ?? sheet.ownerNode?.textContent?.length ?? 0)
    .join("|");
  if (key === cachedCssKey && cachedCss) return cachedCss;
  let css = "";
  for (const sheet of sheets) {
    try {
      css += collectSheetCss(sheet);
    } catch {
      // Cross-origin stylesheets cannot be inspected; the shadow host keeps
      // inheriting document typography from its light DOM parent.
    }
  }
  cachedCssKey = key;
  cachedCss = css;
  cachedShadowCss = transformShadowRules(css);
  return css;
}

function shadowDocumentCss(): string {
  const raw = documentCss();
  return raw ? cachedShadowCss : "";
}

export function invalidateThemeCssCache(): void {
  cachedCssKey = "";
  cachedCss = "";
  cachedShadowCss = "";
}

const IFRAME_SANDBOX =
  "allow-scripts allow-forms allow-popups allow-modals allow-presentation allow-same-origin";

function sandboxFrames(html: string): string {
  if (!/<iframe\b/i.test(html)) return html;
  const template = document.createElement("template");
  template.innerHTML = html;
  for (const frame of Array.from(template.content.querySelectorAll("iframe"))) {
    frame.setAttribute("sandbox", IFRAME_SANDBOX);
  }
  return template.innerHTML;
}

export function sanitizeHtml(source: string, internal = false): string {
  const safe = DOMPurify.sanitize(source, {
    ADD_TAGS: ["iframe", "video", "audio", "source", "track"],
    ADD_ATTR: [
      "style", "allowfullscreen", "frameborder", "scrolling", "controls",
      "poster", "preload", "loop", "muted", "playsinline", "autoplay",
      "sandbox", "allowtransparency", "target", "rel",
    ],
    FORBID_TAGS: ["style", "meta", "link", "base"],
    ...(internal ? {} : { FORBID_ATTR: ["class", "id"], ALLOW_DATA_ATTR: false }),
  });
  return sandboxFrames(safe);
}

export function isInvisibleHtmlSource(source: string): boolean {
  return /^<(?:script|style|meta|link|base)\b/i.test(source.trimStart());
}

const baseStyle = `
:host { display: inline; }
:host([data-html-block="true"]) { display: block; }
#write.ne-shadow-html { max-width: none; margin: 0; padding: 0; display: inline; }
:host([data-html-block="true"]) #write.ne-shadow-html { display: block; }
#write .ne-raw-html-source { margin: 0; padding: 0; white-space: pre-wrap; font-family: var(--monospace, monospace); }
:host(.ne-in-text-selection) #write.ne-shadow-html { background: var(--select-text-bg-color, #b5d6fc); }
`;

function resolveMediaUrls(root: Element, options?: HtmlHostMediaOptions): void {
  if (!options || (!options.rootUrl && !options.imageRoots?.length && !options.documentDir)) return;
  const selector = "img[src], video[src], audio[src], source[src], track[src], video[poster]";
  for (const element of Array.from(root.querySelectorAll(selector))) {
    for (const attr of ["src", "poster"]) {
      const value = element.getAttribute(attr);
      if (!value) continue;
      const resolved = options.documentDir
        ? resolveImageLocation(value, {
          documentDir: options.documentDir,
          rootUrl: options.rootUrl,
          imageRoots: options.imageRoots,
        }).loadUrl
        : resolveImageSrc(value, options.rootUrl ?? "", options.imageRoots ?? []);
      if (resolved !== value) element.setAttribute(attr, resolved);
    }
  }
}

function renderHost(host: HTMLElement, source: string, media?: HtmlHostMediaOptions): void {
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const doc = host.ownerDocument;
  const rawOnly = host.getAttribute("data-raw-html") === "true";
  if (rawOnly) {
    const style = styleWithNonce(doc);
    style.textContent = `${baseStyle}\n${shadowDocumentCss()}`;
    const write = doc.createElement("div");
    write.id = "write";
    write.className = "ne-shadow-html";
    const pre = doc.createElement("pre");
    pre.className = "ne-raw-html-source";
    pre.textContent = source;
    write.append(pre);
    shadow.replaceChildren(style, write);
    return;
  }
  const safe = sanitizeHtml(source, host.classList.contains("ne-toc-host"));
  const style = styleWithNonce(doc);
  style.textContent = `${baseStyle}\n${shadowDocumentCss()}`;
  const write = doc.createElement("div");
  write.id = "write";
  write.className = "ne-shadow-html";
  write.innerHTML = safe;
  shadow.replaceChildren(style, write);
  resolveMediaUrls(write, media);
}

export function attachHtmlHost(
  host: HTMLElement,
  source: string,
  block: boolean,
  rawOnly = false,
  media?: HtmlHostMediaOptions,
): void {
  host.classList.add("ne-html-host");
  host.setAttribute("contenteditable", "false");
  host.setAttribute("data-html-block", String(block));
  if (rawOnly) host.setAttribute("data-raw-html", "true");
  htmlHosts.set(host, { source, media });
  renderHost(host, source, media);
}

export function refreshHtmlHosts(): void {
  for (const [host, entry] of Array.from(htmlHosts.entries())) {
    if (!host.isConnected) {
      htmlHosts.delete(host);
      continue;
    }
    renderHost(host, entry.source, entry.media);
  }
}
