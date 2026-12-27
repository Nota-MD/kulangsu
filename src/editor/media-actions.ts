import { findBlock } from "../model/document.ts";
import type { DocumentModel } from "../model/types.ts";
import type { InlineToken } from "../parse/inline-lexer.ts";
import { blockTokens } from "../render/block-renderer.ts";
import { blockContentRange } from "../model/markers.ts";
import { findTokenByStart } from "../render/expand.ts";
import { collectLinkDefinitions } from "../parse/reference.ts";
import { updateImageSourcePlan } from "./image-source.ts";

export interface TokenTarget {
  blockId: string;
  blockSource: string;
  token: InlineToken;
}

export function tokenAtElement(
  element: Element,
  doc: DocumentModel,
): TokenTarget | null {
  const blockElement = element.closest<HTMLElement>(".ne-block");
  const blockId = blockElement?.getAttribute("data-block-id") ?? "";
  const block = findBlock(doc, blockId);
  if (!block) return null;
  const start = Number(element.getAttribute("data-token-start"));
  if (!Number.isFinite(start)) return null;
  const token = findTokenByStart(
    blockTokens(block, { definitions: collectLinkDefinitions(doc.blocks) }).tokens,
    start,
  );
  if (!token) return null;
  return { blockId, blockSource: block.source, token };
}

export function imageDestinationTarget(
  target: TokenTarget,
): { anchor: number; head: number; blockId: string } {
  const attrs = target.token.attrs;
  if (attrs.openParen !== undefined) {
    const offset = attrs.openParen + 1;
    return { blockId: target.blockId, anchor: offset, head: offset };
  }
  const raw = target.blockSource.slice(target.token.start, target.token.end);
  const open = raw.indexOf("](");
  const offset =
    target.token.start + (open >= 0 ? open + 2 : raw.length - 1);
  return { blockId: target.blockId, anchor: offset, head: offset };
}

export function imageSourceTarget(
  target: TokenTarget,
): { anchor: number; head: number; blockId: string } {
  const attrs = target.token.attrs;
  if (attrs.imageSyntax === "html") {
    return {
      blockId: target.blockId,
      anchor: target.token.start,
      head: target.token.end,
    };
  }
  if (attrs.labelStart !== undefined && attrs.labelEnd !== undefined) {
    return {
      blockId: target.blockId,
      anchor: attrs.labelStart,
      head: attrs.labelEnd,
    };
  }
  const raw = target.blockSource.slice(target.token.start, target.token.end);
  const altEnd = raw.indexOf("](");
  const altStart = target.token.start + 2;
  const end = altEnd >= 0 ? target.token.start + altEnd : altStart;
  return { blockId: target.blockId, anchor: altStart, head: end };
}

export function linkSourceTarget(
  target: TokenTarget,
): { anchor: number; head: number; blockId: string } {
  const offset = target.token.start + 1;
  return { blockId: target.blockId, anchor: offset, head: offset };
}

function imageAltFromSource(src: string): string {
  const clean = src.split(/[?#]/, 1)[0] ?? src;
  const base = clean.split(/[\\/]/).pop() ?? "";
  return base.replace(/\.[^.]+$/, "") || "image";
}

export interface PickedImagePlan {
  blockId: string;
  newSource: string;
  anchor: number;
  head: number;
}

export function planPickedImage(
  target: TokenTarget,
  picked: { src: string; alt?: string; title?: string },
): PickedImagePlan | null {
  const src = picked.src.trim();
  if (!src) return null;
  const attrs = target.token.attrs;
  if (attrs.imageSyntax === "html") {
    const doc = {
      blocks: [{
        id: target.blockId,
        type: "paragraph" as const,
        source: target.blockSource,
        attrs: {},
      }],
    };
    const plan = updateImageSourcePlan(
      doc, target.blockId, target.token, src,
      picked.alt?.trim() ? picked.alt.trim() : null,
    );
    const first = plan?.edits[0];
    if (first) {
      return {
        blockId: target.blockId,
        newSource: first.text,
        anchor: target.token.start,
        head: target.token.start,
      };
    }
  }
  const alt =
    picked.alt?.trim() || attrs.alt || imageAltFromSource(src);
  const title = picked.title?.trim() || attrs.title || "";
  const titlePart = title ? ` "${title.replace(/"/g, '\\"')}"` : "";
  const markdown = `![${alt}](${src}${titlePart})`;
  const newSource = `${target.blockSource.slice(0, target.token.start)}${markdown}${target.blockSource.slice(target.token.end)}`;
  return {
    blockId: target.blockId,
    newSource,
    anchor: target.token.start + 2,
    head: target.token.start + 2 + alt.length,
  };
}

export interface MediaClickDeps {
  doc: DocumentModel;
  select(selection: { blockId: string; anchor: number; head: number }): boolean;
  pick(target: TokenTarget): void;
  toggleTask(blockId: string): void;
  activateLink(href: string): boolean;
  tableAction(action: string): void;
  finishRawBlock(blockId: string): void;
}

export function handleMediaMouseDown(event: MouseEvent): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (
    target?.closest(
      ".ne-image-button, .md-image-btn, .ne-task-toggle, .ne-table-toolbar, .ne-table-button, .ne-math-host, .ne-diagram-host, .ne-mermaid-host, .ne-html-host, .ne-toc-host, .md-rawblock-tooltip, .ne-table-menu, .ne-table-resize-popover",
    )
  ) {
    event.preventDefault();
    return true;
  }
  return false;
}

export function handleMediaClick(
  event: MouseEvent,
  deps: MediaClickDeps,
): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return false;
  const rawOk = target.closest<HTMLElement>(".md-rawblock-tooltip-ok-btn");
  if (rawOk) {
    event.preventDefault();
    event.stopPropagation();
    const blockId = rawOk.closest(".ne-block")?.getAttribute("data-block-id") ?? "";
    if (blockId) deps.finishRawBlock(blockId);
    return true;
  }
  const rawEdit = target.closest<HTMLElement>(".md-rawblock-tooltip-edit-btn");
  if (rawEdit) {
    event.preventDefault();
    event.stopPropagation();
    const blockElement = rawEdit.closest(".ne-block");
    const blockId = blockElement?.getAttribute("data-block-id") ?? "";
    if (blockId) {
      const block = findBlock(deps.doc, blockId);
      const newline = block ? block.source.indexOf("\n") : -1;
      const anchor = newline >= 0 ? newline + 1 : 0;
      deps.select({ blockId, anchor, head: anchor });
      return true;
    }
  }
  const tableButton = target.closest<HTMLElement>(".ne-table-button, .ne-table-grid-cell");
  if (tableButton) {
    event.preventDefault();
    event.stopPropagation();
    const action = tableButton.getAttribute("data-table-action") ?? "";
    const toolbar = tableButton.closest<HTMLElement>(".ne-table-toolbar");
    if (action === "more") {
      toolbar?.classList.toggle("ne-table-menu-open");
      toolbar?.classList.remove("ne-table-resize-open");
      return true;
    }
    if (action === "resize") {
      toolbar?.classList.toggle("ne-table-resize-open");
      toolbar?.classList.remove("ne-table-menu-open");
      return true;
    }
    if (action === "resize-set") {
      const rows = tableButton.getAttribute("data-table-rows") ?? "1";
      const columns = tableButton.getAttribute("data-table-cols") ?? "1";
      deps.tableAction(`resize-set:${rows}:${columns}`);
      return true;
    }
    if (action === "resize-apply") {
      const popover = tableButton.closest<HTMLElement>(".ne-table-resize-popover");
      const rows = popover?.querySelector<HTMLInputElement>(".ne-table-grid-height")?.value.trim() || "1";
      const columns = popover?.querySelector<HTMLInputElement>(".ne-table-grid-width")?.value.trim() || "1";
      deps.tableAction(`resize-set:${rows}:${columns}`);
      return true;
    }
    toolbar?.classList.remove("ne-table-menu-open");
    if (action) deps.tableAction(action);
    return true;
  }
  const task = target.closest<HTMLElement>(".ne-task-toggle");
  if (task) {
    event.preventDefault();
    event.stopPropagation();
    const blockId = task.closest(".ne-block")?.getAttribute("data-block-id") ?? "";
    if (blockId) deps.toggleTask(blockId);
    return true;
  }
  const footnote = target.closest<HTMLElement>("sup.ne-footnote-ref");
  if (footnote) {
    event.preventDefault();
    const label = footnote.getAttribute("data-label") ?? "";
    const definition = deps.doc.blocks.find((block) => {
      if (block.type !== "footnoteDef") return false;
      if (String(block.attrs.label ?? "") === label) return true;
      const match = /^ {0,3}\[\^([^\]\s]+)\]/.exec(block.source);
      return Boolean(match && match[1] === label);
    });
    if (definition) {
      const start = blockContentRange(definition).contentStart;
      deps.select({ blockId: definition.id, anchor: start, head: start });
      const element = footnote.ownerDocument.querySelector(
        `.ne-block[data-block-id="${definition.id}"]`,
      );
      element?.scrollIntoView({ block: "center" });
    }
    return true;
  }
  const mathHost = target.closest<HTMLElement>(".ne-math-host");
  if (mathHost) {
    event.preventDefault();
    const tokenElement = mathHost.closest<HTMLElement>(".ne-token");
    if (tokenElement) {
      const found = tokenAtElement(tokenElement, deps.doc);
      if (found) {
        const start = found.token.attrs.contentStart ?? found.token.start;
        deps.select({ blockId: found.blockId, anchor: start, head: start });
        return true;
      }
    }
    const blockElement = mathHost.closest(".ne-block");
    const blockId = blockElement?.getAttribute("data-block-id") ?? "";
    if (blockId) {
      const block = findBlock(deps.doc, blockId);
      const newline = block ? block.source.indexOf("\n") : -1;
      const anchor = newline >= 0 ? newline + 1 : 0;
      deps.select({ blockId, anchor, head: anchor });
      return true;
    }
  }
  const htmlImage = target.closest<HTMLElement>(
    ".md-image[data-syntax='html'], .ne-image.md-no-ref",
  );
  if (htmlImage) {
    event.preventDefault();
    const found = tokenAtElement(htmlImage, deps.doc);
    if (found) {
      deps.select({
        blockId: found.blockId,
        anchor: found.token.start,
        head: found.token.end,
      });
      return true;
    }
  }
  const htmlHost = target.closest<HTMLElement>(
    ".ne-html-host, .ne-toc-host",
  );
  if (htmlHost?.classList.contains("ne-toc-host")) {
    const link = event
      .composedPath()
      .find(
        (node): node is HTMLAnchorElement =>
          node instanceof HTMLAnchorElement &&
          node.classList.contains("md-toc-inner"),
      );
    const href = link?.getAttribute("href") ?? "";
    if (href.startsWith("#")) {
      event.preventDefault();
      const slug = decodeURIComponent(href.slice(1));
      const heading = htmlHost.ownerDocument.getElementById(slug);
      const blockId = heading?.getAttribute("data-block-id") ?? "";
      if (blockId && deps.select({ blockId, anchor: 0, head: 0 })) {
        htmlHost.ownerDocument
          .getElementById(slug)
          ?.scrollIntoView({ block: "start" });
        return true;
      }
    }
  }
  if (htmlHost) {
    event.preventDefault();
    const tokenElement = htmlHost.closest<HTMLElement>(".ne-token");
    if (tokenElement) {
      const found = tokenAtElement(tokenElement, deps.doc);
      if (found) {
        const start = found.token.start + 1;
        deps.select({ blockId: found.blockId, anchor: start, head: start });
        return true;
      }
    }
    const blockElement = htmlHost.closest(".ne-block");
    const blockId = blockElement?.getAttribute("data-block-id") ?? "";
    if (blockId) {
      const block = findBlock(deps.doc, blockId);
      const newline = block ? block.source.indexOf("\n") : -1;
      const anchor = newline >= 0 ? newline + 1 : 0;
      deps.select({ blockId, anchor, head: anchor });
      return true;
    }
  }
  const diagramHost = target.closest<HTMLElement>(".ne-diagram-host, .ne-mermaid-host");
  if (diagramHost) {
    event.preventDefault();
    const blockElement = diagramHost.closest(".ne-block");
    const blockId = blockElement?.getAttribute("data-block-id") ?? "";
    if (blockId) {
      const block = findBlock(deps.doc, blockId);
      const newline = block ? block.source.indexOf("\n") : -1;
      const anchor = newline >= 0 ? newline + 1 : 0;
      deps.select({ blockId, anchor, head: anchor });
      return true;
    }
  }
  const pick = target.closest<HTMLElement>(".ne-image-pick");
  if (pick) {
    event.preventDefault();
    event.stopPropagation();
    const found = tokenAtElement(pick, deps.doc);
    if (found) deps.pick(found);
    return true;
  }
  const input = target.closest<HTMLElement>(".ne-image-input");
  if (input) {
    event.preventDefault();
    event.stopPropagation();
    const found = tokenAtElement(input, deps.doc);
    if (found) deps.select(imageDestinationTarget(found));
    return true;
  }
  const image = target.closest<HTMLElement>("img.ne-image-preview");
  if (image) {
    event.preventDefault();
    const found = tokenAtElement(image, deps.doc);
    if (found) deps.select(imageSourceTarget(found));
    return true;
  }
  const anchor = target.closest<HTMLElement>("a.ne-anchor");
  if (anchor) {
    const found = tokenAtElement(anchor, deps.doc);
    if (event.ctrlKey || event.metaKey) {
      const href = found?.token.attrs.href ?? anchor.getAttribute("href") ?? "";
      if (href && deps.activateLink(href)) {
        event.preventDefault();
        event.stopPropagation();
        return true;
      }
    }
    event.preventDefault();
    if (found) deps.select(linkSourceTarget(found));
    return true;
  }
  return false;
}
