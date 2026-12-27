import { listInfoForBlock, quoteMarker } from "../model/markers.ts";
import { alertKind } from "../parse/reference.ts";
import type { BlockNode } from "../model/types.ts";

interface ListContext {
  indent: number;
  ordered: boolean;
  key: string;
  contentStart: number;
  listEl: HTMLElement;
  lastLi: HTMLElement | null;
}

export function blockTreeKey(blocks: BlockNode[]): string {
  return JSON.stringify(
    blocks.map((block) => [
      block.id,
      block.type,
      block.attrs,
      block.type === "quote" ? alertKind(block.source) : null,
    ]),
  );
}

function quoteDepthOf(block: BlockNode): number {
  if (block.type === "listItem") {
    return (
      listInfoForBlock(block.source)?.quoteDepth ??
      Number(block.attrs.quoteDepth ?? 0)
    );
  }
  if (block.type === "quote") {
    return (
      Number(block.attrs.depth ?? quoteMarker(block.source)?.depth ?? 1) || 1
    );
  }
  return Number(block.attrs.quoteDepth ?? 0);
}

export function renderBlockTree(
  root: HTMLElement,
  blocks: BlockNode[],
  elements: Map<string, HTMLElement>,
): void {
  const doc = root.ownerDocument;
  root.replaceChildren();
  const quoteStack: HTMLElement[] = [];
  const hostItems = new Map<string, HTMLElement>();
  const hostQuoteStacks = new Map<HTMLElement, HTMLElement[]>();
  let listStack: ListContext[] = [];
  let listQuoteDepth = -1;
  const resetLists = () => {
    listStack = [];
    listQuoteDepth = -1;
  };
  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
    const block = blocks[blockIndex]!;
    const element = elements.get(block.id);
    if (!element) continue;
    const hostId = typeof block.attrs.listHostId === "string"
      ? block.attrs.listHostId
      : "";
    const hostItem = hostId ? hostItems.get(hostId) : undefined;
    if (hostItem && block.type !== "listItem") {
      const localDepth = quoteDepthOf(block);
      if (block.type === "quote" && localDepth > 0) {
        let stack = hostQuoteStacks.get(hostItem) ?? [];
        while (stack.length > localDepth) stack.pop();
        while (stack.length < localDepth) {
          const quote = doc.createElement("blockquote");
          quote.className = "ne-quote-container md-quote";
          const parent = stack[stack.length - 1] ?? hostItem;
          parent.append(quote);
          stack.push(quote);
        }
        const active = stack[stack.length - 1]!;
        const localKind = alertKind(block.source);
        if (localKind) {
          active.classList.add("md-alert", `md-alert-${localKind}`, "ne-alert-container");
          active.setAttribute("data-github-alert", localKind);
        }
        active.append(element);
        hostQuoteStacks.set(hostItem, stack);
        continue;
      }
      hostQuoteStacks.delete(hostItem);
      hostItem.append(element);
      continue;
    }
    if (block.type === "blank" && listStack.length > 0) {
      let probe = blockIndex + 1;
      while (probe < blocks.length && blocks[probe]!.type === "blank") probe += 1;
      const nextBlock = blocks[probe];
      if (nextBlock?.type === "listItem") {
        const nextInfo = listInfoForBlock(nextBlock.source);
        const nextIndent = nextInfo?.indent ?? Number(nextBlock.attrs.indent ?? 0);
        let target = listStack[listStack.length - 1]!;
        for (let level = listStack.length - 1; level >= 0; level -= 1) {
          if (listStack[level]!.indent <= nextIndent) {
            target = listStack[level]!;
            break;
          }
        }
        const spacer = doc.createElement("div");
        spacer.className = "ne-list-blank";
        spacer.append(element);
        target.listEl.append(spacer);
        continue;
      }
    }
    const depth = quoteDepthOf(block);
    if (depth < quoteStack.length) {
      resetLists();
      while (quoteStack.length > depth) quoteStack.pop();
    }
    if (depth > quoteStack.length) {
      resetLists();
      while (quoteStack.length < depth) {
        const quote = doc.createElement("blockquote");
        quote.className = "ne-quote-container md-quote";
        const parent = quoteStack[quoteStack.length - 1] ?? root;
        parent.append(quote);
        quoteStack.push(quote);
      }
    }
    const activeParent = quoteStack[quoteStack.length - 1] ?? root;
    const kind = block.type === "quote" ? alertKind(block.source) : null;
    if (kind && activeParent !== root) {
      activeParent.classList.add("md-alert", `md-alert-${kind}`, "ne-alert-container");
      activeParent.setAttribute("data-github-alert", kind);
    }
    if (block.type !== "listItem") {
      resetLists();
      activeParent.append(element);
      continue;
    }
    if (listQuoteDepth !== depth) resetLists();
    listQuoteDepth = depth;
    const info = listInfoForBlock(block.source);
    const indent = info?.indent ?? Number(block.attrs.indent ?? 0);
    const ordered = info?.ordered ?? Boolean(block.attrs.ordered);
    const marker = info?.marker ?? String(block.attrs.marker ?? "-");
    const key = ordered ? (marker.endsWith(")") ? ")" : ".") : marker;
    const contentStart = info?.contentStart ?? indent + 2;
    while (
      listStack.length > 0 &&
      listStack[listStack.length - 1]!.indent > indent
    ) listStack.pop();
    let top = listStack[listStack.length - 1];
    let sameList = false;
    while (top) {
      if (indent === top.indent) {
        if (top.ordered === ordered && top.key === key) {
          sameList = true;
          break;
        }
        listStack.pop();
        top = listStack[listStack.length - 1];
        continue;
      }
      if (indent > top.indent && indent < top.contentStart) {
        if (top.ordered === ordered && top.key === key) {
          sameList = true;
          break;
        }
        listStack.pop();
        top = listStack[listStack.length - 1];
        continue;
      }
      break;
    }
    if (sameList && top) {
      top.contentStart = contentStart;
    } else {
      const list = doc.createElement(ordered ? "ol" : "ul");
      list.className = "ne-list md-list";
      const order = info?.number;
      if (ordered && typeof order === "number" && order !== 1) {
        list.setAttribute("start", String(order));
      }
      const parent = top?.lastLi ?? activeParent;
      parent.append(list);
      top = { indent, ordered, key, contentStart, listEl: list, lastLi: null };
      listStack.push(top);
    }
    const item = doc.createElement("li");
    item.className = "ne-list-wrapper md-list-item";
    if (info?.task || block.attrs.task) {
      const checked = info?.checked ?? block.attrs.checked;
      item.classList.add(
        "md-task-list-item", "task-list-item",
        checked ? "task-list-done" : "task-list-not-done",
      );
    }
    item.append(element);
    top.listEl.append(item);
    top.lastLi = item;
    hostItems.set(block.id, item);
  }
  for (const item of Array.from(root.querySelectorAll("li"))) {
    if (item.querySelector(".md-focus")) item.classList.add("md-focus-container");
  }
}
