import type { ImageActionContext } from "../model/types.ts";

export interface ImageMenuItem {
  id: string;
  label: string;
  action?: string;
  children?: ImageMenuItem[];
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
}

export interface ImageMenuCapabilities {
  canUpload?: boolean;
  canMove?: boolean;
  canCopy?: boolean;
  canDeleteFile?: boolean;
  canCopyContent?: boolean;
  canReveal?: boolean;
  canOpen?: boolean;
  error?: boolean;
  pixelRatio?: number | null;
}

export interface ImageMenuRequest {
  context: ImageActionContext;
  items: ImageMenuItem[];
  x: number;
  y: number;
}

const ZOOM_LEVELS = [25, 33, 50, 67, 80, 100, 150, 200];

function syntaxItems(context: ImageActionContext): ImageMenuItem[] {
  if (context.syntax === "reference" || !context.syntax) return [];
  return [
    {
      id: "syntax-markdown",
      label: "Markdown Style",
      action: "syntax:markdown",
      checked: context.syntax === "markdown",
    },
    {
      id: "syntax-html",
      label: "HTML Style",
      action: "syntax:html",
      checked: context.syntax === "html",
    },
  ];
}

export function buildImageMenu(
  context: ImageActionContext,
  capabilities: ImageMenuCapabilities = {},
): ImageMenuItem[] {
  const items: ImageMenuItem[] = [];
  if (!capabilities.error) {
    if (capabilities.canOpen || capabilities.canReveal) {
      const remote = /^(?:https?|ftp):|^\/\//i.test(context.src);
      if (remote && capabilities.canOpen) {
        items.push({
          id: "open-browser",
          label: "Open in Browser",
          action: "open",
        });
      } else if (!remote && capabilities.canReveal) {
        items.push({
          id: "open-location",
          label: "Open Image Location",
          action: "reveal",
        });
      }
    }
    if (capabilities.canUpload) {
      items.push({ id: "upload", label: "Upload Image", action: "upload" });
    }
    if (capabilities.canCopy) {
      const target = context.copyTo?.trim();
      items.push({
        id: "copy",
        label: target ? `Copy to ${target}` : "Copy Image to...",
        action: "copy",
      });
    }
    if (capabilities.canMove) {
      const target = context.copyTo?.trim();
      items.push({
        id: "move",
        label: target ? `Move to ${target}` : "Rename or Move Image to...",
        action: "move",
      });
    }
    if (capabilities.canCopyContent) {
      items.push({
        id: "copy-content",
        label: "Copy Image Content",
        action: "copy-content",
      });
    }
    const zoomChildren: ImageMenuItem[] = ZOOM_LEVELS.map((level) => ({
      id: `zoom-${level}`,
      label: `${level}%`,
      action: `zoom:${level}`,
      checked: Math.round(context.zoom ?? 100) === level,
    }));
    const ratio = capabilities.pixelRatio;
    if (typeof ratio === "number" && Number.isFinite(ratio) && ratio > 0) {
      const smart = Math.round(ratio * 100);
      zoomChildren.push({
        id: "zoom-smart",
        label: `Zoom Image to ${smart}%`,
        action: `zoom:${smart}`,
      });
    }
    items.push({
      id: "zoom",
      label: "Zoom Image",
      children: zoomChildren,
    });
    const syntax = syntaxItems(context);
    if (syntax.length > 0) {
      items.push({
        id: "syntax",
        label: "Switch Image Syntax",
        children: syntax,
      });
    }
    items.push({ id: "separator-a", label: "", separator: true });
  }
  items.push({ id: "delete", label: "Delete Image", action: "delete" });
  if (!capabilities.error && capabilities.canDeleteFile) {
    items.push({
      id: "delete-file",
      label: "Delete Image File",
      action: "delete-file",
    });
  }
  return items;
}
