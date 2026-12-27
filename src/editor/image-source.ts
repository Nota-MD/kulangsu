import type { DocumentModel } from "../model/types.ts";
import type { InlineToken } from "../parse/inline-lexer.ts";
import {
  htmlImageAttr, parseHtmlImageInfo,
} from "../parse/image-syntax.ts";
import { scanLinkDefinitionLines } from "../parse/link-definition.ts";
import { normalizeReferenceLabel } from "../parse/reference.ts";

export interface ImageEdit {
  blockId: string;
  start: number;
  end: number;
  text: string;
}

export interface ImageEditPlan {
  edits: ImageEdit[];
  selection?: { blockId: string; anchor: number; head: number };
}

export function escapeHtmlAttribute(
  value: string,
  quote = '"',
): string {
  let escaped = value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  if (quote === '"') escaped = escaped.replace(/"/g, "&quot;");
  if (quote === "'") escaped = escaped.replace(/'/g, "&#39;");
  return escaped;
}

export function unescapeHtmlAttribute(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function markdownImageMarkup(
  src: string,
  alt: string,
  title = "",
): string {
  const safeAlt = alt.replace(/[\[\]]/g, "");
  const titlePart = title ? ` "${title.replace(/"/g, '\\"')}"` : "";
  return `![${safeAlt}](${src}${titlePart})`;
}

export function htmlImageMarkup(options: {
  src: string;
  alt: string;
  title?: string;
  zoom?: number;
  style?: string;
}): string {
  const attrs = [
    `src="${escapeHtmlAttribute(options.src)}"`,
    `alt="${escapeHtmlAttribute(options.alt)}"`,
  ];
  if (options.title) {
    attrs.push(`title="${escapeHtmlAttribute(options.title)}"`);
  }
  const styleParts = (options.style ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part && !/^zoom\s*:/i.test(part));
  const zoom = options.zoom ?? 100;
  if (zoom !== 100) styleParts.push(`zoom:${zoom}%;`);
  if (styleParts.length > 0) {
    attrs.push(`style="${escapeHtmlAttribute(styleParts.join(";"))}"`);
  }
  return `<img ${attrs.join(" ")} />`;
}

function angleDestination(src: string): string {
  return src
    .replace(/</g, "%3C")
    .replace(/>/g, "%3E")
    .replace(/\n/g, "%0A");
}

function needsAngleDestination(src: string): boolean {
  if (/[\s<>\n]/.test(src)) return true;
  let depth = 0;
  for (const char of src) {
    if (char === "(") depth += 1;
    if (char === ")") {
      depth -= 1;
      if (depth < 0) return true;
    }
  }
  return depth !== 0;
}

function destinationReplacement(
  src: string,
  destAngle: boolean,
): string {
  if (destAngle) return angleDestination(src);
  if (needsAngleDestination(src)) return `<${angleDestination(src)}>`;
  return src;
}

export function replaceMarkdownImageSource(
  source: string,
  token: InlineToken,
  newSrc: string,
): { source: string; anchor: number; head: number } | null {
  const hrefStart = token.attrs.hrefStart;
  const hrefEnd = token.attrs.hrefEnd;
  if (hrefStart === undefined || hrefEnd === undefined) return null;
  const replacement = destinationReplacement(
    newSrc, token.attrs.destAngle === true,
  );
  const next = `${source.slice(0, hrefStart)}${replacement}${source.slice(hrefEnd)}`;
  return {
    source: next,
    anchor: Math.min(hrefStart + replacement.length, next.length),
    head: Math.min(hrefStart + replacement.length, next.length),
  };
}

export function replaceHtmlImageSource(
  source: string,
  token: InlineToken,
  newSrc: string,
): { source: string; anchor: number; head: number } | null {
  const info = parseHtmlImageInfo(source, token.start, token.end);
  const srcAttr = htmlImageAttr(info.attrs, "src");
  if (srcAttr) {
    const quote = srcAttr.quote;
    let value = escapeHtmlAttribute(newSrc, quote || '"');
    if (!quote && /[\s"'=<>`]/.test(newSrc)) value = `"${value}"`;
    const next = `${source.slice(0, srcAttr.valueStart)}${value}${source.slice(srcAttr.valueEnd)}`;
    return {
      source: next,
      anchor: Math.min(srcAttr.valueStart + value.length, next.length),
      head: Math.min(srcAttr.valueStart + value.length, next.length),
    };
  }
  const tagEnd = token.end;
  const closing = source.slice(tagEnd - 2, tagEnd) === "/>" ? 2 : 1;
  const insertAt = tagEnd - closing;
  const insert = ` src="${escapeHtmlAttribute(newSrc)}"`;
  const next = `${source.slice(0, insertAt)}${insert}${source.slice(insertAt)}`;
  return {
    source: next,
    anchor: insertAt + insert.length,
    head: insertAt + insert.length,
  };
}

export interface ReferenceDefinitionLocation {
  blockId: string;
  hrefStart: number;
  hrefEnd: number;
  destAngle: boolean;
  blockSource: string;
}

export function findReferenceDefinitionLocation(
  doc: DocumentModel,
  label: string,
): ReferenceDefinitionLocation | null {
  const wanted = normalizeReferenceLabel(label);
  if (!wanted) return null;
  for (const block of doc.blocks) {
    if (block.type !== "linkDef") continue;
    const lines = block.source.split("\n");
    let lineOffset = 0;
    let index = 0;
    while (index < lines.length) {
      const scanned = scanLinkDefinitionLines(lines, index);
      if (!scanned) {
        lineOffset += lines[index]!.length + 1;
        index += 1;
        continue;
      }
      if (normalizeReferenceLabel(scanned.label) === wanted) {
        return {
          blockId: block.id,
          hrefStart: lineOffset + scanned.hrefStart,
          hrefEnd: lineOffset + scanned.hrefEnd,
          destAngle: scanned.destAngle,
          blockSource: block.source,
        };
      }
      for (let count = index; count < scanned.end; count += 1) {
        lineOffset += lines[count]!.length + 1;
      }
      index = scanned.end;
    }
  }
  return null;
}

export function updateImageSourcePlan(
  doc: DocumentModel,
  blockId: string,
  token: InlineToken,
  newSrc: string,
  altOverride?: string | null,
): ImageEditPlan | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const syntax = imageSyntaxOf(token);
  if (syntax === "reference") {
    const ref = token.attrs.ref ?? "";
    const location = findReferenceDefinitionLocation(doc, ref);
    if (location) {
      const replacement = destinationReplacement(newSrc, location.destAngle);
      return {
        edits: [{
          blockId: location.blockId,
          start: location.hrefStart,
          end: location.hrefEnd,
          text: replacement,
        }],
        selection: {
          blockId,
          anchor: token.start,
          head: token.start,
        },
      };
    }
    const alt = altOverride ?? token.attrs.altText ?? token.attrs.alt ?? "";
    const replacement = markdownImageMarkup(newSrc, alt, token.attrs.title ?? "");
    return {
      edits: [{
        blockId,
        start: token.start,
        end: token.end,
        text: replacement,
      }],
      selection: {
        blockId,
        anchor: token.start + 2,
        head: token.start + 2 + alt.length,
      },
    };
  }
  let replaced: { source: string; anchor: number; head: number } | null;
  let source = block.source;
  if (syntax === "html") {
    replaced = replaceHtmlImageSource(source, token, newSrc);
  } else {
    replaced = replaceMarkdownImageSource(source, token, newSrc);
    if (replaced && altOverride !== undefined && altOverride !== null) {
      const labelStart = token.attrs.labelStart ?? token.start + 2;
      const labelEnd = token.attrs.labelEnd ?? labelStart;
      const nextSrc = replaced.source;
      replaced = {
        source: `${nextSrc.slice(0, labelStart)}${altOverride}${nextSrc.slice(labelEnd)}`,
        anchor: labelStart + altOverride.length,
        head: labelStart + altOverride.length,
      };
    }
  }
  if (!replaced) return null;
  return {
    edits: [{
      blockId,
      start: 0,
      end: block.source.length,
      text: replaced.source,
    }],
    selection: {
      blockId,
      anchor: replaced.anchor,
      head: replaced.head,
    },
  };
}

export function imageSyntaxOf(token: InlineToken): "markdown" | "reference" | "html" {
  if (token.type === "html" && token.attrs.tagName === "img") return "html";
  const syntax = token.attrs.imageSyntax;
  if (syntax === "reference" || syntax === "html") return syntax;
  return "markdown";
}

export function setImageSyntaxEdit(
  source: string,
  token: InlineToken,
  syntax: "markdown" | "html",
): { source: string; anchor: number; head: number } | null {
  const current = imageSyntaxOf(token);
  if (current === "reference") return null;
  if (current === syntax) {
    const end = token.end;
    return { source, anchor: token.start, head: end };
  }
  if (syntax === "html") {
    const info = current === "html"
      ? parseHtmlImageInfo(source, token.start, token.end)
      : null;
    const markup = htmlImageMarkup({
      src: token.attrs.src ?? "",
      alt: token.attrs.altText ?? token.attrs.alt ?? "",
      title: current === "markdown"
        ? token.attrs.title ?? ""
        : info?.title ?? token.attrs.title ?? "",
      style: info?.style,
      zoom: info?.zoom,
    });
    const next = `${source.slice(0, token.start)}${markup}${source.slice(token.end)}`;
    return {
      source: next,
      anchor: token.start + markup.length,
      head: token.start + markup.length,
    };
  }
  if (current === "html") {
    const info = parseHtmlImageInfo(source, token.start, token.end);
    const extra = info.attrs.some((attr) =>
      !["src", "alt", "title", "style"].includes(attr.name),
    );
    if (extra) return null;
    if (info.width || info.height || info.zoom !== 100) return null;
    const markup = markdownImageMarkup(info.src, info.alt, info.title);
    const next = `${source.slice(0, token.start)}${markup}${source.slice(token.end)}`;
    return {
      source: next,
      anchor: token.start + markup.length,
      head: token.start + markup.length,
    };
  }
  return null;
}

function replaceStyleAttribute(
  source: string,
  token: InlineToken,
  transform: (style: string) => string,
): { source: string; anchor: number; head: number } | null {
  const info = parseHtmlImageInfo(source, token.start, token.end);
  const styleAttr = htmlImageAttr(info.attrs, "style");
  if (!styleAttr) {
    const nextStyle = transform("");
    if (!nextStyle) return null;
    const closing = source.slice(token.end - 2, token.end) === "/>" ? 2 : 1;
    const insertAt = token.end - closing;
    const insert = ` style="${escapeHtmlAttribute(nextStyle)}"`;
    const next = `${source.slice(0, insertAt)}${insert}${source.slice(insertAt)}`;
    return { source: next, anchor: insertAt, head: insertAt + insert.length };
  }
  const nextStyle = transform(styleAttr.value);
  if (nextStyle === styleAttr.value) return null;
  if (!nextStyle) {
    let start = styleAttr.start;
    let end = styleAttr.end;
    while (start > token.start && /\s/.test(source[start - 1] ?? "")) start -= 1;
    if (source[end] === " ") end += 1;
    const next = `${source.slice(0, start)}${source.slice(end)}`;
    return { source: next, anchor: start, head: start };
  }
  const quote = styleAttr.quote || '"';
  let value = escapeHtmlAttribute(nextStyle, quote);
  if (!styleAttr.quote && /\s/.test(nextStyle)) value = `"${value}"`;
  const next = `${source.slice(0, styleAttr.valueStart)}${value}${source.slice(styleAttr.valueEnd)}`;
  return {
    source: next,
    anchor: styleAttr.valueStart + value.length,
    head: styleAttr.valueStart + value.length,
  };
}

export function setImageZoomEdit(
  source: string,
  token: InlineToken,
  zoom: number,
): { source: string; anchor: number; head: number } | null {
  const current = imageSyntaxOf(token);
  if (current === "markdown") {
    const markup = htmlImageMarkup({
      src: token.attrs.src ?? "",
      alt: token.attrs.altText ?? token.attrs.alt ?? "",
      title: token.attrs.title ?? "",
      zoom,
    });
    const next = `${source.slice(0, token.start)}${markup}${source.slice(token.end)}`;
    return {
      source: next,
      anchor: token.start + markup.length,
      head: token.start + markup.length,
    };
  }
  if (current === "html") {
    const result = replaceStyleAttribute(source, token, (style) => {
      const parts = style
        .split(";")
        .map((part) => part.trim())
        .filter((part) => part && !/^zoom\s*:/i.test(part));
      if (zoom !== 100) parts.push(`zoom:${zoom}%;`);
      return parts.join(";");
    });
    if (result) return result;
    if (zoom === 100) {
      const info = parseHtmlImageInfo(source, token.start, token.end);
      if (!htmlImageAttr(info.attrs, "style")) return null;
      return { source, anchor: token.start, head: token.end };
    }
    return null;
  }
  return null;
}
