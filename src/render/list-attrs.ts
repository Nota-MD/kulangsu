import type { BlockListInfo } from "../model/markers.ts";
import { listFirstLineContent } from "../model/markers.ts";
import type { BlockNode } from "../model/types.ts";

export function applyListItemRenderAttrs(
  element: HTMLElement,
  block: BlockNode,
  info: BlockListInfo | null,
): void {
  const indent = block.attrs.indent ?? info?.indent ?? 0;
  element.style.paddingLeft = `${1.5 + indent * 0.5}em`;
  element.setAttribute("data-ne-list-source", block.source);
  if (info) {
    element.setAttribute("data-ne-list-content-start", String(info.contentStart));
    if (info.quoteDepth > 0) {
      element.setAttribute("data-ne-list-quote", String(info.quoteDepth));
    }
  }
  const firstLine = listFirstLineContent(block.source);
  if (firstLine && /^ {4}/.test(firstLine)) {
    element.setAttribute("data-ne-first-code", firstLine);
  }
  if (typeof block.attrs.setextLevel === "number") {
    element.setAttribute("data-ne-setext", String(block.attrs.setextLevel));
  }
}
