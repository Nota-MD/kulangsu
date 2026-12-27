import { cloneDocument } from "../model/document.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import { collectLinkDefinitions } from "../parse/reference.ts";
import {
  htmlImageAttr, parseHtmlImageInfo,
} from "../parse/image-syntax.ts";
import type { CommandOutcome } from "./block-commands.ts";
import {
  findReferenceDefinitionLocation, markdownImageMarkup,
  replaceHtmlImageSource, replaceMarkdownImageSource,
  setImageSyntaxEdit, setImageZoomEdit, updateImageSourcePlan,
  type ImageEdit,
} from "./image-source.ts";

export interface ImageCommandPayload {
  oldSrc?: unknown;
  src?: unknown;
  alt?: unknown;
  zoom?: unknown;
  syntax?: unknown;
}

interface ImageMatch {
  blockIndex: number;
  token: InlineToken;
  syntax: "markdown" | "reference" | "html";
  src: string;
}

function isHtmlImage(token: InlineToken): boolean {
  return token.type === "html" && token.attrs.tagName === "img" &&
    (token.attrs.htmlKind === "void" || token.attrs.htmlKind === "tag");
}

function collectImageTokens(
  tokens: InlineToken[],
  output: InlineToken[],
): InlineToken[] {
  for (const token of tokens) {
    if (token.type === "image" || isHtmlImage(token)) output.push(token);
    if (token.children) collectImageTokens(token.children, output);
  }
  return output;
}

function matchesInBlock(
  blockSource: string,
  tokens: InlineToken[],
): ImageMatch[] {
  const matches: ImageMatch[] = [];
  for (const token of collectImageTokens(tokens, [])) {
    const syntax = isHtmlImage(token)
      ? "html" as const
      : token.attrs.imageSyntax === "reference"
        ? "reference" as const
        : "markdown" as const;
    const src = syntax === "html"
      ? parseHtmlImageInfo(blockSource, token.start, token.end).src
      : token.attrs.src ?? "";
    matches.push({
      blockIndex: 0,
      token,
      syntax,
      src,
    });
  }
  return matches;
}

function imageTargets(doc: DocumentModel): ImageMatch[] {
  const output: ImageMatch[] = [];
  const definitions = collectLinkDefinitions(doc.blocks);
  doc.blocks.forEach((block, blockIndex) => {
    if (block.type === "code" || block.type === "math" ||
      block.type === "frontMatter" || block.type === "linkDef") return;
    const tokens = lexInline(block.source, 0, block.source.length, definitions);
    for (const match of matchesInBlock(block.source, tokens)) {
      match.blockIndex = blockIndex;
      output.push(match);
    }
  });
  return output;
}

function selectedImageTarget(
  doc: DocumentModel,
  selection: SourceSelection,
): ImageMatch | null {
  const index = doc.blocks.findIndex((block) => block.id === selection.blockId);
  if (index < 0) return null;
  const block = doc.blocks[index]!;
  const definitions = collectLinkDefinitions(doc.blocks);
  const low = Math.min(selection.anchor, selection.head);
  const high = Math.max(selection.anchor, selection.head);
  const tokens = lexInline(block.source, 0, block.source.length, definitions);
  for (const match of matchesInBlock(block.source, tokens)) {
    if (match.token.start <= high && low <= match.token.end) {
      match.blockIndex = index;
      return match;
    }
  }
  return null;
}

function clampSelection(
  doc: DocumentModel,
  selection: SourceSelection,
): SourceSelection {
  const block = doc.blocks.find((item) => item.id === selection.blockId) ??
    doc.blocks[0];
  if (!block) return selection;
  const anchor = Math.max(0, Math.min(block.source.length, selection.anchor));
  const head = Math.max(0, Math.min(block.source.length, selection.head));
  return { blockId: block.id, anchor, head };
}

function applyEdits(next: DocumentModel, edits: ImageEdit[]): void {
  const byBlock = new Map<string, ImageEdit[]>();
  for (const edit of edits) {
    const list = byBlock.get(edit.blockId) ?? [];
    list.push(edit);
    byBlock.set(edit.blockId, list);
  }
  for (const [blockId, list] of byBlock.entries()) {
    const block = next.blocks.find((item) => item.id === blockId);
    if (!block) continue;
    let source = block.source;
    const sorted = list.slice().sort((left, right) => right.start - left.start);
    for (const edit of sorted) {
      source = `${source.slice(0, edit.start)}${edit.text}${source.slice(edit.end)}`;
    }
    block.source = source;
  }
}

function matchingTargets(
  doc: DocumentModel,
  selection: SourceSelection,
  oldSrc: string,
): ImageMatch[] {
  if (oldSrc) {
    return imageTargets(doc).filter((target) => target.src === oldSrc);
  }
  const selected = selectedImageTarget(doc, selection);
  return selected ? [selected] : [];
}

export function setImageSourceOutcome(
  doc: DocumentModel,
  selection: SourceSelection,
  payload: ImageCommandPayload,
): CommandOutcome | null {
  const oldSrc = typeof payload.oldSrc === "string" ? payload.oldSrc : "";
  const src = typeof payload.src === "string" ? payload.src.trim() : "";
  if (!src) return null;
  const altOverride = typeof payload.alt === "string" ? payload.alt : null;
  const next = cloneDocument(doc);
  let changed = false;
  const edits: ImageEdit[] = [];
  const definitions = collectLinkDefinitions(next.blocks);
  const targets = matchingTargets(doc, selection, oldSrc);
  for (const target of targets) {
    const block = next.blocks[target.blockIndex]!;
    if (target.syntax === "reference") {
      const plan = updateImageSourcePlan(
        next, block.id, target.token, src, altOverride,
      );
      if (plan) {
        edits.push(...plan.edits);
        changed = true;
      }
      continue;
    }
    if (target.syntax === "html") {
      const replaced = replaceHtmlImageSource(block.source, target.token, src);
      if (!replaced) continue;
      block.source = replaced.source;
      changed = true;
      continue;
    }
    if (altOverride !== null) {
      const markup = markdownImageMarkup(
        src, altOverride, target.token.attrs.title ?? "",
      );
      const replacement = `${block.source.slice(0, target.token.start)}${markup}${block.source.slice(target.token.end)}`;
      block.source = replacement;
      changed = true;
      continue;
    }
    const replaced = replaceMarkdownImageSource(
      block.source, target.token, src,
    );
    if (!replaced) continue;
    block.source = replaced.source;
    changed = true;
  }
  if (edits.length > 0) applyEdits(next, edits);
  void definitions;
  if (!changed) return null;
  return { doc: next, selection: clampSelection(next, selection) };
}

export function removeImageSourceOutcome(
  doc: DocumentModel,
  selection: SourceSelection,
  payload: ImageCommandPayload,
): CommandOutcome | null {
  const oldSrc = typeof payload.oldSrc === "string" ? payload.oldSrc : "";
  if (!oldSrc) return null;
  const next = cloneDocument(doc);
  let changed = false;
  const targets = matchingTargets(doc, selection, oldSrc)
    .sort((left, right) => right.blockIndex - left.blockIndex ||
      right.token.start - left.token.start);
  for (const target of targets) {
    const block = next.blocks[target.blockIndex]!;
    const source = `${block.source.slice(0, target.token.start)}${block.source.slice(target.token.end)}`;
    block.source = source;
    changed = true;
  }
  if (!changed) return null;
  return { doc: next, selection: clampSelection(next, selection) };
}

export function setImageSyntaxOutcome(
  doc: DocumentModel,
  selection: SourceSelection,
  payload: ImageCommandPayload,
): CommandOutcome | null {
  const oldSrc = typeof payload.oldSrc === "string" ? payload.oldSrc : "";
  const syntax = payload.syntax === "html" ? "html" : "markdown";
  if (!oldSrc) return null;
  const next = cloneDocument(doc);
  let changed = false;
  const targets = matchingTargets(doc, selection, oldSrc)
    .sort((left, right) => right.blockIndex - left.blockIndex ||
      right.token.start - left.token.start);
  for (const target of targets) {
    const block = next.blocks[target.blockIndex]!;
    const edit = setImageSyntaxEdit(block.source, target.token, syntax);
    if (!edit) continue;
    if (edit.source === block.source) continue;
    block.source = edit.source;
    changed = true;
  }
  if (!changed) return null;
  return { doc: next, selection: clampSelection(next, selection) };
}

export function setImageZoomOutcome(
  doc: DocumentModel,
  selection: SourceSelection,
  payload: ImageCommandPayload,
): CommandOutcome | null {
  const oldSrc = typeof payload.oldSrc === "string" ? payload.oldSrc : "";
  const zoom = Number(payload.zoom);
  if (!oldSrc || !Number.isFinite(zoom) || zoom <= 0) return null;
  const next = cloneDocument(doc);
  let changed = false;
  const targets = matchingTargets(doc, selection, oldSrc)
    .sort((left, right) => right.blockIndex - left.blockIndex ||
      right.token.start - left.token.start);
  for (const target of targets) {
    const block = next.blocks[target.blockIndex]!;
    const edit = setImageZoomEdit(block.source, target.token, zoom);
    if (!edit || edit.source === block.source) continue;
    block.source = edit.source;
    changed = true;
  }
  if (!changed) return null;
  return { doc: next, selection: clampSelection(next, selection) };
}

export {
  htmlImageAttr, findReferenceDefinitionLocation,
};
