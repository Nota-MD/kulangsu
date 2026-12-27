import { lexInline } from "../parse/inline-lexer.ts";
import { listInfoForBlock } from "../model/markers.ts";
import type { BlockNode } from "../model/types.ts";
import { renderInline } from "./inline-render.ts";
import { inlineOptionsFor } from "./render-options.ts";
import type { RenderContext } from "./block-renderer.ts";

export function renderSetextListItem(
  doc: Document,
  element: HTMLElement,
  block: BlockNode,
  expanded: Set<number>,
  context?: RenderContext,
): boolean {
  const level = Number(block.attrs.setextLevel ?? 0);
  if (!level || !block.source.includes("\n")) return false;
  const source = block.source;
  const info = listInfoForBlock(source);
  const prefixLength = info?.prefixLength ?? 0;
  const firstNewline = source.indexOf("\n");
  if (firstNewline < prefixLength) return false;
  const secondNewline = source.indexOf("\n", firstNewline + 1);
  const restLineStart = secondNewline < 0
    ? source.length : secondNewline + 1;
  let restStart = restLineStart;
  const indent = info?.contentStart ?? 0;
  while (
    restStart < source.length &&
    restStart - restLineStart < indent &&
    (source[restStart] === " " || source[restStart] === "\t")
  ) restStart += 1;
  const marker = doc.createElement("span");
  marker.className = "ne-meta ne-block-marker";
  marker.textContent = source.slice(0, prefixLength);
  const heading = doc.createElement(
    `h${Math.max(1, Math.min(6, level))}`,
  );
  const headingTokens = lexInline(
    source, prefixLength, firstNewline, context?.definitions,
  );
  heading.append(renderInline(
    doc, source, headingTokens, inlineOptionsFor(expanded, context),
  ));
  const hidden = source.slice(firstNewline, restStart);
  element.append(marker, heading);
  if (hidden) {
    const meta = doc.createElement("span");
    meta.className = "ne-meta ne-setext-source";
    meta.textContent = hidden;
    element.append(meta);
  }
  if (restStart < source.length) {
    const restTokens = lexInline(
      source, restStart, source.length, context?.definitions,
    );
    element.append(renderInline(
      doc, source, restTokens, inlineOptionsFor(expanded, context),
    ));
  }
  return true;
}
