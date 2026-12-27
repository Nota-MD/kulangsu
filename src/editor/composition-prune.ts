import { nearestBlock } from "./dom-selection.ts";

interface ChainLink {
  node: Node;
  parent: Node;
  previous: Node | null;
  next: Node | null;
}

interface PruneState {
  block: HTMLElement;
  chain: ChainLink[];
  statics: Node[];
  parent: Node | null;
  siblings: Set<Node>;
}

function ancestry(root: HTMLElement): ChainLink[] {
  const selection = root.ownerDocument.getSelection();
  let node: Node | null = selection?.anchorNode ?? null;
  if (node?.nodeType === Node.TEXT_NODE) node = node.parentNode;
  const chain: ChainLink[] = [];
  while (node && node !== root && node.parentNode) {
    chain.push({
      node,
      parent: node.parentNode,
      previous: node.previousSibling,
      next: node.nextSibling,
    });
    node = node.parentNode;
  }
  return node === root ? chain : [];
}

function isStaticChild(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return false;
  const element = node as HTMLElement;
  return element.classList.contains("ne-block-marker") ||
    element.classList.contains("ne-task-toggle") ||
    element.getAttribute("contenteditable") === "false";
}

/**
 * WebKit commits an IME preedit by deleting composition text before inserting
 * the committed text. Removing the preedit can prune an otherwise empty block,
 * leaving the following insert outside the block. Reattach the block and put
 * the caret back before the insert runs.
 */
export class CompositionPruneGuard {
  private state: PruneState | null = null;
  constructor(private readonly root: HTMLElement) {}

  beforeInput(event: InputEvent): void {
    if (event.inputType !== "deleteCompositionText") return;
    const selection = this.root.ownerDocument.getSelection();
    const block = nearestBlock(selection?.anchorNode ?? null);
    if (!block || !this.root.contains(block)) {
      this.state = null;
      return;
    }
    const statics = Array.from(block.childNodes)
      .filter(isStaticChild)
      .map((node) => node.cloneNode(true));
    this.state = {
      block, chain: ancestry(this.root), statics, parent: block.parentNode,
      siblings: new Set(Array.from(block.parentNode?.childNodes ?? [])),
    };
  }

  input(event: InputEvent): void {
    if (event.inputType !== "deleteCompositionText") return;
    const state = this.state;
    this.state = null;
    if (!state) return;
    const { block, chain, statics, parent, siblings } = state;
    if (block.isConnected) return;
    for (let index = chain.length - 1; index >= 0; index -= 1) {
      const link = chain[index]!;
      if (link.node.parentNode === link.parent) continue;
      if (link.next && link.next.parentNode === link.parent) {
        link.parent.insertBefore(link.node, link.next);
      } else if (link.previous && link.previous.parentNode === link.parent) {
        link.parent.insertBefore(link.node, link.previous.nextSibling);
      } else {
        link.parent.appendChild(link.node);
      }
    }
    if (!block.isConnected) return;
    if (parent) {
      for (const child of Array.from(parent.childNodes)) {
        if (child.nodeName === "BR" && !siblings.has(child)) child.remove();
      }
    }
    block.replaceChildren(...statics, block.ownerDocument.createElement("br"));
    const selection = block.ownerDocument.getSelection();
    if (!selection) return;
    const range = block.ownerDocument.createRange();
    range.setStart(block, statics.length);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
}
