import { parseDocument } from "../parse/block-parser.ts";
import { stripPrefixSource } from "../model/prefix.ts";
import { parseFrontMatter } from "../render/root-url.ts";
import { documentProfileFromBlocks } from "../model/document-profile.ts";
import type { BlockNode, DocumentModel } from "../model/types.ts";
import {
  buildRenderContexts, createBlockElement, outlineEntries, updateBlockElement,
} from "../render/block-renderer.ts";
import { renderBlockTree } from "../render/block-tree.ts";
import { EXPORT_BASE_CSS } from "./export-base.ts";
import { bundleCss } from "./css-bundle.ts";
import { applySmartRender } from "../text/smart-render.ts";
import { rawHtmlNodes, transformExportDom } from "../render/semantic-html.ts";
import { rawBlockPlaceholder, restoreExportRaw } from "../render/export-raw.ts";

export type ExportPresetName = "html" | "html-no-styles" | "print" | "pdf";

export interface HtmlExportOptions {
  markdown?: string;
  exportProfile?: ExportPresetName;
  doc?: DocumentModel;
  title?: string;
  themeCss?: string;
  themeUrl?: string;
  baseCss?: string;
  includeStyles?: boolean;
  includeBaseCss?: boolean;
  includeThemeCss?: boolean;
  appendHead?: string;
  appendBody?: string;
  readYamlSettings?: boolean;
  includeOutline?: boolean;
  showLineNumbers?: boolean;
  fullDocument?: boolean;
  preserveLineBreaks?: boolean;
  themeBaseUrl?: string;
  documentUrl?: string;
  imageResolver?: (src: string) => string | Promise<string>;
  embedImages?: boolean;
  printCss?: string;
  pageSize?: string;
  pageMargin?: string;
  renderSmartQuotes?: boolean;
  renderSmartDashes?: boolean;
  smartDoubleQuoteStyle?: "curly" | "straight";
  smartSingleQuoteStyle?: "curly" | "straight";
  smartDashStyle?: "en-em" | "em";
}

const DEFAULT_PRINT_CSS = [
  "body.typora-export.for-print { padding: 0; }",
  "body.typora-export.for-print #write { max-width: none; padding: 0; }",
  "body.typora-export.for-print pre.md-fences { overflow: visible; white-space: pre-wrap; }",
  "body.typora-export.for-print table, body.typora-export.for-print pre, body.typora-export.for-print blockquote { break-inside: avoid; }",
  "body.typora-export.for-print h1, body.typora-export.for-print h2, body.typora-export.for-print h3, body.typora-export.for-print h4, body.typora-export.for-print h5, body.typora-export.for-print h6 { break-after: avoid; }",
].join("\n");

export const EXPORT_PRESETS: Record<ExportPresetName, Partial<HtmlExportOptions>> = {
  html: { exportProfile: "html", includeStyles: true },
  "html-no-styles": { exportProfile: "html-no-styles", includeStyles: false },
  print: { exportProfile: "print", includeStyles: true },
  pdf: { exportProfile: "pdf", includeStyles: true },
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function substituteMetaVariables(
  html: string,
  variables: Record<string, string>,
): string {
  return html.replace(
    /<title\b[^>]*>[\s\S]*?<\/title>|<meta\b[^>]*>/gi,
    (tag) =>
      tag.replace(/\$\{([A-Za-z0-9_.-]+)\}/g, (match, key: string) => {
        const value = variables[key.toLowerCase()];
        return value === undefined ? match : escapeHtml(value);
      }),
  );
}

function hostReady(host: HTMLElement): boolean {
  if (host.classList.contains("ne-math-host")) {
    return host.shadowRoot?.querySelector("mjx-container, .ne-math-error") !== null;
  }
  if (host.classList.contains("ne-diagram-host")) {
    return host.shadowRoot?.querySelector("svg, .ne-mermaid-error") !== null;
  }
  return true;
}

async function waitForHosts(root: HTMLElement, timeoutMs = 3000): Promise<void> {
  const deadline = performance.now() + timeoutMs;
  while (performance.now() < deadline) {
    const hosts = Array.from(
      root.querySelectorAll<HTMLElement>(
        ".ne-math-host, .ne-diagram-host, .ne-mermaid-host, .ne-sequence-host, .ne-flow-host",
      ),
    );
    if (hosts.every(hostReady)) return;
    await new Promise((resolve) => window.setTimeout(resolve, 25));
  }
}

function flattenHost(host: HTMLElement, root: HTMLElement): void {
  const htmlBlock = host.closest<HTMLElement>(".ne-block.ne-html");
  if (htmlBlock) {
    const meta = host.previousElementSibling;
    let raw = meta?.classList.contains("ne-meta")
      ? meta.textContent ?? ""
      : "";
    const quoteDepth = Number(htmlBlock.getAttribute("data-ne-quote") ?? "0");
    const listIndent = Number(htmlBlock.getAttribute("data-ne-indent") ?? "0");
    if (quoteDepth > 0 || listIndent > 0) {
      raw = stripPrefixSource(raw, { quoteDepth, listIndent });
    }
    host.replaceWith(
      document.createTextNode(rawBlockPlaceholder(root, raw)),
    );
    return;
  }
  const rawNodes = rawHtmlNodes(host);
  if (rawNodes) {
    host.replaceChildren(...rawNodes);
    host.removeAttribute("data-raw-html");
    host.style.display = host.getAttribute("data-html-block") === "true"
      ? "block" : "inline";
    return;
  }
  const shadow = host.shadowRoot;
  if (!shadow) return;
  const fragment = document.createDocumentFragment();
  for (const child of Array.from(shadow.childNodes)) {
    if (child.nodeType === Node.ELEMENT_NODE && (child as Element).tagName === "STYLE") {
      continue;
    }
    if (
      child.nodeType === Node.ELEMENT_NODE &&
      (child as Element).classList.contains("ne-shadow-html")
    ) {
      for (const inner of Array.from(child.childNodes)) {
        fragment.append(inner.cloneNode(true));
      }
      continue;
    }
    fragment.append(child.cloneNode(true));
  }
  host.replaceChildren(fragment);
  if (host.classList.contains("ne-math-host")) {
    host.style.display = host.getAttribute("data-display") === "true" ? "block" : "inline-block";
    host.style.verticalAlign = "baseline";
  } else if (host.classList.contains("ne-diagram-host")) {
    host.style.display = "block";
  } else {
    host.style.display = host.getAttribute("data-html-block") === "true" ? "block" : "inline";
  }
}

function cleanExportTree(root: HTMLElement, preserveLineBreaks: boolean): void {
  if (!preserveLineBreaks) {
    for (const item of Array.from(root.querySelectorAll(".ne-token.ne-softbreak"))) {
      const next = item.nextElementSibling;
      const adjacentHtml = Boolean(next?.classList.contains("ne-html"));
      item.replaceWith(document.createTextNode(adjacentHtml ? "\n" : " "));
    }
  }
  for (const host of Array.from(
    root.querySelectorAll<HTMLElement>(
      ".ne-math-host, .ne-diagram-host, .ne-mermaid-host, .ne-sequence-host, .ne-flow-host, .ne-html-host, .ne-toc-host",
    ),
  )) {
    flattenHost(host, root);
  }
  for (const button of Array.from(root.querySelectorAll(".ne-task-toggle"))) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.disabled = true;
    input.checked = button.getAttribute("data-checked") === "true";
    button.replaceWith(input);
  }
  for (const selector of [
    ".ne-meta",
    ".ne-image-actions",
    ".code-tooltip",
    ".ne-block.ne-front-matter",
    ".ne-block.ne-rowheaders-directive",
    ".ne-block.ne-link-def",
    ".md-rawblock-tooltip",
  ]) {
    for (const element of Array.from(root.querySelectorAll(selector))) {
      element.remove();
    }
  }
  for (const table of Array.from(root.querySelectorAll("table.ne-table-grid"))) {
    table.classList.add("md-table");
  }
  root.removeAttribute("contenteditable");
  root.classList.remove("ne-editor");
  if (!root.className) root.removeAttribute("class");
}

function renderBlocksToElement(doc: DocumentModel, options: HtmlExportOptions): HTMLElement {
  const root = document.createElement("div");
  root.id = "write";
  root.className = "ne-editor";
  const blocks = doc.blocks;
  const contexts = buildRenderContexts(blocks);
  const elements = new Map<string, HTMLElement>();
  for (const block of blocks) {
    const element = createBlockElement(block);
    updateBlockElement(element, block, new Set(), false, {
      definitions: contexts.definitions,
      headings: contexts.headings,
      alertKind: contexts.alertKinds.get(block.id) ?? null,
      rowHeaders: contexts.rowHeaders.get(block.id) ?? false,
      footnotes: contexts.footnotes,
      showLineNumbers: Boolean(options.showLineNumbers),
      rootUrl: contexts.rootUrl,
      imageRoots: contexts.imageRoots,
    });
    elements.set(block.id, element);
  }
  renderBlockTree(root, blocks, elements);
  return root;
}

function outlineMarkup(blocks: BlockNode[]): string {
  const entries = outlineEntries(blocks);
  if (entries.length === 0) return "";
  const items = entries
    .map(
      (entry) =>
        `<div class="md-toc-item md-toc-h${Math.max(1, Math.min(6, entry.level))}"><a class="md-toc-inner" href="#${escapeHtml(entry.slug)}">${escapeHtml(entry.text)}</a></div>`,
    )
    .join("");
  return `<div class="md-toc ne-export-outline md-export-outline"><div class="md-toc-content">${items}</div></div>`;
}

function frontMatterValue(value: string | undefined): string {
  return value === undefined ? "" : value;
}

function metaTagsFromFrontMatter(variables: Record<string, string>): string {
  const skip = new Set([
    "title", "typora-root-url", "typora-copy-images-to", "header",
    "typora-header", "footer", "typora-footer", "append-head",
    "append-body", "append-head-extra", "append-body-extra",
    "typora-header-extra", "typora-footer-extra",
  ]);
  const tags: string[] = [];
  for (const [key, value] of Object.entries(variables)) {
    if (
      skip.has(key) || key.startsWith("typora-") || key.startsWith("kulangsu-") ||
      key.startsWith("kulangsu.") || !value
    ) continue;
    tags.push(`<meta name="${escapeHtml(key)}" content="${escapeHtml(value)}">`);
  }
  return tags.join("\n");
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function applyImageOptions(
  root: HTMLElement,
  options: HtmlExportOptions,
): Promise<void> {
  if (!options.imageResolver && !options.embedImages && !options.documentUrl) return;
  for (const image of Array.from(root.querySelectorAll("img[src]"))) {
    const original = image.getAttribute("src") ?? "";
    if (!original || original.startsWith("data:")) continue;
    let next = original;
    if (options.documentUrl && !/^[a-z][a-z0-9+.-]*:/i.test(next) && !next.startsWith("//")) {
      try {
        next = new URL(next, options.documentUrl).href;
      } catch {
        // Keep the raw source path when URL resolution fails.
      }
    }
    if (options.imageResolver) next = await options.imageResolver(next);
    if (options.embedImages && /^https?:|^blob:/i.test(next)) {
      try {
        const response = await fetch(next);
        if (response.ok) next = await blobToDataUrl(await response.blob());
      } catch {
        // Keep the resolved URL when embedding fails.
      }
    }
    if (next !== original) image.setAttribute("src", next);
  }
}

async function resolveThemeCss(
  options: HtmlExportOptions,
  profileCss?: string,
): Promise<string> {
  if (options.themeCss !== undefined) {
    return bundleCss(options.themeCss, options.themeBaseUrl);
  }
  if (profileCss) return bundleCss(profileCss, options.themeBaseUrl);
  if (!options.themeUrl) return "";
  try {
    const response = await fetch(options.themeUrl);
    if (response.ok) {
      return await bundleCss(await response.text(), options.themeUrl);
    }
  } catch {
    return "";
  }
  return "";
}

export async function exportHtml(options: HtmlExportOptions = {}): Promise<string> {
  const doc = options.doc ?? parseDocument(options.markdown ?? "");
  const variables = parseFrontMatter(doc.blocks);
  const profile = documentProfileFromBlocks(doc.blocks);
  const yamlRead = options.readYamlSettings === true;
  const profileExport = yamlRead ? profile.exportSettings : {};
  const profileFormat = profileExport.profile;
  const presetName: ExportPresetName | undefined = options.exportProfile ??
    (profileFormat === "html" || profileFormat === "html-no-styles" ||
      profileFormat === "print" || profileFormat === "pdf"
      ? profileFormat
      : undefined);
  const preset = presetName ? EXPORT_PRESETS[presetName] : {};
  const config: HtmlExportOptions = { ...preset, ...options };
  const mode: ExportPresetName = presetName ?? config.exportProfile ?? "html";
  const isPrint = mode === "print" || mode === "pdf";
  const variableView: Record<string, string> = {
    ...variables, ...profile.variables,
  };
  if (profile.title) variableView.title = profile.title;
  const title =
    config.title ||
    profile.title ||
    variables.title ||
    outlineEntries(doc.blocks)[0]?.text.replace(/[*_`~]/g, "") ||
    "Untitled";
  const mount = document.createElement("div");
  mount.style.cssText =
    "position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none;width:900px;";
  document.body.append(mount);
  let bodyHtml = "";
  try {
    const root = renderBlocksToElement(doc, config);
    mount.append(root);
    await waitForHosts(root);
    const preserveBreaks =
      config.preserveLineBreaks ?? profileExport.preserveLineBreaks ?? false;
    cleanExportTree(root, preserveBreaks);
    transformExportDom(root, {
      wrapOnlyChildImages: config.includeStyles !== false,
    });
    const smartQuotes = config.renderSmartQuotes ??
      profileExport.smartQuotesRender ?? false;
    const smartDashes = config.renderSmartDashes ??
      profileExport.smartDashesRender ?? false;
    applySmartRender(root, {
      quotes: smartQuotes,
      dashes: smartDashes,
      doubleQuoteStyle: config.smartDoubleQuoteStyle ??
        profile.editor.smartDoubleQuoteStyle,
      singleQuoteStyle: config.smartSingleQuoteStyle ??
        profile.editor.smartSingleQuoteStyle,
      dashStyle: config.smartDashStyle ?? profile.editor.smartDashStyle,
    });
    await applyImageOptions(root, {
      ...config,
      documentUrl: config.documentUrl ?? options.documentUrl,
    });
    const includeOutline =
      config.includeOutline ?? profileExport.includeOutline ?? false;
    if (includeOutline) {
      const holder = document.createElement("div");
      holder.innerHTML = outlineMarkup(doc.blocks);
      root.prepend(...Array.from(holder.childNodes));
    }
    for (const child of Array.from(root.childNodes)) {
      if (child.nodeType === 1) {
        root.insertBefore(document.createTextNode("\n"), child.nextSibling);
      }
    }
    bodyHtml = restoreExportRaw(
      root,
      config.fullDocument === false ? root.innerHTML : root.outerHTML,
    );
  } finally {
    mount.remove();
  }
  const content = bodyHtml;
  if (config.fullDocument === false) return content;
  const headBase = yamlRead
    ? frontMatterValue(
        profileExport.appendHead ?? variables["append-head"] ?? config.appendHead,
      )
    : (config.appendHead ?? "");
  const headExtra = yamlRead
    ? frontMatterValue(profileExport.appendHeadExtra) ||
      frontMatterValue(variables["append-head-extra"])
    : "";
  const bodyBase = yamlRead
    ? frontMatterValue(
        profileExport.appendBody ?? variables["append-body"] ?? config.appendBody,
      )
    : (config.appendBody ?? "");
  const bodyExtra = yamlRead
    ? frontMatterValue(profileExport.appendBodyExtra) ||
      frontMatterValue(variables["append-body-extra"])
    : "";
  const includeStyles = config.includeStyles !== false;
  let styleTags = "";
  if (includeStyles) {
    if (config.includeBaseCss !== false) {
      styleTags += `<style data-export-style="base">${config.baseCss ?? EXPORT_BASE_CSS}</style>\n`;
    }
    if (config.includeThemeCss !== false) {
      const themeCss = await resolveThemeCss(config, profileExport.themeCss);
      if (themeCss) {
        styleTags += `<style data-export-style="theme">${themeCss}</style>\n`;
      } else if (config.themeUrl) {
        styleTags += `<link rel="stylesheet" href="${escapeHtml(config.themeUrl)}">\n`;
      }
    }
    const printCss =
      config.printCss ?? profileExport.printCss ?? (isPrint ? DEFAULT_PRINT_CSS : "");
    if (isPrint || printCss) {
      const pageSize = config.pageSize ?? profileExport.pageSize ?? "auto";
      const pageMargin = config.pageMargin ?? profileExport.pageMargin ?? "20mm";
      styleTags += `<style data-export-style="print">@page { size: ${pageSize}; margin: ${pageMargin}; }\n${printCss}</style>\n`;
    }
  }
  const head = `${styleTags}${headBase}\n${headExtra}\n`;
  const headWithVars = substituteMetaVariables(head, variableView);
  const bodyAppend = `${bodyBase}\n${bodyExtra}`;
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
${metaTagsFromFrontMatter(variables)}
${headWithVars}</head>
<body class="typora-export${isPrint ? " for-print ne-export-print" : ""}">
<content class="typora-export-content">
${content}
</content>
${bodyAppend}
</body>
</html>
`;
}

export async function exportDocument(
  markdown: string,
  preset: ExportPresetName = "html",
  options: Omit<HtmlExportOptions, "markdown"> = {},
): Promise<string> {
  return exportHtml({
    ...EXPORT_PRESETS[preset],
    ...options,
    markdown,
    exportProfile: preset,
  });
}
