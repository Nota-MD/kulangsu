import {
  consumeIndentColumns, expandMarkerIndent, expandTabs,
} from "../parse/commonmark.ts";
import {
  fenceEnd, fenceStart, listFirstLineContent, quoteMarker,
} from "../model/markers.ts";
import { stripQuoteMarkers } from "../model/prefix.ts";

function removeDataAttrs(root: HTMLElement): void {
  for (const element of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
    element.removeAttribute("data-ne-indent");
    element.removeAttribute("data-ne-quote");
    element.removeAttribute("data-ne-first-code");
    element.removeAttribute("data-ne-list-source");
    element.removeAttribute("data-ne-list-content-start");
    element.removeAttribute("data-ne-list-quote");
    element.removeAttribute("data-ne-setext");
  }
}

export function normalizeIndentedCode(root: HTMLElement): void {
  for (const pre of Array.from(root.querySelectorAll<HTMLElement>("pre.ne-block.ne-code"))) {
    if (pre.querySelector(".CodeMirror")) continue;
    if (pre.querySelector(".md-blockmeta")) continue;
    if (pre.children.length > 0) continue;
    const raw = pre.textContent ?? "";
    if (!raw) continue;
    const quoteDepth = Number(pre.getAttribute("data-ne-quote") ?? 0) || 0;
    const listIndent = Number(pre.getAttribute("data-ne-indent") ?? 0) || 0;
    let lines = raw.split("\n");
    lines = lines.map((line) => {
      let rest = quoteDepth > 0 ? expandMarkerIndent(line, quoteDepth) : line;
      if (quoteDepth > 0) {
        rest = stripQuoteMarkers(rest, quoteDepth).content;
      }
      if (listIndent > 0) {
        rest = consumeIndentColumns(rest, listIndent).content;
      }
      return consumeIndentColumns(rest, 4).content;
    });
    while (lines.length > 0 && /^[ \t]*$/.test(lines[0]!)) lines.shift();
    while (lines.length > 0 && /^[ \t]*$/.test(lines[lines.length - 1]!)) lines.pop();
    pre.textContent = lines.join("\n");
  }
}

function trimDirectText(element: HTMLElement): void {
  const first = element.firstChild;
  if (first && first.nodeType === 3) {
    first.textContent = (first.textContent ?? "").replace(/^[ \t\n\r]+/, "");
  }
  const last = element.lastChild;
  if (last && last.nodeType === 3) {
    last.textContent = (last.textContent ?? "").replace(/[ \t\n\r]+$/, "");
  }
}

function hasMeaningfulContent(element: HTMLElement): boolean {
  if ((element.textContent ?? "").trim().length > 0) return true;
  return Boolean(
    element.querySelector("img, code, a, strong, em, del, mark, sub, sup, br, hr, input"),
  );
}

function buildNestedList(
  document: Document,
  text: string,
): HTMLElement | null {
  const match = /^([-+*]|\d{1,9}[.)])[ \t]+(.*)$/.exec(text.trim());
  if (!match) return null;
  const marker = match[1]!;
  const rest = match[2] ?? "";
  const ordered = /^\d/.test(marker);
  const list = document.createElement(ordered ? "ol" : "ul");
  list.className = "ne-list md-list";
  if (ordered) {
    const number = Number.parseInt(marker, 10);
    if (Number.isFinite(number) && number !== 1) {
      list.setAttribute("start", String(number));
    }
  }
  const li = document.createElement("li");
  li.className = "ne-list-wrapper md-list-item";
  const nested = buildNestedList(document, rest);
  if (nested) li.append(nested);
  else li.textContent = rest;
  list.append(li);
  return list;
}

function firstLineFence(item: HTMLElement): { code: string; lang: string } | null {
  const source = item.getAttribute("data-ne-list-source");
  const contentStart = Number(item.getAttribute("data-ne-list-content-start") ?? "0");
  if (!source || !contentStart || !source.includes("\n")) return null;
  const lines = source.split("\n");
  const first = listFirstLineContent(lines[0]!);
  const open = first ? fenceStart(first) : null;
  if (!open) return null;
  const content: string[] = [];
  for (let index = 1; index < lines.length; index += 1) {
    const raw = lines[index]!;
    const logical = raw.trim() === ""
      ? ""
      : consumeIndentColumns(raw, contentStart).content;
    if (raw.trim() !== "" && fenceEnd(logical, open)) break;
    content.push(logical);
  }
  const code = content.length > 0 ? `${content.join("\n")}\n` : "";
  return { code, lang: open.info.split(/\s+/, 1)[0] ?? "" };
}

function listItemQuoteText(item: HTMLElement): string | null {
  const source = item.getAttribute("data-ne-list-source");
  if (!source) return null;
  const outer = Number(item.getAttribute("data-ne-list-quote") ?? "0");
  const lines = source.split("\n");
  let first = lines[0]!;
  if (outer > 0) first = stripQuoteMarkers(first, outer).content;
  const content = listFirstLineContent(first);
  if (!content) return null;
  const nested = quoteMarker(content);
  if (!nested) return null;
  const bodies = [stripQuoteMarkers(content, nested.depth).content];
  for (let index = 1; index < lines.length; index += 1) {
    let raw = lines[index]!;
    if (outer > 0) {
      const stripped = stripQuoteMarkers(raw, outer);
      if (stripped.prefix) raw = stripped.content;
    }
    bodies.push(raw);
  }
  return bodies.join("\n");
}

function convertItemStructures(item: HTMLElement): void {
  const document = item.ownerDocument;
  const quoteText = listItemQuoteText(item);
  if (quoteText !== null) {
    const blockquote = document.createElement("blockquote");
    const paragraph = document.createElement("p");
    paragraph.textContent = quoteText;
    blockquote.append(paragraph);
    item.replaceChildren(blockquote);
    return;
  }
  const fence = firstLineFence(item);
  if (fence) {
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    if (fence.lang) code.className = `language-${fence.lang}`;
    code.textContent = fence.code;
    pre.append(code);
    item.replaceChildren(pre);
    return;
  }
  const firstCode = item.getAttribute("data-ne-first-code");
  if (firstCode !== null) {
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = consumeIndentColumns(expandTabs(firstCode), 4).content;
    pre.append(code);
    item.replaceChildren(pre);
    return;
  }
  const text = item.textContent ?? "";
  if (
    /^ {4}/.test(text) &&
    Array.from(item.childNodes).every((node) =>
      node.nodeType === 3 ||
      (node.nodeType === 1 && (node as HTMLElement).tagName === "BR"),
    )
  ) {
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    code.textContent = consumeIndentColumns(text, 4).content;
    pre.append(code);
    item.replaceChildren(pre);
    return;
  }
  const heading = /^(#{1,6})[ \t]+(.*)$/.exec(text.trim());
  if (
    heading &&
    Array.from(item.childNodes).every((node) => node.nodeType === 3)
  ) {
    const level = heading[1]!.length;
    const element = document.createElement(`h${Math.max(1, Math.min(6, level))}`);
    element.textContent = heading[2] ?? "";
    item.replaceChildren(element);
    return;
  }
  if (
    Array.from(item.childNodes).every((node) =>
      node.nodeType === 3 ||
      (node.nodeType === 1 && (node as HTMLElement).tagName === "BR"),
    )
  ) {
    const list = buildNestedList(document, text);
    if (list) {
      item.replaceChildren(list);
      return;
    }
  }
  for (const br of Array.from(item.querySelectorAll(":scope > br"))) br.remove();
  if (!hasMeaningfulContent(item)) {
    item.replaceChildren();
    return;
  }
  const paragraphs = Array.from(item.querySelectorAll<HTMLElement>(":scope > p"));
  for (const paragraph of paragraphs) {
    trimDirectText(paragraph);
    if (!hasMeaningfulContent(paragraph)) paragraph.remove();
  }
}

function listIsLoose(list: HTMLElement): boolean {
  if (Array.from(list.children).some((child) =>
    child.classList.contains("ne-list-blank"))) return true;
  for (const li of Array.from(list.children)) {
    if (li.tagName !== "LI") continue;
    for (const child of Array.from(li.children)) {
      const element = child as HTMLElement;
      if (
        element.classList.contains("ne-list-blank") ||
        (element.classList.contains("ne-block") &&
          element.classList.contains("ne-blank"))
      ) return true;
    }
  }
  return false;
}

export function normalizeExportLists(root: HTMLElement): void {
  const document = root.ownerDocument;
  const lists = Array.from(root.querySelectorAll<HTMLElement>("ul, ol"));
  for (const list of lists) {
    if (list.closest("pre, code")) continue;
    const loose = listIsLoose(list);
    for (const li of Array.from(list.children)) {
      if (li.tagName !== "LI") continue;
      const liElement = li as HTMLElement;
      const item = Array.from(liElement.children).find((child) =>
        child.classList.contains("ne-list-item"),
      ) as HTMLElement | undefined;
      if (!item) continue;
      if (Array.from(item.children).every((child) => child.tagName === "BR") &&
        !hasMeaningfulContent(item)) {
        item.replaceChildren();
        continue;
      }
      convertItemStructures(item);
      trimDirectText(item);
      if (!loose) continue;
      if (item.children.length > 0) {
        const blockChild = Array.from(item.children).some((child) =>
          /^(pre|ul|ol|h[1-6]|blockquote|table|hr)$/i.test(child.tagName),
        );
        if (blockChild) continue;
      }
      if (!hasMeaningfulContent(item)) continue;
      const paragraph = document.createElement("p");
      while (item.firstChild) paragraph.append(item.firstChild);
      item.append(paragraph);
    }
  }
  for (const element of Array.from(root.querySelectorAll(
    ".ne-list-blank, .ne-block.ne-blank",
  ))) {
    element.remove();
  }
  removeDataAttrs(root);
}
