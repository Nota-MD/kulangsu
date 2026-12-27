function cleanImageElement(image: HTMLImageElement): void {
  for (const attr of [
    "data-src", "data-syntax", "data-image-src", "data-load-key",
    "data-absolute-path", "data-token-start", "data-token-end",
    "data-kind", "draggable", "referrerpolicy", "data-kulangsu-source",
    "data-kulangsu-image-syntax", "data-kulangsu-image-zoom",
  ]) {
    image.removeAttribute(attr);
  }
}

export function normalizeExportImages(
  root: HTMLElement,
  wrapOnlyChild = false,
): void {
  for (const wrapper of Array.from(root.querySelectorAll<HTMLElement>(
    ".ne-token.ne-image.md-image, .ne-token.ne-html.md-image",
  ))) {
    wrapper.classList.remove(
      "ne-expanded", "md-expand", "md-img-loaded", "md-img-error",
      "md-img-loading", "ne-image-empty",
    );
    if (wrapper.classList.contains("md-no-ref")) {
      wrapper.replaceWith(...Array.from(wrapper.childNodes));
      continue;
    }
    const image = wrapper.querySelector<HTMLImageElement>("img");
    if (!image) {
      wrapper.replaceWith(...Array.from(wrapper.childNodes));
      continue;
    }
    cleanImageElement(image);
    image.classList.remove("ne-image-preview");
    if (!image.className) image.removeAttribute("class");
    const parent = wrapper.parentElement;
    const onlyChild = wrapOnlyChild && parent?.tagName === "P" &&
      wrapper.getAttribute("data-syntax") !== "html" &&
      Array.from(parent.childNodes).every((node) =>
        node === wrapper ||
        (node.nodeType === 3 && (node.textContent ?? "").trim() === ""),
      );
    if (onlyChild) {
      const holder = root.ownerDocument.createElement("span");
      holder.className = "md-image";
      holder.append(image);
      wrapper.replaceWith(holder);
      continue;
    }
    wrapper.replaceWith(image);
  }
  for (const image of Array.from(root.querySelectorAll<HTMLImageElement>(
    "img.ne-image-preview",
  ))) {
    cleanImageElement(image);
    image.classList.remove("ne-image-preview");
    if (!image.className) image.removeAttribute("class");
  }
}
