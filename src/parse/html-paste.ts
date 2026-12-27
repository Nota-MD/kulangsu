function normalizeText(value: string): string {
  return value.replace(/[ \t\r\n\f]+/g, " ");
}

function safeUrl(value: string): string {
  const trimmed = value.trim();
  if (/^(?:javascript|vbscript|data):/i.test(trimmed)) return "";
  return trimmed;
}

function elementChildren(node: Node): Element[] {
  return Array.from(node.childNodes).filter(
    (child): child is Element => child.nodeType === Node.ELEMENT_NODE,
  );
}

function wrapInline(marker: string, content: string): string {
  const trimmed = content.trim();
  if (!trimmed) return content;
  return `${marker}${trimmed}${marker}`;
}

function convertCodeBlock(element: Element): string {
  const code = element.querySelector("code");
  const langClass = code?.getAttribute("class") ?? element.getAttribute("class") ?? "";
  const match = /(?:language|lang)-([A-Za-z0-9_+-]+)/.exec(langClass);
  const lang = match ? match[1]! : "";
  const raw = (code ?? element).textContent ?? "";
  const fence = raw.includes("```") ? "````" : "```";
  return `${fence}${lang}\n${raw.replace(/\n$/, "")}\n${fence}`;
}

function convertList(element: Element, ordered: boolean, depth = 0): string {
  const lines: string[] = [];
  const items = elementChildren(element).filter(
    (child) => child.tagName.toLowerCase() === "li",
  );
  items.forEach((item, index) => {
    const checkbox = elementChildren(item).find(
      (child) =>
        child.tagName.toLowerCase() === "input" &&
        child.getAttribute("type")?.toLowerCase() === "checkbox",
    );
    let marker = ordered ? `${index + 1}. ` : "- ";
    if (checkbox) marker += checkbox.hasAttribute("checked") ? "[x] " : "[ ] ";
    const parts: string[] = [];
    const nested: string[] = [];
    for (const child of Array.from(item.childNodes)) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const childElement = child as Element;
        const tag = childElement.tagName.toLowerCase();
        if (tag === "ul" || tag === "ol") {
          nested.push(convertList(childElement, tag === "ol", depth + 1));
          continue;
        }
        if (tag === "input") continue;
      }
      parts.push(convertNode(child, false));
    }
    const content = parts.join("").trim();
    lines.push(`${"  ".repeat(depth)}${marker}${content}`);
    for (const block of nested) lines.push(block);
  });
  return lines.join("\n");
}

function alignmentOf(cell: Element): "left" | "center" | "right" | null {
  const align = (cell.getAttribute("align") ?? "").toLowerCase();
  if (align === "left" || align === "center" || align === "right") return align;
  const style = (cell.getAttribute("style") ?? "").toLowerCase();
  const match = /text-align\s*:\s*(left|center|right)/.exec(style);
  return match ? (match[1] as "left" | "center" | "right") : null;
}

function convertTable(element: Element): string {
  const rows = Array.from(element.querySelectorAll("tr")).filter(
    (row) => row.closest("table") === element,
  );
  if (rows.length === 0) return "";
  const matrix = rows.map((row) =>
    elementChildren(row).filter((cell) =>
      ["th", "td"].includes(cell.tagName.toLowerCase()),
    ),
  );
  const columns = Math.max(...matrix.map((row) => row.length));
  if (columns === 0) return "";
  const header = matrix[0]!;
  const aligns = Array.from({ length: columns }, (_, col) => {
    const cell = header[col];
    return cell ? alignmentOf(cell) : null;
  });
  const cellText = (cell: Element | undefined): string =>
    cell ? convertNode(cell, false).replace(/\|/g, "\\|").replace(/\n+/g, " ").trim() : "";
  const lines: string[] = [];
  lines.push(`| ${Array.from({ length: columns }, (_, col) => cellText(header[col])).join(" | ")} |`);
  lines.push(
    `| ${aligns
      .map((align) => {
        if (align === "center") return ":---:";
        if (align === "right") return "---:";
        if (align === "left") return ":---";
        return "---";
      })
      .join(" | ")} |`,
  );
  for (const row of matrix.slice(1)) {
    lines.push(`| ${Array.from({ length: columns }, (_, col) => cellText(row[col])).join(" | ")} |`);
  }
  return lines.join("\n");
}

function convertBlockquote(element: Element): string {
  const inner = convertChildren(element, true).trim();
  if (!inner) return ">";
  return inner
    .split("\n")
    .map((line) => (line.trim() === "" ? ">" : `> ${line}`))
    .join("\n");
}

function convertNode(node: Node, pre: boolean): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const value = node.textContent ?? "";
    return pre ? value : normalizeText(value);
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (["script", "style", "noscript", "template"].includes(tag)) return "";
  const children = () => convertChildren(element, pre || tag === "pre");
  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    return `\n\n${"#".repeat(level)} ${children().trim()}\n\n`;
  }
  if (tag === "p" || tag === "div" || tag === "section" || tag === "article") {
    return `\n\n${children().trim()}\n\n`;
  }
  if (tag === "br") return "  \n";
  if (tag === "hr") return "\n\n---\n\n";
  if (tag === "strong" || tag === "b") return wrapInline("**", children());
  if (tag === "em" || tag === "i") return wrapInline("*", children());
  if (tag === "del" || tag === "s" || tag === "strike") {
    return wrapInline("~~", children());
  }
  if (tag === "mark") return wrapInline("==", children());
  if (tag === "sup") return wrapInline("^", children());
  if (tag === "sub") return wrapInline("~", children());
  if (tag === "u") return `<u>${children()}</u>`;
  if (tag === "kbd") return `<kbd>${children()}</kbd>`;
  if (tag === "code") {
    const content = (element.textContent ?? "").replace(/\n/g, " ");
    const fence = content.includes("`") ? "``" : "`";
    return `${fence}${content}${fence}`;
  }
  if (tag === "a") {
    const href = safeUrl(element.getAttribute("href") ?? "");
    const label = children().trim();
    if (!href) return label;
    const title = element.getAttribute("title");
    return `[${label}](${href}${title ? ` "${title.replace(/"/g, '\\"')}"` : ""})`;
  }
  if (tag === "img") {
    const src = safeUrl(element.getAttribute("src") ?? "");
    if (!src) return "";
    const alt = element.getAttribute("alt") ?? "";
    const title = element.getAttribute("title");
    return `![${alt}](${src}${title ? ` "${title.replace(/"/g, '\\"')}"` : ""})`;
  }
  if (tag === "pre") return `\n\n${convertCodeBlock(element)}\n\n`;
  if (tag === "blockquote") return `\n\n${convertBlockquote(element)}\n\n`;
  if (tag === "ul") return `\n\n${convertList(element, false)}\n\n`;
  if (tag === "ol") return `\n\n${convertList(element, true)}\n\n`;
  if (tag === "table") return `\n\n${convertTable(element)}\n\n`;
  return children();
}

function convertChildren(node: Node, pre: boolean): string {
  return Array.from(node.childNodes)
    .map((child) => convertNode(child, pre))
    .join("");
}

export function htmlToMarkdown(html: string): string {
  if (!html.trim()) return "";
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const result = convertChildren(parsed.body, false);
  return result
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "")
    .replace(/\n{3,}/g, "\n\n");
}

function parseDelimitedRow(line: string, separator: string): string[] {
  if (separator === "\t") return line.split("\t").map((cell) => cell.trim());
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
      continue;
    }
    if (char === "," && !quoted) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function plainTableToMarkdown(text: string): string | null {
  const lines = text.replace(/\r\n/g, "\n").split("\n").filter((line) => line.trim());
  if (lines.length < 2) return null;
  const separator = lines.every((line) => line.includes("\t")) ? "\t" : null;
  const csv =
    separator === null &&
    lines.every((line) => line.includes(",")) &&
    lines.every((line) => parseDelimitedRow(line, ",").length >= 2);
  if (separator === null && !csv) return null;
  const rows = lines.map((line) =>
    parseDelimitedRow(line, separator ?? ","),
  );
  const columns = rows[0]!.length;
  if (columns < 2 || !rows.every((row) => row.length === columns)) return null;
  const escape = (value: string) => value.replace(/\|/g, "\\|");
  const out = [
    `| ${rows[0]!.map(escape).join(" | ")} |`,
    `| ${Array.from({ length: columns }, () => "---").join(" | ")} |`,
    ...rows.slice(1).map((row) => `| ${row.map(escape).join(" | ")} |`),
  ];
  return out.join("\n");
}

export function convertPaste(html: string, plain: string): string {
  if (html.trim()) {
    const converted = htmlToMarkdown(html);
    if (converted.trim()) return converted;
  }
  const table = plainTableToMarkdown(plain);
  return table ?? plain;
}
