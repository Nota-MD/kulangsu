import { codeBlockSelection } from "./code-commands.ts";
import {
  currentDocumentSelection, pointAtSourceOffset,
} from "./dom-selection.ts";
import type { KeyboardHost } from "./keyboard.ts";
import { parseTableBlockForAttrs } from "../parse/table.ts";
import type { BlockNode, DocumentModel, SourceSelection } from "../model/types.ts";

const HOST_SELECTOR = [
  ".ne-math-host", ".ne-html-host", ".ne-mermaid-host",
  ".ne-sequence-host", ".ne-flow-host", ".ne-diagram-host",
].join(", ");

interface SelectionMarker {
  fromBlockId: string;
  fromOffset: number;
  toBlockId: string;
  toOffset: number;
}

const markers = new WeakMap<HTMLElement, SelectionMarker>();
const layers = new WeakMap<HTMLElement, HTMLElement>();
const LAYERED_TYPES = new Set([
  "paragraph", "heading", "quote", "listItem", "footnoteDef", "linkDef",
]);

function toggleHosts(root: HTMLElement, active: boolean): void {
  for (const host of Array.from(root.querySelectorAll<HTMLElement>(HOST_SELECTOR))) {
    host.classList.toggle("ne-in-text-selection", active);
  }
}

function clearSelectionLayer(root: HTMLElement): void {
  const layer = layers.get(root);
  if (layer) layer.remove();
  layers.delete(root);
  for (const element of Array.from(root.querySelectorAll(".ne-selection-layered"))) {
    element.classList.remove("ne-selection-layered");
  }
}

interface Fragment {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function isRendered(element: Element): boolean {
  const style = getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden";
}

function collectFragments(block: HTMLElement): Fragment[] {
  const doc = block.ownerDocument;
  const fragments: Fragment[] = [];
  const push = (rect: DOMRect): void => {
    if (rect.width > 0.5 && rect.height > 0.5) {
      fragments.push({
        left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom,
      });
    }
  };
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const text = node as Text;
    const parent = text.parentElement;
    if (
      text.data.length > 0 && parent && !parent.closest(".ne-meta") &&
      parent.closest(".ne-block") === block && isRendered(parent)
    ) {
      const range = doc.createRange();
      range.selectNodeContents(text);
      for (const rect of Array.from(range.getClientRects())) push(rect);
    }
    node = walker.nextNode();
  }
  for (const token of Array.from(block.querySelectorAll<HTMLElement>(".ne-token"))) {
    if (token.closest(".ne-meta") || !isRendered(token)) continue;
    for (const rect of Array.from(token.getClientRects())) push(rect);
  }
  return fragments;
}

function paintSelectionLayer(root: HTMLElement): void {
  clearSelectionLayer(root);
  const doc = root.ownerDocument;
  const rootRect = root.getBoundingClientRect();
  const layer = doc.createElement("div");
  layer.className = "ne-selection-layer";
  layer.setAttribute("contenteditable", "false");
  layer.setAttribute("aria-hidden", "true");
  let bands = 0;
  for (const block of Array.from(root.querySelectorAll<HTMLElement>(".ne-block"))) {
    const type = block.getAttribute("data-block-type") ?? "";
    if (!LAYERED_TYPES.has(type)) continue;
    const blockRect = block.getBoundingClientRect();
    if (blockRect.width < 1 || blockRect.height < 1) continue;
    const style = getComputedStyle(block);
    const fontSize = parseFloat(style.fontSize) || 16;
    const parsedLineHeight = parseFloat(style.lineHeight);
    const lineHeight = Number.isFinite(parsedLineHeight) && parsedLineHeight > 0
      ? parsedLineHeight : fontSize * 1.65;
    const paddingTop = parseFloat(style.paddingTop) || 0;
    const borderTop = parseFloat(style.borderTopWidth) || 0;
    const contentTop = blockRect.top + paddingTop + borderTop;
    const lines = new Map<number, { left: number; right: number }>();
    for (const fragment of collectFragments(block)) {
      const center = (fragment.top + fragment.bottom) / 2;
      const index = Math.max(
        0, Math.round((center - contentTop - lineHeight / 2) / lineHeight),
      );
      const current = lines.get(index);
      if (current) {
        current.left = Math.min(current.left, fragment.left);
        current.right = Math.max(current.right, fragment.right);
      } else {
        lines.set(index, { left: fragment.left, right: fragment.right });
      }
    }
    if (lines.size === 0) continue;
    block.classList.add("ne-selection-layered");
    for (const [index, line] of Array.from(lines.entries())) {
      const band = doc.createElement("div");
      band.className = "ne-selection-band";
      band.style.left = `${line.left - rootRect.left}px`;
      band.style.top = `${contentTop + index * lineHeight - rootRect.top}px`;
      band.style.width = `${line.right - line.left}px`;
      band.style.height = `${lineHeight}px`;
      layer.append(band);
      bands += 1;
    }
  }
  if (bands === 0) return;
  root.prepend(layer);
  layers.set(root, layer);
}

function blockElement(root: HTMLElement, blockId: string): HTMLElement | null {
  return root.querySelector<HTMLElement>(
    `.ne-block[data-block-id="${blockId}"]`,
  );
}

function tableCellSelection(
  block: BlockNode,
  offset: number,
): SourceSelection | null {
  const model = parseTableBlockForAttrs(block.source, block.attrs);
  if (!model) return null;
  const rows = [model.header, ...model.body];
  const row = rows.find(
    (item) => offset >= item.lineStart && offset <= item.lineEnd + 1,
  ) ?? model.header;
  const cells = row.cells;
  if (cells.length === 0) return null;
  const cell = cells.find(
    (item) => offset >= item.start && offset <= item.end,
  ) ?? cells.find((item) => offset < item.start) ?? cells[cells.length - 1]!;
  return { blockId: block.id, anchor: cell.start, head: cell.end };
}

export function selectDocumentSelection(
  root: HTMLElement,
  doc: DocumentModel,
): boolean {
  const blocks = doc.blocks;
  if (blocks.length === 0) return false;
  const first = blocks[0]!;
  const last = blocks[blocks.length - 1]!;
  const firstElement = blockElement(root, first.id);
  const lastElement = blockElement(root, last.id);
  if (!firstElement || !lastElement) return false;
  root.focus({ preventScroll: true });
  const start = pointAtSourceOffset(firstElement, 0);
  const end = pointAtSourceOffset(lastElement, last.source.length);
  const range = root.ownerDocument.createRange();
  try {
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
  } catch {
    return false;
  }
  const selection = root.ownerDocument.getSelection();
  if (!selection) return false;
  selection.removeAllRanges();
  selection.addRange(range);
  markers.set(root, {
    fromBlockId: first.id,
    fromOffset: 0,
    toBlockId: last.id,
    toOffset: last.source.length,
  });
  toggleHosts(root, true);
  paintSelectionLayer(root);
  return true;
}

export function syncSelectionHighlight(root: HTMLElement): boolean {
  const marker = markers.get(root);
  if (!marker) return false;
  const range = currentDocumentSelection(root);
  if (!range) {
    markers.delete(root);
    toggleHosts(root, false);
    clearSelectionLayer(root);
    return false;
  }
  const forward =
    range.anchor.blockId === marker.fromBlockId &&
    range.anchor.offset === marker.fromOffset &&
    range.head.blockId === marker.toBlockId &&
    range.head.offset === marker.toOffset;
  const backward =
    range.head.blockId === marker.fromBlockId &&
    range.head.offset === marker.fromOffset &&
    range.anchor.blockId === marker.toBlockId &&
    range.anchor.offset === marker.toOffset;
  if (forward || backward) return true;
  markers.delete(root);
  toggleHosts(root, false);
  clearSelectionLayer(root);
  return false;
}

export function clearSelectionHighlight(root: HTMLElement): void {
  markers.delete(root);
  toggleHosts(root, false);
  clearSelectionLayer(root);
}

export function applySelectAll(host: KeyboardHost, event: KeyboardEvent): boolean {
  if (event.shiftKey || event.altKey) return false;
  const target = event.target;
  if (
    target instanceof HTMLElement &&
    (target.tagName === "INPUT" || target.tagName === "TEXTAREA" ||
      target.closest(".ty-input"))
  ) {
    return false;
  }
  const selection = host.currentSelection() ?? host.lastSelection();
  if (!selection) return false;
  const doc = host.doc();
  const block = doc.blocks.find((item) => item.id === selection.blockId);
  if (!block) return false;
  if (block.type === "code") {
    const next = codeBlockSelection(block.id, block.source, block.attrs);
    if (!next) return false;
    event.preventDefault();
    host.setLastSelection(next);
    host.renderSelection(next);
    host.applySelection(next);
    return true;
  }
  let local: SourceSelection | null = null;
  if (block.type === "table") {
    local = tableCellSelection(block, selection.anchor);
  } else if (
    block.type === "math" || block.type === "html" ||
    block.type === "frontMatter"
  ) {
    local = { blockId: block.id, anchor: 0, head: block.source.length };
  }
  if (local) {
    event.preventDefault();
    host.setLastSelection(local);
    host.renderSelection(local);
    host.applySelection(local);
    return true;
  }
  host.renderSelection(selection, true);
  const applied = selectDocumentSelection(host.root, doc);
  if (applied) event.preventDefault();
  return applied;
}
