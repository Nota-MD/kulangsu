import type { InlineToken } from "../parse/inline-lexer.ts";
import type { BlockNode, SourceSelection } from "../model/types.ts";
import { isRawBlockType } from "../model/block-types.ts";
import { blockTokens, type RenderContext } from "./block-renderer.ts";
import { scanSmartMatches } from "../text/smart-render.ts";

const EMPTY_STARTS = new Set<number>();

function smartMatchStarts(
  tokens: InlineToken[],
  config: RenderContext["smartRender"],
  anchor: number,
  head: number,
): number[] {
  if (!config) return [];
  const from = Math.min(anchor, head);
  const to = Math.max(anchor, head);
  const starts: number[] = [];
  const state = { previous: "\n" };
  const visit = (items: InlineToken[]): void => {
    for (const token of items) {
      if (token.type === "text") {
        const result = scanSmartMatches(token.raw, config, state.previous);
        state.previous = result.previous;
        for (const match of result.matches) {
          const start = token.start + match.start;
          const end = token.start + match.end;
          const hit = from === to
            ? from >= start && from <= end
            : from <= end && to >= start;
          if (hit) starts.push(start);
        }
        continue;
      }
      if (
        token.type === "code" || token.type === "inlineMath" ||
        token.type === "html" || token.type === "image" ||
        token.type === "autolink" || token.type === "emoji"
      ) {
        state.previous = "x";
        continue;
      }
      if (token.type === "softBreak" || token.type === "hardBreak") {
        state.previous = "\n";
        continue;
      }
      if (token.children) visit(token.children);
    }
  };
  visit(tokens);
  return starts;
}

export function allExpandedStarts(tokens: InlineToken[]): Set<number> {
  const starts = new Set<number>();
  const visit = (items: InlineToken[]): void => {
    for (const token of items) {
      if (token.type === "text") continue;
      starts.add(token.start);
      if (token.children) visit(token.children);
    }
  };
  visit(tokens);
  return starts;
}

export function expandedStartsForBlock(
  block: BlockNode,
  selection: SourceSelection | null,
  context?: RenderContext,
  expandAll = false,
): Set<number> {
  if (
    isRawBlockType(block.type) ||
    block.type === "hr" ||
    block.type === "blank"
  ) {
    return EMPTY_STARTS;
  }
  if (!expandAll && (!selection || selection.blockId !== block.id)) {
    return EMPTY_STARTS;
  }
  const tokens = blockTokens(block, context).tokens;
  const starts = expandAll
    ? allExpandedStarts(tokens)
    : expandedTokenStarts(tokens, selection!.anchor, selection!.head);
  if (context?.smartRender) {
    const from = expandAll ? 0 : selection!.anchor;
    const to = expandAll ? block.source.length : selection!.head;
    for (const start of smartMatchStarts(tokens, context.smartRender, from, to)) {
      starts.add(start);
    }
  }
  return starts;
}

const BOUNDARY_MARK_TOKENS = new Set([
  "strong", "em", "strike", "highlight", "subscript", "superscript", "code",
  "escape", "inlineMath", "html", "link",
]);

function intersects(
  token: InlineToken,
  anchor: number,
  head: number,
): boolean {
  const from = Math.min(anchor, head);
  const to = Math.max(anchor, head);
  if (from === to) {
    if (BOUNDARY_MARK_TOKENS.has(token.type)) {
      return from >= token.start && from <= token.end;
    }
    return from > token.start && from < token.end;
  }
  return from < token.end && to > token.start;
}

function targetToken(
  token: InlineToken,
  anchor: number,
  head: number,
): InlineToken {
  if (!token.children || token.children.length === 0) return token;
  const from = Math.min(anchor, head);
  const to = Math.max(anchor, head);
  for (const child of token.children) {
    if (child.type === "text") continue;
    if (from === to) {
      if (intersects(child, anchor, head)) {
        return targetToken(child, anchor, head);
      }
      continue;
    }
    if (from <= child.start && to >= child.end) {
      return targetToken(child, anchor, head);
    }
  }
  return token;
}

export function expandedTokenStarts(
  tokens: InlineToken[],
  anchor: number,
  head: number,
): Set<number> {
  const starts = new Set<number>();
  for (const token of tokens) {
    if (token.type === "text") continue;
    if (!intersects(token, anchor, head)) continue;
    starts.add(targetToken(token, anchor, head).start);
  }
  return starts;
}

export function sameStarts(a: Set<number>, b: Set<number>): boolean {
  if (a.size !== b.size) return false;
  for (const value of a) {
    if (!b.has(value)) return false;
  }
  return true;
}

export function findTokenByStart(
  tokens: InlineToken[],
  start: number,
): InlineToken | null {
  for (const token of tokens) {
    if (token.start === start) return token;
    if (token.children && token.start <= start && start < token.end) {
      const nested = findTokenByStart(token.children, start);
      if (nested) return nested;
    }
  }
  return null;
}
