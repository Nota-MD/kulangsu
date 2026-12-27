import { documentProfileFromBlocks } from "../model/document-profile.ts";
import type {
  DocumentModel, EditorHost, ImageRoot, PickedImage,
} from "../model/types.ts";
import {
  imageMarkdown, type ClipboardDeps,
} from "./clipboard-actions.ts";
import { insertImageMarkdowns } from "./image-clipboard.ts";
import type { CommandOutcome } from "./block-commands.ts";

export interface EditorClipboardArgs {
  doc: DocumentModel;
  root: HTMLElement;
  host: EditorHost;
  documentDir?: string;
  imageRootUrl?: string;
  imageRoots?: ImageRoot[];
  recordCommand(): void;
  applyOutcome(outcome: CommandOutcome): void;
  replaceSelection(text: string): void;
  emitChange(): void;
  insertImageText(text: string): void;
}

export function buildEditorClipboardDeps(
  args: EditorClipboardArgs,
): ClipboardDeps {
  const profile = documentProfileFromBlocks(args.doc.blocks);
  const documentDir = args.documentDir ?? args.host.documentDir;
  const rootUrl = args.imageRootUrl ?? args.host.rootUrl ?? profile.rootUrl;
  const imageRoots = args.imageRoots ?? args.host.imageRoots ?? profile.imageRoots;
  return {
    doc: args.doc,
    root: args.root,
    recordCommand: args.recordCommand,
    applyOutcome: args.applyOutcome,
    replaceSelection: args.replaceSelection,
    emitChange: args.emitChange,
    saveImageFile: args.host.saveImageFile,
    placeImage: args.host.placeImage,
    documentDir,
    rootUrl,
    copyTo: profile.assets.copyTo,
    imageRoots,
    insertImage: (picked: PickedImage) => {
      args.insertImageText(imageMarkdown(picked));
    },
    insertImages: (picked: PickedImage[]) => {
      const text = insertImageMarkdowns(picked, documentDir, rootUrl);
      if (text) args.insertImageText(text);
    },
  };
}
