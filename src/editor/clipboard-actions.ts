import type {
  DocumentModel, EditorHost, ImageRoot, ImageSaveContext, PickedImage,
} from "../model/types.ts";
import { convertPaste } from "../parse/html-paste.ts";
import type { CommandOutcome } from "./block-commands.ts";
import { currentDocumentSelection } from "./dom-selection.ts";
import { replaceDocumentRange, selectedSourceText } from "./range-commands.ts";
import { lexInline } from "../parse/inline-lexer.ts";
import { renderInline } from "../render/inline-render.ts";
import { clipboardHtmlFromElement } from "../render/semantic-html.ts";
import { prepareClipboardBlocks } from "../render/clipboard-blocks.ts";
import { fenceContentRange } from "./code-commands.ts";
import {
  htmlOnlyImages, imageFilesFromTransfer, insertHtmlOnlyImages,
  insertImageFiles, insertUriImages,
} from "./image-clipboard.ts";
import { markdownImageMarkup } from "./image-source.ts";

export interface ClipboardDeps {
  doc: DocumentModel;
  root: HTMLElement;
  recordCommand(): void;
  applyOutcome(outcome: CommandOutcome): void;
  replaceSelection(text: string): void;
  emitChange(): void;
  saveImageFile?: (
    file: File,
    origin: "paste" | "drop",
    context?: ImageSaveContext,
  ) => Promise<PickedImage | null>;
  placeImage?: EditorHost["placeImage"];
  documentDir?: string;
  rootUrl?: string;
  copyTo?: string;
  imageRoots?: ImageRoot[];
  insertImage?: (picked: PickedImage) => void;
  insertImages?: (picked: PickedImage[]) => void;
}

export function imageMarkdown(picked: PickedImage): string {
  const clean = picked.src.split(/[?#]/, 1)[0] ?? picked.src;
  const base = (clean.split(/[\\/]/).pop() ?? "").replace(/^[.]+/, "").replace(/\.[^.]+$/, "");
  const alt = (picked.alt ?? (base || "image")).replace(/[\[\]]/g, "");
  return markdownImageMarkup(picked.src, alt, picked.title ?? "");
}

function clipboardImageDeps(deps: ClipboardDeps) {
  return {
    documentDir: deps.documentDir,
    rootUrl: deps.rootUrl,
    copyTo: deps.copyTo,
    imageRoots: deps.imageRoots,
    saveImageFile: deps.saveImageFile,
    placeImage: deps.placeImage,
    insertImages: (images: PickedImage[]) => {
      if (images.length === 0) return;
      if (deps.insertImages) {
        deps.insertImages(images);
        return;
      }
      for (const image of images) deps.insertImage?.(image);
    },
  };
}

export function handleEditorDrop(
  event: DragEvent,
  deps: ClipboardDeps,
): boolean {
  const transfer = event.dataTransfer;
  const files = imageFilesFromTransfer(transfer);
  const imageDeps = clipboardImageDeps(deps);
  if (files.length > 0) {
    if (!deps.saveImageFile && !deps.placeImage) return false;
    if (!deps.insertImages && !deps.insertImage) return false;
    event.preventDefault();
    void insertImageFiles(files, "drop", imageDeps);
    return true;
  }
  const uri = transfer?.getData("text/uri-list") ?? "";
  if (uri && insertUriImages(uri, imageDeps)) {
    if (!deps.insertImages && !deps.insertImage) return false;
    event.preventDefault();
    insertUriImages(uri, imageDeps);
    return true;
  }
  const html = transfer?.getData("text/html") ?? "";
  if (html && htmlOnlyImages(html)) {
    if (!deps.insertImages && !deps.insertImage) return false;
    event.preventDefault();
    void insertHtmlOnlyImages(html, "drop", imageDeps);
    return true;
  }
  return false;
}

export function insertPastedText(text: string, deps: ClipboardDeps): void {
  if (!text) return;
  const docRange = currentDocumentSelection(deps.root);
  if (docRange && docRange.anchor.blockId !== docRange.head.blockId) {
    const outcome = replaceDocumentRange(deps.doc, docRange, text, text.length);
    if (outcome) deps.applyOutcome(outcome);
    return;
  }
  deps.recordCommand();
  deps.replaceSelection(text);
  deps.emitChange();
}

export function handleEditorPaste(
  event: ClipboardEvent,
  deps: ClipboardDeps,
): void {
  const data = event.clipboardData;
  const files = imageFilesFromTransfer(data);
  const imageDeps = clipboardImageDeps(deps);
  if (files.length > 0 && (deps.saveImageFile || deps.placeImage) &&
    (deps.insertImages || deps.insertImage)) {
    event.preventDefault();
    void insertImageFiles(files, "paste", imageDeps);
    return;
  }
  const html = data?.getData("text/html") ?? "";
  if (html && htmlOnlyImages(html) && (deps.insertImages || deps.insertImage)) {
    event.preventDefault();
    void insertHtmlOnlyImages(html, "paste", imageDeps);
    return;
  }
  const uri = data?.getData("text/uri-list") ?? "";
  if (uri && (deps.insertImages || deps.insertImage)) {
    const plain = data?.getData("text/plain") ?? "";
    if (insertUriImages(uri, imageDeps)) {
      event.preventDefault();
      return;
    }
    void plain;
  }
  event.preventDefault();
  const plain = data?.getData("text/plain") ?? "";
  insertPastedText(convertPaste(html, plain), deps);
}

function selectedHtml(root: HTMLElement, doc: DocumentModel): string {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return "";
  const range = selection.getRangeAt(0);
  if (range.collapsed || !root.contains(range.commonAncestorContainer)) return "";
  const container = document.createElement("div");
  const sourceRange = currentDocumentSelection(root);
  if (sourceRange && sourceRange.anchor.blockId === sourceRange.head.blockId) {
    const block = doc.blocks.find((item) => item.id === sourceRange.anchor.blockId);
    const from = Math.min(sourceRange.anchor.offset, sourceRange.head.offset);
    const to = Math.max(sourceRange.anchor.offset, sourceRange.head.offset);
    const element = root.querySelector<HTMLElement>(
      `.ne-block[data-block-id="${sourceRange.anchor.blockId}"]`,
    );
    const codeRange = block?.type === "code"
      ? fenceContentRange(block.source, block.attrs) : null;
    const fullBlock = block && element && from === 0 && to === block.source.length;
    const fullCode = block && element && codeRange &&
      from <= codeRange.start && to >= codeRange.end;
    if (block && element && (fullBlock || fullCode)) {
      container.append(element.cloneNode(true));
      prepareClipboardBlocks(container, doc);
      return clipboardHtmlFromElement(container, doc);
    }
  }
  container.append(range.cloneContents());
  for (const expanded of Array.from(container.querySelectorAll(".ne-expanded"))) {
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
  prepareClipboardBlocks(container, doc);
  return clipboardHtmlFromElement(container, doc);
}

export async function copySourceSelection(
  root: HTMLElement,
  doc: DocumentModel,
): Promise<boolean> {
  const range = currentDocumentSelection(root);
  if (!range) return false;
  const text = selectedSourceText(doc, range);
  if (text === null) return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function handleEditorClipboard(
  event: ClipboardEvent,
  cut: boolean,
  deps: ClipboardDeps,
): void {
  const range = currentDocumentSelection(deps.root);
  if (!range) return;
  const text = selectedSourceText(deps.doc, range);
  if (text === null) return;
  event.preventDefault();
  event.clipboardData?.setData("text/plain", text);
  const html = selectedHtml(deps.root, deps.doc);
  if (html) event.clipboardData?.setData("text/html", html);
  if (!cut) return;
  const outcome = replaceDocumentRange(deps.doc, range, "", 0);
  if (outcome) deps.applyOutcome(outcome);
}
