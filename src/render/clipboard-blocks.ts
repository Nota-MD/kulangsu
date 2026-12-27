import { fenceInnerContent } from "./fence-content.ts";
import type { DocumentModel } from "../model/types.ts";

export function prepareClipboardBlocks(
  container: HTMLElement,
  doc: DocumentModel,
): void {
  const document = container.ownerDocument;
  for (const token of Array.from(
    container.querySelectorAll<HTMLElement>(".ne-token.ne-inlineMath"),
  )) {
    const source = token.querySelector<HTMLElement>(".ne-math-source")?.textContent ?? "";
    if (!source) continue;
    const span = document.createElement("span");
    span.className = "md-inline-math";
    span.textContent = source;
    token.replaceWith(span);
  }
  for (const element of Array.from(
    container.querySelectorAll<HTMLElement>(".ne-block.ne-math"),
  )) {
    const block = doc.blocks.find(
      (item) => item.id === element.getAttribute("data-block-id"),
    );
    const source = block ? fenceInnerContent(block) : "";
    const box = document.createElement("div");
    box.className = "mathjax-block md-math-block md-rawblock md-end-block";
    box.append(document.createTextNode("$$"));
    box.append(document.createElement("br"));
    const span = document.createElement("span");
    span.textContent = source;
    box.append(span);
    box.append(document.createElement("br"));
    box.append(document.createTextNode("$$"));
    element.replaceWith(box);
  }
  for (const element of Array.from(
    container.querySelectorAll<HTMLElement>(
      ".ne-block.ne-code.md-diagram, .ne-block.ne-code.ne-diagram",
    ),
  )) {
    const block = doc.blocks.find(
      (item) => item.id === element.getAttribute("data-block-id"),
    );
    if (!block) continue;
    const lang = String(block.attrs.lang ?? "").trim();
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    if (lang) code.className = `language-${lang}`;
    code.textContent = fenceInnerContent(block).replace(/\n$/, "");
    pre.append(code);
    element.replaceWith(pre);
  }
}
