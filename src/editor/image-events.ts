import type {
  DocumentModel, EditorHost, SourceSelection,
} from "../model/types.ts";
import { imageActionContext } from "./image-actions.ts";
import { buildImageMenu, type ImageMenuRequest } from "./image-menu.ts";
import { openImageContextMenu } from "./image-menu-dom.ts";
import { imageSourceTarget, tokenAtElement } from "./media-actions.ts";

export interface ImageEventDeps {
  root: HTMLElement;
  doc: DocumentModel;
  host: EditorHost;
  select(selection: SourceSelection): boolean;
  onImageContextMenu?: (request: ImageMenuRequest) => void;
  runAction(action: string): Promise<boolean>;
}

export function handleEditorImageContextMenu(
  event: MouseEvent,
  deps: ImageEventDeps,
): void {
  const target = event.target instanceof Element ? event.target : null;
  const image = target?.closest<HTMLElement>(
    ".md-image, .ne-html-image, .ne-image-preview",
  );
  if (!image) return;
  const found = tokenAtElement(image, deps.doc);
  if (!found) return;
  event.preventDefault();
  const selection = imageSourceTarget(found);
  deps.select(selection);
  const context = imageActionContext(deps.doc, selection, deps.host);
  if (!context) return;
  const remote = /^(?:https?|ftp):|^\/\//i.test(context.src);
  const items = buildImageMenu(context, {
    canUpload: Boolean(deps.host.uploadImage),
    canMove: Boolean(deps.host.moveImage),
    canCopy: Boolean(deps.host.copyImage),
    canDeleteFile: Boolean(deps.host.deleteImageFile || deps.host.deleteImage),
    canCopyContent: Boolean(deps.host.copyImageContent),
    canReveal: Boolean(deps.host.revealImage),
    canOpen: Boolean(deps.host.openImage || deps.host.openLink) && remote,
    error: image.classList.contains("md-img-error"),
  });
  if (deps.onImageContextMenu) {
    deps.onImageContextMenu({
      context,
      items,
      x: event.clientX,
      y: event.clientY,
    });
    return;
  }
  openImageContextMenu(
    deps.root.ownerDocument,
    items,
    event.clientX,
    event.clientY,
    (action) => { void deps.runAction(action); },
  );
}

export function handleEditorImageDoubleClick(
  event: MouseEvent,
  deps: Pick<ImageEventDeps, "doc" | "select">,
): void {
  const target = event.target instanceof Element ? event.target : null;
  const image = target?.closest<HTMLElement>(
    ".md-image, .ne-html-image, .ne-image-preview",
  );
  if (!image) return;
  const found = tokenAtElement(image, deps.doc);
  if (!found) return;
  deps.select(imageSourceTarget(found));
}
