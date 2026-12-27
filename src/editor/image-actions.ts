import { findBlock } from "../model/document.ts";
import { documentProfileFromBlocks } from "../model/document-profile.ts";
import type {
  DocumentModel, EditorHost, ImageActionContext, ImageSyntax,
  PickedImage, SourceSelection,
} from "../model/types.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import { collectLinkDefinitions } from "../parse/reference.ts";
import {
  htmlImageAttr, parseHtmlImageInfo,
} from "../parse/image-syntax.ts";
import { resolveImageLocation } from "../render/image-resolve.ts";
import {
  imageSyntaxOf, markdownImageMarkup, updateImageSourcePlan,
  type ImageEdit,
} from "./image-source.ts";

export interface ImagePlan {
  blockId: string;
  newSource: string;
  anchor: number;
  head: number;
  edits?: ImageEdit[];
}

export function findImageToken(
  tokens: InlineToken[],
  offset: number,
): InlineToken | null {
  for (const token of tokens) {
    const isImage = token.type === "image" ||
      (token.type === "html" && token.attrs.tagName === "img" &&
        (token.attrs.htmlKind === "void" || token.attrs.htmlKind === "tag"));
    if (isImage && token.start <= offset && offset <= token.end) {
      return token;
    }
    if (token.children) {
      const nested = findImageToken(token.children, offset);
      if (nested) return nested;
    }
  }
  return null;
}

function imageTokens(doc: DocumentModel): InlineToken[] {
  const definitions = collectLinkDefinitions(doc.blocks);
  const output: InlineToken[] = [];
  const visit = (tokens: InlineToken[]): void => {
    for (const token of tokens) {
      if (
        token.type === "image" ||
        (token.type === "html" && token.attrs.tagName === "img" &&
          (token.attrs.htmlKind === "void" || token.attrs.htmlKind === "tag"))
      ) {
        output.push(token);
      }
      if (token.children) visit(token.children);
    }
  };
  const seen = new Set<number>();
  for (const block of doc.blocks) {
    if (!block.source.includes("!") && !block.source.includes("<img")) continue;
    const tokens = lexInline(block.source, 0, block.source.length, definitions);
    visit(tokens);
    seen.add(tokens.length);
  }
  void seen;
  return output;
}

function htmlImageFallback(
  source: string,
  offset: number,
): { start: number; end: number; token: InlineToken } | null {
  const pattern = /<img\b[^>]*\/?>/gi;
  for (const match of source.matchAll(pattern)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (offset < start || offset > end) continue;
    const token: InlineToken = {
      type: "html",
      start,
      end,
      raw: match[0],
      attrs: { htmlKind: "void", tagName: "img", imageSyntax: "html" },
    };
    return { start, end, token };
  }
  return null;
}

export function imageActionContext(
  doc: DocumentModel,
  selection: SourceSelection,
  host: EditorHost,
): ImageActionContext | null {
  const block = findBlock(doc, selection.blockId);
  if (!block) return null;
  const profile = documentProfileFromBlocks(doc.blocks);
  const definitions = collectLinkDefinitions(doc.blocks);
  const tokens = lexInline(block.source, 0, block.source.length, definitions);
  let token = findImageToken(tokens, selection.anchor) ??
    findImageToken(tokens, selection.head);
  if (!token) {
    const fallback = htmlImageFallback(block.source, selection.anchor) ??
      htmlImageFallback(block.source, selection.head);
    token = fallback?.token ?? null;
  }
  if (!token) return null;
  const isHtml = token.type === "html";
  if (isHtml) {
    const info = parseHtmlImageInfo(block.source, token.start, token.end);
    const rootUrl = host.rootUrl ?? profile.rootUrl;
    const roots = host.imageRoots ?? profile.imageRoots;
    const resolved = resolveImageLocation(info.src, {
      documentDir: host.documentDir,
      rootUrl,
      imageRoots: roots,
    });
    return {
      src: info.src,
      alt: info.alt,
      title: info.title,
      syntax: "html",
      blockId: block.id,
      tokenStart: token.start,
      tokenEnd: token.end,
      copyTo: profile.assets.copyTo,
      rootUrl,
      resolvedSrc: resolved.loadUrl,
      ...(resolved.absolutePath ? { absolutePath: resolved.absolutePath } : {}),
      ...(host.documentDir ? { documentDir: host.documentDir } : {}),
      ...(info.width ? { width: info.width } : {}),
      ...(info.height ? { height: info.height } : {}),
      zoom: info.zoom,
      ...(info.align ? { align: info.align } : {}),
      style: info.style,
    };
  }
  const syntax = imageSyntaxOf(token) as ImageSyntax;
  const src = token.attrs.src ?? "";
  const rootUrl = host.rootUrl ?? profile.rootUrl;
  const roots = host.imageRoots ?? profile.imageRoots;
  const resolved = resolveImageLocation(src, {
    documentDir: host.documentDir,
    rootUrl,
    imageRoots: roots,
  });
  return {
    src,
    alt: token.attrs.altText ?? token.attrs.alt ?? "",
    title: token.attrs.title ?? "",
    syntax,
    ...(token.attrs.ref ? { ref: token.attrs.ref } : {}),
    blockId: block.id,
    tokenStart: token.start,
    tokenEnd: token.end,
    copyTo: profile.assets.copyTo,
    rootUrl,
    resolvedSrc: resolved.loadUrl,
    ...(resolved.absolutePath ? { absolutePath: resolved.absolutePath } : {}),
    ...(host.documentDir ? { documentDir: host.documentDir } : {}),
  };
}

function planFromSource(
  context: ImageActionContext,
  source: string,
  selection: { anchor: number; head: number },
): ImagePlan {
  return {
    blockId: context.blockId,
    newSource: source,
    anchor: selection.anchor,
    head: selection.head,
  };
}

function removeTokenPlan(
  blockSource: string,
  context: ImageActionContext,
): ImagePlan {
  const next = `${blockSource.slice(0, context.tokenStart)}${blockSource.slice(context.tokenEnd)}`;
  const anchor = Math.min(context.tokenStart, next.length);
  return planFromSource(context, next, { anchor, head: anchor });
}

export async function runImageHostAction(
  action: string,
  doc: DocumentModel,
  selection: SourceSelection,
  host: EditorHost,
): Promise<ImagePlan | null> {
  const context = imageActionContext(doc, selection, host);
  if (!context) return null;
  const block = findBlock(doc, context.blockId);
  if (!block) return null;
  if (action === "delete" || action === "delete-file") {
    const handler = action === "delete-file"
      ? host.deleteImageFile ?? host.deleteImage
      : host.deleteImage;
    if (!handler) {
      if (action === "delete") return removeTokenPlan(block.source, context);
      return null;
    }
    const removed = await handler(context);
    if (!removed) return null;
    return removeTokenPlan(block.source, context);
  }
  const handlers: Record<
    string,
    ((image: ImageActionContext) => Promise<PickedImage | null>) | undefined
  > = {
    upload: host.uploadImage,
    move: host.moveImage,
    copy: host.copyImage,
    rename: host.renameImage,
  };
  const handler = handlers[action];
  if (!handler) return null;
  const picked = await handler(context);
  if (!picked || !picked.src.trim()) return null;
  const definitions = collectLinkDefinitions(doc.blocks);
  const tokens = lexInline(block.source, 0, block.source.length, definitions);
  const token = findImageToken(tokens, context.tokenStart) ??
    htmlImageFallback(block.source, context.tokenStart)?.token;
  if (!token) {
    const alt = picked.alt?.trim() || context.alt || "image";
    const markdown = markdownImageMarkup(picked.src, alt);
    const newSource = block.source.slice(0, context.tokenStart) +
      markdown + block.source.slice(context.tokenEnd);
    return planFromSource(context, newSource, {
      anchor: context.tokenStart + 2,
      head: context.tokenStart + 2 + alt.length,
    });
  }
  const altOverride = picked.alt?.trim() ? picked.alt.trim() : null;
  const editPlan = updateImageSourcePlan(
    doc, block.id, token, picked.src,
    context.syntax === "html" ? null : altOverride,
  );
  if (!editPlan) return null;
  const first = editPlan.edits[0]!;
  if (editPlan.edits.length > 1 || first.blockId !== block.id ||
    first.start !== 0 || first.end !== block.source.length) {
    return {
      blockId: block.id,
      newSource: block.source,
      anchor: context.tokenStart,
      head: context.tokenStart,
      edits: editPlan.edits,
    };
  }
  const sel = editPlan.selection ?? { anchor: first.text.length, head: first.text.length };
  return planFromSource(context, first.text, {
    anchor: sel.anchor, head: sel.head,
  });
}

export async function pickLocalImageMarkdown(
  host: EditorHost,
): Promise<string | null> {
  let picked: PickedImage[] = [];
  if (host.pickImages) {
    picked = await host.pickImages();
  } else if (host.pickImage) {
    const single = await host.pickImage();
    if (single) picked = [single];
  }
  const valid = picked.filter((image) => image.src.trim().length > 0);
  if (valid.length === 0) return null;
  return valid.map((image) => {
    const fallback = image.src.split(/[/\\]/).pop()?.replace(/\.[^.]+$/, "") || "image";
    return markdownImageMarkup(image.src, image.alt?.trim() || fallback);
  }).join("\n\n");
}

export { htmlImageAttr, imageTokens };
