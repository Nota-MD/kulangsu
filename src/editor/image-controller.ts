import { cloneDocument } from "../model/document.ts";
import type {
  DocumentModel, EditorHost, ImageActionContext, SourceSelection,
} from "../model/types.ts";
import type { CommandOutcome } from "./block-commands.ts";
import { imageActionContext, runImageHostAction } from "./image-actions.ts";
import {
  setImageSyntaxOutcome, setImageZoomOutcome,
} from "./image-commands.ts";
import type { ImageEdit } from "./image-source.ts";

export interface ImageControllerDeps {
  doc: DocumentModel;
  selection: SourceSelection;
  host: EditorHost;
}

export interface ImageActionResult {
  handled: boolean;
  outcome?: CommandOutcome;
  sourceChange?: {
    blockId: string;
    newSource: string;
    anchor: number;
    head: number;
  };
}

function applyEdits(
  doc: DocumentModel,
  edits: ImageEdit[],
  selection: SourceSelection,
): CommandOutcome {
  const next = cloneDocument(doc);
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
    for (const edit of list.slice().sort((left, right) => right.start - left.start)) {
      source = `${source.slice(0, edit.start)}${edit.text}${source.slice(edit.end)}`;
    }
    block.source = source;
  }
  return { doc: next, selection };
}

export async function executeImageAction(
  deps: ImageControllerDeps,
  action: string,
): Promise<ImageActionResult> {
  const { doc, selection, host } = deps;
  const context = imageActionContext(doc, selection, host);
  if (!context) return { handled: false };
  if (action.startsWith("zoom:")) {
    const zoom = Number(action.slice(5));
    if (!Number.isFinite(zoom) || zoom <= 0) return { handled: false };
    const outcome = setImageZoomOutcome(doc, selection, {
      oldSrc: context.src,
      zoom,
    });
    return outcome ? { handled: true, outcome } : { handled: false };
  }
  if (action.startsWith("syntax:")) {
    const syntax = action.slice("syntax:".length) === "html" ? "html" : "markdown";
    const outcome = setImageSyntaxOutcome(doc, selection, {
      oldSrc: context.src,
      syntax,
    });
    return outcome ? { handled: true, outcome } : { handled: false };
  }
  if (action === "copy-content" || action === "reveal" || action === "open") {
    let hook = action === "copy-content"
      ? host.copyImageContent
      : action === "reveal" ? host.revealImage : host.openImage;
    if (!hook && action === "open" && host.openLink) {
      const openLink = host.openLink;
      hook = async (image) => {
        await openLink(image.src);
        return true;
      };
    }
    if (!hook) return { handled: false };
    const ok = await hook(context);
    return { handled: Boolean(ok) };
  }
  const plan = await runImageHostAction(action, doc, selection, host);
  if (!plan) return { handled: false };
  if (plan.edits && plan.edits.length > 0) {
    return {
      handled: true,
      outcome: applyEdits(doc, plan.edits, {
        blockId: plan.blockId,
        anchor: plan.anchor,
        head: plan.head,
      }),
    };
  }
  return {
    handled: true,
    sourceChange: {
      blockId: plan.blockId,
      newSource: plan.newSource,
      anchor: plan.anchor,
      head: plan.head,
    },
  };
}

export function effectiveImageHost(
  host: EditorHost,
  options: {
    documentDir?: string;
    imageRootUrl?: string;
    imageRoots?: EditorHost["imageRoots"];
  },
): EditorHost {
  return {
    ...host,
    ...(options.documentDir ? { documentDir: options.documentDir } : {}),
    ...(options.imageRootUrl ? { rootUrl: options.imageRootUrl } : {}),
    ...(options.imageRoots ? { imageRoots: options.imageRoots } : {}),
  };
}

export type { ImageActionContext };
