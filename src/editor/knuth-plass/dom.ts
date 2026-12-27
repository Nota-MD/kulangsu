import type { KpItem, KpPlan } from "./types.ts";

export const KP_SKIP_SELECTOR = [
  ".ne-meta",
  ".ne-image-actions",
  ".ne-task-toggle",
  ".ne-rawblock-tooltip",
  ".code-tooltip",
  ".ne-math-preview",
  ".ne-math-suggest",
  ".ne-emoji-suggest",
  ".ne-kp-break",
  "script",
  "style",
].join(", ");

export const KP_ATOM_SELECTOR = [
  ".ne-math-host",
  ".ne-html-host",
  ".ne-emoji-glyph",
  ".ne-entity-glyph",
  ".ne-smart-glyph",
  "img",
  "svg",
  "canvas",
  "video",
  "audio",
  "iframe",
  "input",
  "select",
  "textarea",
].join(", ");

export interface VisibleTextNode {
  readonly node: Text;
  readonly start: number;
  readonly end: number;
}

export interface VisibleTextMap {
  readonly text: string;
  readonly nodes: readonly VisibleTextNode[];
}

export function isKpHidden(element: Element): boolean {
  if (element.matches(KP_SKIP_SELECTOR)) return true;
  const style = getComputedStyle(element);
  return style.display === "none" || style.visibility === "hidden";
}

export function isKpAtom(element: Element): boolean {
  return element.matches(KP_ATOM_SELECTOR);
}

export function visibleTextMap(root: HTMLElement): VisibleTextMap {
  const nodes: VisibleTextNode[] = [];
  let text = "";
  const walk = (parent: Node): void => {
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const node = child as Text;
        const length = node.data.length;
        if (length > 0) {
          nodes.push({ node, start: text.length, end: text.length + length });
          text += node.data;
        }
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const element = child as Element;
      if (element.tagName === "BR") continue;
      if (isKpHidden(element) || isKpAtom(element)) continue;
      walk(element);
    }
  };
  walk(root);
  return { text, nodes };
}

export function visiblePoint(
  root: HTMLElement,
  offset: number,
): { node: Text; offset: number } | null {
  const map = visibleTextMap(root);
  if (map.nodes.length === 0) return null;
  const clamped = Math.max(0, Math.min(map.text.length, offset));
  for (const item of map.nodes) {
    if (clamped >= item.start && clamped < item.end) {
      return { node: item.node, offset: clamped - item.start };
    }
  }
  const last = map.nodes[map.nodes.length - 1]!;
  if (clamped === last.end) return { node: last.node, offset: last.node.data.length };
  for (const item of map.nodes) {
    if (clamped <= item.end) {
      return { node: item.node, offset: Math.max(0, clamped - item.start) };
    }
  }
  return null;
}

function wrapPiece(
  node: Text,
  from: number,
  to: number,
  css: string,
): HTMLElement | null {
  if (to <= from) return null;
  let target = node;
  if (to < target.data.length) target.splitText(to);
  if (from > 0) target = target.splitText(from);
  if (!target.parentNode) return null;
  const span = target.ownerDocument.createElement("span");
  span.className = "ne-kp-adjust";
  span.style.cssText = css;
  target.parentNode.insertBefore(span, target);
  span.append(target);
  return span;
}

export function applyItemStyle(
  root: HTMLElement,
  from: number,
  to: number,
  item: KpItem,
  style: { marginLeft?: number; marginRight?: number },
): void {
  if (to <= from) {
    if (item.kind === "box" && item.atomic && item.element) {
      const element = item.element as HTMLElement;
      if (style.marginLeft !== undefined) {
        element.style.marginLeft = `${style.marginLeft.toFixed(3)}px`;
        element.classList.add("ne-kp-atom-adjust");
      }
      if (style.marginRight !== undefined) {
        element.style.marginRight = `${style.marginRight.toFixed(3)}px`;
        element.classList.add("ne-kp-atom-adjust");
      }
    }
    return;
  }
  const map = visibleTextMap(root);
  const pieces: Array<{ node: Text; from: number; to: number }> = [];
  for (const entry of map.nodes) {
    const localFrom = Math.max(0, from - entry.start);
    const localTo = Math.min(entry.end - entry.start, to - entry.start);
    if (localFrom < localTo) {
      pieces.push({ node: entry.node, from: localFrom, to: localTo });
    }
  }
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index]!;
    const first = index === 0;
    const last = index === pieces.length - 1;
    const declarations: string[] = [];
    if (first && style.marginLeft !== undefined &&
      Math.abs(style.marginLeft) > 0.001) {
      declarations.push(`margin-left:${style.marginLeft.toFixed(3)}px;`);
    }
    if (last && style.marginRight !== undefined &&
      Math.abs(style.marginRight) > 0.001) {
      declarations.push(`margin-right:${style.marginRight.toFixed(3)}px;`);
    }
    if (declarations.length === 0) continue;
    wrapPiece(piece.node, piece.from, piece.to, declarations.join(""));
  }
}

export function insertVisibleBreak(
  root: HTMLElement,
  offset: number,
  hyphen: string,
): void {
  const doc = root.ownerDocument;
  const point = visiblePoint(root, offset);
  if (!point) return;
  let target = point.node;
  let insertAfter = false;
  if (point.offset > 0 && point.offset < target.data.length) {
    target = target.splitText(point.offset);
  } else if (point.offset >= target.data.length) {
    insertAfter = true;
  }
  const marker = doc.createElement("span");
  marker.className = hyphen ? "ne-kp-break ne-kp-hyphen" : "ne-kp-break";
  marker.setAttribute("aria-hidden", "true");
  marker.setAttribute("contenteditable", "false");
  if (hyphen) marker.setAttribute("data-ne-kp-hyphen", hyphen);
  marker.append(doc.createElement("br"));
  if (!target.parentNode) return;
  if (insertAfter) target.parentNode.insertBefore(marker, target.nextSibling);
  else target.parentNode.insertBefore(marker, target);
}

interface ItemMargins {
  marginLeft?: number;
  marginRight?: number;
}

export function clearKpLayout(block: HTMLElement): void {
  for (const marker of Array.from(block.querySelectorAll(".ne-kp-break"))) {
    marker.remove();
  }
  for (const span of Array.from(block.querySelectorAll(".ne-kp-adjust"))) {
    span.replaceWith(...Array.from(span.childNodes));
  }
  for (const atom of Array.from(block.querySelectorAll(".ne-kp-atom-adjust"))) {
    const element = atom as HTMLElement;
    element.style.removeProperty("margin-left");
    element.style.removeProperty("margin-right");
    element.classList.remove("ne-kp-atom-adjust");
  }
  block.classList.remove("ne-kp-block");
  block.removeAttribute("data-ne-kp");
  if (block.firstChild) {
    const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const parents = new Set<Node>();
    let node = walker.nextNode();
    while (node) {
      if (node.parentNode) parents.add(node.parentNode);
      node = walker.nextNode();
    }
    for (const parent of parents) parent.normalize();
  }
}

export function applyKpPlan(block: HTMLElement, plan: KpPlan): void {
  const margins = new Map<number, ItemMargins>();
  const addMargin = (
    index: number,
    side: "marginLeft" | "marginRight",
    value: number,
  ): void => {
    if (!Number.isFinite(value) || Math.abs(value) < 0.001) return;
    const current = margins.get(index) ?? {};
    current[side] = (current[side] ?? 0) + value;
    margins.set(index, current);
  };

  for (const line of plan.lines) {
    for (const [itemIndex, adjustment] of line.adjustments) {
      if (Math.abs(adjustment) < 0.001) continue;
      const item = plan.items[itemIndex];
      if (!item) continue;
      if (item.kind === "glue" && item.whiteSpace) {
        addMargin(itemIndex, "marginLeft", adjustment);
      } else if (
        item.kind === "glue" && item.width <= 0.001 &&
        item.afterBox !== undefined
      ) {
        addMargin(item.afterBox, "marginRight", adjustment);
      } else if (item.kind === "box" && item.compress) {
        addMargin(
          itemIndex,
          item.compress === "left" ? "marginLeft" : "marginRight",
          adjustment,
        );
      }
    }
    if (line.end > line.start) {
      const hangingIndex = line.end - 1;
      const hanging = plan.items[hangingIndex];
      if (
        hanging?.kind === "box" &&
        (hanging.hangRight ?? 0) > 0.001
      ) {
        addMargin(hangingIndex, "marginRight", -(hanging.hangRight ?? 0));
      }
    }
    if (line.breakItem >= 0) {
      const breakItem = plan.items[line.breakItem];
      if (
        breakItem?.kind === "glue" && breakItem.whiteSpace &&
        breakItem.width > 0.001
      ) {
        addMargin(line.breakItem, "marginLeft", -breakItem.width);
      }
    }
  }

  const styled = [...margins.entries()]
    .map(([index, value]) => ({ index, item: plan.items[index], value }))
    .filter((entry) => entry.item)
    .sort((left, right) => {
      const leftTo = left.item!.to;
      const rightTo = right.item!.to;
      return rightTo - leftTo || right.index - left.index;
    });
  for (const entry of styled) {
    const item = entry.item!;
    if (item.kind === "penalty" || item.kind === "discretionary") continue;
    applyItemStyle(block, item.from, item.to, item, entry.value);
  }

  const breaks = plan.lines
    .filter((line) => line.breakItem >= 0)
    .map((line) => ({
      line,
      item: plan.items[line.breakItem],
    }))
    .filter((entry) => entry.item && !entry.line.explicitBreak)
    .sort((left, right) => right.item!.to - left.item!.to);
  for (const entry of breaks) {
    const item = entry.item!;
    if (item.kind === "box") continue;
    if (item.kind === "penalty" && item.explicit) continue;
    const hyphen = item.kind === "discretionary" ? item.preText : "";
    insertVisibleBreak(block, item.to, hyphen);
  }

  block.classList.add("ne-kp-block");
  block.setAttribute("data-ne-kp", "ready");
}
