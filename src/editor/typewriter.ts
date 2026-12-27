export function centerCaret(): void {
  if (typeof window === "undefined") return;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;
  const range = selection.getRangeAt(0).cloneRange();
  let rect = range.getBoundingClientRect();
  if (rect.top === 0 && rect.bottom === 0) {
    const node = selection.focusNode;
    if (!node) return;
    const element = node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;
    if (!element) return;
    rect = element.getBoundingClientRect();
  }
  const center = rect.top + rect.height / 2;
  const target = window.innerHeight / 2;
  const delta = center - target;
  if (Math.abs(delta) > 8) window.scrollBy(0, delta);
}
