import type { SourceSelection } from "../model/types.ts";

export function nearestBlock(node: Node | null): HTMLElement | null {
  if (!node) return null;
  const element =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;
  const block = element?.closest<HTMLElement>(".ne-block");
  return block ?? null;
}

function textNodes(root: Node): Text[] {
  const nodes: Text[] = [];
  const walker = root.ownerDocument!.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  return nodes;
}

function isHiddenMeta(node: Text): boolean {
  const parent = node.parentElement;
  if (!parent) return false;
  const meta = parent.closest<HTMLElement>(".ne-meta");
  if (!meta) return false;
  return getComputedStyle(meta).display === "none";
}

export function sourceOffsetAtPoint(
  block: HTMLElement,
  node: Node,
  offset: number,
): number | null {
  if (!block.contains(node) && node !== block) return null;
  const doc = block.ownerDocument;
  const range = doc.createRange();
  range.selectNodeContents(block);
  try {
    if (node === block && offset > block.childNodes.length) return null;
    range.setEnd(node, offset);
  } catch {
    return null;
  }
  return range.toString().length;
}

interface VisibleText {
  node: Text;
  start: number;
  end: number;
}

function visibleTexts(block: HTMLElement): VisibleText[] {
  const result: VisibleText[] = [];
  let offset = 0;
  for (const node of textNodes(block)) {
    const length = node.data.length;
    if (!isHiddenMeta(node)) {
      result.push({ node, start: offset, end: offset + length });
    }
    offset += length;
  }
  return result;
}

function boundaryPointAtSource(
  block: HTMLElement,
  target: number,
): { node: Node; offset: number } {
  let cursor = 0;
  const walk = (element: Node): { node: Node; offset: number } | null => {
    for (let index = 0; index < element.childNodes.length; index += 1) {
      if (cursor === target) return { node: element, offset: index };
      const child = element.childNodes[index]!;
      if (child.nodeType === Node.TEXT_NODE) {
        const length = (child as Text).data.length;
        if (target <= cursor + length) {
          return { node: child, offset: target - cursor };
        }
        cursor += length;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const inner = walk(child);
        if (inner) return inner;
      }
    }
    if (cursor === target) {
      return { node: element, offset: element.childNodes.length };
    }
    return null;
  };
  return walk(block) ?? { node: block, offset: block.childNodes.length };
}

function codeLineCaretAt(
  block: HTMLElement,
  target: number,
): { node: Node; offset: number } | null {
  const lines = Array.from(
    block.querySelectorAll<HTMLElement>(".CodeMirror-line > span"),
  );
  for (const line of lines) {
    const hasVisibleText = textNodes(line).some(
      (node) => node.data.length > 0 && !isHiddenMeta(node),
    );
    if (hasVisibleText) continue;
    let offset = line.childNodes.length;
    if (line.lastChild?.nodeName === "BR") offset -= 1;
    const source = sourceOffsetAtPoint(block, line, offset);
    if (source === target) return { node: line, offset };
  }
  return null;
}

export function pointAtSourceOffset(
  block: HTMLElement,
  offset: number,
): { node: Node; offset: number } {
  const total = block.textContent?.length ?? 0;
  const clamped = Math.max(0, Math.min(total, offset));
  const visible = visibleTexts(block);
  if (clamped === 0) {
    const first = visible[0];
    if (first && first.start === 0) return { node: first.node, offset: 0 };
    return { node: block, offset: 0 };
  }
  if (clamped === total) {
    const last = visible[visible.length - 1];
    if (last && last.end === total) {
      return { node: last.node, offset: last.node.data.length };
    }
    return { node: block, offset: block.childNodes.length };
  }
  for (const item of visible) {
    if (clamped >= item.start && clamped <= item.end) {
      return {
        node: item.node,
        offset: Math.min(item.node.data.length, clamped - item.start),
      };
    }
  }
  const codeLine = codeLineCaretAt(block, clamped);
  if (codeLine) return codeLine;
  return boundaryPointAtSource(block, clamped);
}

export function setDomSelection(
  block: HTMLElement,
  anchor: number,
  head = anchor,
): boolean {
  const doc = block.ownerDocument;
  const selection = doc.getSelection();
  if (!selection) return false;
  const anchorPoint = pointAtSourceOffset(block, anchor);
  const headPoint = pointAtSourceOffset(block, head);
  try {
    const range = doc.createRange();
    range.setStart(anchorPoint.node, anchorPoint.offset);
    range.setEnd(headPoint.node, headPoint.offset);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  } catch {
    return false;
  }
}

export interface DocumentPoint {
  blockId: string;
  offset: number;
}

export interface DocumentSelectionRange {
  anchor: DocumentPoint;
  head: DocumentPoint;
}

export function currentDocumentSelection(
  root: HTMLElement,
): DocumentSelectionRange | null {
  const selection = root.ownerDocument.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const anchorBlock = nearestBlock(selection.anchorNode);
  const focusBlock = nearestBlock(selection.focusNode);
  if (!anchorBlock || !focusBlock) return null;
  if (!root.contains(anchorBlock) || !root.contains(focusBlock)) return null;
  const anchor = sourceOffsetAtPoint(
    anchorBlock,
    selection.anchorNode!,
    selection.anchorOffset,
  );
  const head = sourceOffsetAtPoint(
    focusBlock,
    selection.focusNode!,
    selection.focusOffset,
  );
  if (anchor === null || head === null) return null;
  return {
    anchor: {
      blockId: anchorBlock.getAttribute("data-block-id") ?? "",
      offset: anchor,
    },
    head: {
      blockId: focusBlock.getAttribute("data-block-id") ?? "",
      offset: head,
    },
  };
}

export function currentBlockSelection(
  root: HTMLElement,
): SourceSelection | null {
  const range = currentDocumentSelection(root);
  if (!range || range.anchor.blockId !== range.head.blockId) return null;
  return {
    blockId: range.anchor.blockId,
    anchor: range.anchor.offset,
    head: range.head.offset,
  };
}

export function focusBlock(block: HTMLElement): void {
  const host = block.closest<HTMLElement>(".ne-editor") ?? block;
  host.focus({ preventScroll: true });
}

export function sourceSelectionAtPoint(
  root: HTMLElement,
  x: number,
  y: number,
): SourceSelection | null {
  const doc = root.ownerDocument;
  let node: Node | null = null;
  let offset = 0;
  const rangeFn = (doc as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  }).caretRangeFromPoint;
  if (typeof rangeFn === "function") {
    const range = rangeFn.call(doc, x, y);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  }
  if (!node) {
    const posFn = (doc as Document & {
      caretPositionFromPoint?: (
        x: number, y: number,
      ) => { offsetNode: Node; offset: number } | null;
    }).caretPositionFromPoint;
    if (typeof posFn === "function") {
      const position = posFn.call(doc, x, y);
      if (position) {
        node = position.offsetNode;
        offset = position.offset;
      }
    }
  }
  if (!node) return null;
  const block = nearestBlock(node);
  if (!block || !root.contains(block)) return null;
  const blockId = block.getAttribute("data-block-id");
  if (!blockId) return null;
  const sourceOffset = sourceOffsetAtPoint(block, node, offset);
  if (sourceOffset === null) return null;
  return { blockId, anchor: sourceOffset, head: sourceOffset };
}
