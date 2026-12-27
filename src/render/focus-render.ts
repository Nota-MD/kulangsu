export function wrapDim(doc: Document, node: Text): void {
  const wrapper = doc.createElement("span");
  wrapper.className = "ne-focus-dim";
  node.replaceWith(wrapper);
  wrapper.append(node);
}

export function dimOutsideRange(
  element: HTMLElement,
  range: { start: number; end: number },
): void {
  const walker = element.ownerDocument.createTreeWalker(
    element, NodeFilter.SHOW_TEXT,
  );
  const nodes: Array<{ node: Text; start: number }> = [];
  let offset = 0;
  let current = walker.nextNode();
  while (current) {
    const node = current as Text;
    nodes.push({ node, start: offset });
    offset += node.data.length;
    current = walker.nextNode();
  }
  const doc = element.ownerDocument;
  for (const item of nodes) {
    let node = item.node;
    const start = item.start;
    const end = start + node.data.length;
    if (!node.parentElement || node.parentElement.closest(".ne-meta")) continue;
    if (end <= range.start || start >= range.end) {
      wrapDim(doc, node);
      continue;
    }
    const innerStart = Math.max(start, range.start);
    const innerEnd = Math.min(end, range.end);
    if (start < innerStart) {
      const inside = node.splitText(innerStart - start);
      wrapDim(doc, node);
      node = inside;
    }
    if (end > innerEnd) {
      const after = node.splitText(innerEnd - innerStart);
      wrapDim(doc, after);
    }
  }
}
