export function pageNonce(doc: Document = document): string {
  const source = doc.querySelector<HTMLStyleElement | HTMLScriptElement>(
    "style[nonce], script[nonce]",
  );
  return source?.nonce || source?.getAttribute("nonce") || "";
}

export function styleWithNonce(doc: Document = document): HTMLStyleElement {
  const style = doc.createElement("style");
  const nonce = pageNonce(doc);
  if (nonce) style.nonce = nonce;
  return style;
}

export function ensurePageStyle(
  doc: Document,
  id: string,
  attributes: Record<string, string> = {},
): HTMLStyleElement {
  const nonce = pageNonce(doc);
  const existing = doc.getElementById(id);
  if (existing instanceof HTMLStyleElement) {
    if (!nonce || existing.nonce === nonce) return existing;
    existing.remove();
  }
  const style = styleWithNonce(doc);
  style.id = id;
  for (const [name, value] of Object.entries(attributes)) {
    style.setAttribute(name, value);
  }
  doc.head.append(style);
  return style;
}

export function setShadowContent(
  shadow: ShadowRoot,
  css: string,
  html = "",
): void {
  const doc = shadow.ownerDocument;
  const style = styleWithNonce(doc);
  style.textContent = css;
  const template = doc.createElement("template");
  template.innerHTML = html;
  shadow.replaceChildren(style, template.content);
}
