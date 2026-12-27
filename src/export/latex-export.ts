import type { BlockNode } from "../model/types.ts";
import { parseDocument } from "../parse/block-parser.ts";
import { parseTableBlockForAttrs } from "../parse/table.ts";
import { blockContentRange, listInfoForBlock } from "../model/markers.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import {
  alertCustomTitle, alertKind, collectFootnoteDefinitions,
} from "../parse/reference.ts";
import { hasBlockPrefix, splitBlockLines } from "../model/prefix.ts";
import { parseFrontMatter } from "../parse/front-matter.ts";
import { outlineEntries } from "../render/block-renderer.ts";
import { documentProfileFromBlocks } from "../model/document-profile.ts";

export interface LatexExportOptions {
  engine?: "xelatex" | "lualatex" | "pdflatex";
  documentClass?: string;
  fontSize?: string;
  geometry?: string;
  cjk?: boolean;
  numberSections?: boolean;
  toc?: boolean;
  title?: string;
  author?: string;
  date?: string;
  preamble?: string;
  packages?: string[];
  imageBaseDir?: string;
  imageMaxWidth?: string;
  imageResolver?: (src: string) => string;
  preserveLineBreaks?: boolean;
  headingOffset?: number;
}

function escapeTex(text: string): string {
  let output = "";
  for (const char of text) {
    if (char === "\\") output += "\\textbackslash{}";
    else if (char === "{") output += "\\{";
    else if (char === "}") output += "\\}";
    else if (char === "$") output += "\\$";
    else if (char === "&") output += "\\&";
    else if (char === "#") output += "\\#";
    else if (char === "^") output += "\\textasciicircum{}";
    else if (char === "_") output += "\\_";
    else if (char === "%") output += "\\%";
    else if (char === "~") output += "\\textasciitilde{}";
    else output += char;
  }
  return output;
}

function hasCjk(text: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/u.test(text);
}

function fenceInner(block: BlockNode): string {
  const lines = splitBlockLines(block.source, block.attrs).lines;
  if (block.type === "math") {
    if (lines.length >= 2 && /^ {0,3}\$\$[ \t]*$/.test(lines[0]!)) {
      const closed = /^ {0,3}\$\$[ \t]*$/.test(lines[lines.length - 1]!);
      return lines.slice(1, closed ? -1 : undefined).join("\n");
    }
    const startAt = (lines[0] ?? "").indexOf("\\[");
    if (startAt >= 0) {
      const restFirst = lines[0]!.slice(startAt + 2);
      if (lines.length === 1) return restFirst.replace(/\\\]\s*$/, "");
      const last = lines[lines.length - 1] ?? "";
      const endAt = last.lastIndexOf("\\]");
      const lastBody = endAt >= 0 ? last.slice(0, endAt) : last;
      return [restFirst, ...lines.slice(1, -1), lastBody].join("\n");
    }
    const first = lines[0] ?? "";
    if (/^ {0,3}(```|~~~)/.test(first) && lines.length >= 2) {
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(first)![1]!;
      const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
      const closed = closing.test(lines[lines.length - 1]!);
      return lines.slice(1, closed ? -1 : undefined).join("\n");
    }
    return block.source;
  }
  const first = lines[0] ?? "";
  const marker = /^ {0,3}(`{3,}|~{3,})/.exec(first)?.[1];
  if (!marker || lines.length < 2) return lines.slice(1).join("\n");
  const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
  const closed = closing.test(lines[lines.length - 1]!);
  return lines.slice(1, closed ? -1 : undefined).join("\n");
}

interface TexContext {
  options: LatexExportOptions;
  footnotes: Map<string, string>;
  headingLabels: Map<string, string>;
  tocEmitted: boolean;
}

function linkTarget(href: string, context: TexContext): string {
  if (href.startsWith("#")) {
    let slug = href.slice(1);
    try {
      slug = decodeURIComponent(slug);
    } catch {
      // Keep the raw slug.
    }
    const label = context.headingLabels.get(slug);
    if (label) return `\\hyperref[${label}]`;
  }
  return `\\href{\\detokenize{${href}}}`;
}

function inlineTex(
  source: string,
  tokens: InlineToken[],
  context: TexContext,
  renderRecursive: (source: string, tokens: InlineToken[]) => string,
): string {
  let output = "";
  for (const token of tokens) {
    if (token.type === "text") {
      output += escapeTex(token.raw);
    } else if (token.type === "escape") {
      output += escapeTex(token.raw.slice(1));
    } else if (token.type === "entity") {
      output += escapeTex(token.attrs.entity ?? token.raw);
    } else if (token.type === "code") {
      const start = token.attrs.contentStart ?? token.start;
      const end = token.attrs.contentEnd ?? token.end;
      output += `\\texttt{${escapeTex(source.slice(start, end))}}`;
    } else if (token.type === "strong" || token.type === "em" || token.type === "strike" ||
      token.type === "highlight" || token.type === "subscript" || token.type === "superscript") {
      const inner = token.children ? renderRecursive(source, token.children) : "";
      if (token.type === "strong") output += `\\textbf{${inner}}`;
      else if (token.type === "em") output += `\\emph{${inner}}`;
      else if (token.type === "strike") output += `\\sout{${inner}}`;
      else if (token.type === "highlight") output += `\\hl{${inner}}`;
      else if (token.type === "subscript") output += `\\textsubscript{${inner}}`;
      else output += `\\textsuperscript{${inner}}`;
    } else if (token.type === "link") {
      const href = token.attrs.href ?? "";
      const labelStart = token.attrs.labelStart ?? token.start + 1;
      const labelEnd = token.attrs.labelEnd ?? token.end;
      const label = token.children
        ? renderRecursive(source, token.children)
        : escapeTex(source.slice(labelStart, labelEnd));
      const target = linkTarget(href, context);
      output += `${target}{${label}}`;
    } else if (token.type === "autolink") {
      const href = token.attrs.href ?? token.raw;
      output += `\\href{\\detokenize{${href}}}{\\nolinkurl{${token.raw}}}`;
    } else if (token.type === "image") {
      const rawSrc = token.attrs.src ?? "";
      const resolved = context.options.imageResolver
        ? context.options.imageResolver(rawSrc)
        : rawSrc;
      const base = context.options.imageBaseDir
        ? `${context.options.imageBaseDir.replace(/\/+$/, "")}/${rawSrc.replace(/^\/+/, "")}`
        : resolved;
      output += `\\includegraphics[width=${context.options.imageMaxWidth ?? "0.8\\linewidth"},keepaspectratio]{\\detokenize{${base}}}`;
    } else if (token.type === "inlineMath") {
      const start = token.attrs.contentStart ?? token.start;
      const end = token.attrs.contentEnd ?? token.end;
      output += `$${source.slice(start, end)}$`;
    } else if (token.type === "hardBreak") {
      output += "\\\\\n";
    } else if (token.type === "softBreak") {
      output += context.options.preserveLineBreaks ? "\\\\\n" : " ";
    } else if (token.type === "emoji") {
      output += escapeTex(token.attrs.emoji ?? "");
    } else if (token.type === "footnoteRef") {
      const label = token.attrs.label ?? "";
      const body = context.footnotes.get(label);
      if (body !== undefined) {
        const nested = lexInline(body);
        output += `\\footnote{${renderRecursive(body, nested)}}`;
      } else {
        output += `\\textsuperscript{${escapeTex(label)}}`;
      }
    } else if (token.type === "html") {
      output += escapeTex(token.raw.replace(/<[^>]*>/g, " "));
    } else if (token.children) {
      output += renderRecursive(source, token.children);
    } else {
      output += escapeTex(token.raw);
    }
  }
  return output;
}

function cleanBlockSource(block: BlockNode): string {
  if (block.type === "paragraph" && hasBlockPrefix(block.attrs)) {
    return splitBlockLines(block.source, block.attrs).lines.join("\n");
  }
  return block.source;
}

function renderBlockInline(block: BlockNode, context: TexContext): string {
  const source = cleanBlockSource(block);
  const range = blockContentRange(block);
  const tokens = source === block.source
    ? lexInline(source, range.contentStart, range.contentEnd)
    : lexInline(source);
  const renderRecursive = (innerSource: string, items: InlineToken[]): string =>
    inlineTex(innerSource, items, context, renderRecursive);
  return inlineTex(source, tokens, context, renderRecursive);
}

function isSingleImageParagraph(block: BlockNode): InlineToken | null {
  if (block.type !== "paragraph") return null;
  const source = cleanBlockSource(block);
  const range = blockContentRange(block);
  const tokens = (source === block.source
    ? lexInline(source, range.contentStart, range.contentEnd)
    : lexInline(source))
    .filter((token) => !(token.type === "text" && token.raw.trim() === ""));
  return tokens.length === 1 && tokens[0]!.type === "image" ? tokens[0]! : null;
}

function renderTableTex(block: BlockNode, context: TexContext): string {
  const model = parseTableBlockForAttrs(block.source, block.attrs);
  if (!model) return renderBlockInline(block, context) + "\n";
  const align = model.align
    .map((value) => (value === "center" ? "c" : value === "right" ? "r" : "l"))
    .join("");
  const renderRow = (cells: Array<{ start: number; end: number }>, header: boolean): string => {
    const values = cells.map((cell) => {
      const text = block.source.slice(cell.start, cell.end);
      const tokens = lexInline(text);
      const renderRecursive = (source: string, items: InlineToken[]): string =>
        inlineTex(source, items, context, renderRecursive);
      const content = inlineTex(text, tokens, context, renderRecursive);
      return header ? `\\textbf{${content}}` : content;
    });
    return `${values.join(" & ")} \\\\`;
  };
  const rows: string[] = [renderRow(model.header.cells, true), "\\midrule"];
  for (const row of model.body) rows.push(renderRow(row.cells, false));
  return [
    "\\begin{center}",
    `\\begin{tabular}{${align}}`,
    "\\toprule",
    rows[0]!,
    "\\midrule",
    ...rows.slice(2),
    "\\bottomrule",
    "\\end{tabular}",
    "\\end{center}",
  ].join("\n");
}

export function exportLatex(
  markdown: string,
  options: LatexExportOptions = {},
): string {
  const doc = parseDocument(markdown);
  const vars = parseFrontMatter(doc.blocks);
  const profile = documentProfileFromBlocks(doc.blocks);
  const engine = options.engine ?? "xelatex";
  const cjk = options.cjk ?? hasCjk(markdown);
  const entries = outlineEntries(doc.blocks);
  const headingLabels = new Map<string, string>();
  entries.forEach((entry, index) => {
    headingLabels.set(entry.slug, `sec-${index + 1}`);
  });
  const footnotes = new Map<string, string>();
  for (const [label, definition] of collectFootnoteDefinitions(doc.blocks)) {
    footnotes.set(label, definition.body);
  }
  const context: TexContext = {
    options,
    footnotes,
    headingLabels,
    tocEmitted: false,
  };
  const title = options.title || profile.title || vars.title || "";
  const author = options.author || vars.author || "";
  const date = options.date || vars.date || "";
  const lines: string[] = [];
  const documentClass = options.documentClass ?? "article";
  const classOptions = options.fontSize ? `[${options.fontSize}]` : "";
  lines.push(`\\documentclass${classOptions}{${documentClass}}`);
  lines.push(`\\usepackage[${options.geometry ?? "margin=2.5cm"}]{geometry}`);
  const packages = [
    "amsmath", "amssymb", "graphicx", "booktabs", "array", "xcolor",
    "soul", "fancyvrb", "enumitem",
    ...(options.packages ?? []),
  ];
  lines.push(...packages.map((name) => `\\usepackage{${name}}`));
  lines.push("\\usepackage[normalem]{ulem}");
  if (cjk && engine !== "pdflatex") lines.push("\\usepackage{ctex}");
  if (options.preamble) lines.push(options.preamble);
  lines.push("\\usepackage{hyperref}");
  lines.push("\\hypersetup{hidelinks}");
  lines.push("\\setlength{\\parindent}{0pt}");
  lines.push("\\setlength{\\parskip}{0.6em}");
  if (title) lines.push(`\\title{${escapeTex(title)}}`);
  if (author) lines.push(`\\author{${escapeTex(author)}}`);
  if (date) lines.push(`\\date{${escapeTex(date)}}`);
  else lines.push("\\date{}");
  lines.push("\\begin{document}");
  if (title) lines.push("\\maketitle");
  const hasTocBlock = doc.blocks.some((block) => block.type === "toc");
  if (options.toc || hasTocBlock) lines.push("\\tableofcontents");
  const listStack: Array<{ indent: number; ordered: boolean }> = [];
  const closeListsTo = (indent: number): void => {
    while (listStack.length > 0 && listStack[listStack.length - 1]!.indent > indent) {
      const top = listStack.pop()!;
      lines.push(top.ordered ? "\\end{enumerate}" : "\\end{itemize}");
    }
  };
  const closeAllLists = (): void => {
    while (listStack.length > 0) {
      const top = listStack.pop()!;
      lines.push(top.ordered ? "\\end{enumerate}" : "\\end{itemize}");
    }
  };
  for (const block of doc.blocks) {
    if (block.type === "listItem") {
      const info = listInfoForBlock(block.source);
      const indent = info?.indent ?? 0;
      const ordered = info?.ordered ?? false;
      closeListsTo(indent);
      const top = listStack[listStack.length - 1];
      if (!top || top.indent < indent) {
        lines.push(ordered ? "\\begin{enumerate}" : "\\begin{itemize}");
        listStack.push({ indent, ordered });
      } else if (top.ordered !== ordered) {
        lines.push(top.ordered ? "\\end{enumerate}" : "\\end{itemize}");
        lines.push(ordered ? "\\begin{enumerate}" : "\\begin{itemize}");
        listStack[listStack.length - 1] = { indent, ordered };
      }
      const task = info?.task ? (info.checked ? "$\\boxtimes$ " : "$\\square$ ") : "";
      lines.push(`\\item ${task}${renderBlockInline(block, context)}`);
      continue;
    }
    const insideList = typeof block.attrs.listHostId === "string" && listStack.length > 0;
    if (!insideList) closeAllLists();
    if (block.type === "blank" || block.type === "frontMatter" ||
      block.type === "footnoteDef" || block.type === "linkDef") {
      continue;
    }
    if (block.type === "heading") {
      const level = Math.max(1, Math.min(6, Number(block.attrs.level ?? 1)));
      const commands = ["section", "subsection", "subsubsection", "paragraph", "subparagraph", "subparagraph"];
      const command = commands[level - 1]!;
      const star = options.numberSections === false ? "*" : "";
      const label = headingLabels.get(entries.find((e) => e.blockId === block.id)?.slug ?? "");
      lines.push(
        `\\${command}${star}{${renderBlockInline(block, context)}}${label ? `\\label{${label}}` : ""}`,
      );
      continue;
    }
    if (block.type === "toc") {
      if (!context.tocEmitted && !options.toc) lines.push("\\tableofcontents");
      context.tocEmitted = true;
      continue;
    }
    if (block.type === "hr") {
      lines.push("\\noindent\\rule{\\linewidth}{0.4pt}");
      continue;
    }
    if (block.type === "paragraph") {
      const image = isSingleImageParagraph(block);
      if (image) {
        const rendered = inlineTex(cleanBlockSource(block), [image], context, (source, items) => {
          const recursive = (innerSource: string, inner: InlineToken[]): string =>
            inlineTex(innerSource, inner, context, recursive);
          return inlineTex(source, items, context, recursive);
        });
        lines.push("\\begin{center}", rendered, "\\end{center}");
      } else {
        lines.push(renderBlockInline(block, context));
      }
      continue;
    }
    if (block.type === "quote") {
      const kind = alertKind(block.source);
      const content = renderBlockInline(block, context);
      lines.push("\\begin{quote}");
      if (kind) {
        const title = alertCustomTitle(block.source) || kind.toUpperCase();
        lines.push(`\\textbf{${escapeTex(title)}:} ${content}`);
      }
      else lines.push(content);
      lines.push("\\end{quote}");
      continue;
    }
    if (block.type === "code") {
      const lang = String(block.attrs.lang ?? "").trim().toLowerCase();
      if (lang === "math" || lang === "latex" || lang === "tex") {
        const content = fenceInner(block).trim();
        if (/^\\begin\{/.test(content)) lines.push(content);
        else if (/(\\label\{|\\tag\{)/.test(content)) {
          lines.push("\\begin{equation}", content, "\\end{equation}");
        } else {
          lines.push("\\[", content, "\\]");
        }
        continue;
      }
      const code = fenceInner(block);
      if (lang) lines.push(`% language: ${lang}`);
      lines.push("\\begin{Verbatim}[breaklines=true,fontsize=\\small]");
      lines.push(code);
      lines.push("\\end{Verbatim}");
      continue;
    }
    if (block.type === "math") {
      const content = fenceInner(block).trim();
      if (/^\\begin\{/.test(content)) {
        lines.push(content);
      } else if (/(\\label\{|\\tag\{)/.test(content)) {
        lines.push("\\begin{equation}");
        lines.push(content);
        lines.push("\\end{equation}");
      } else {
        lines.push("\\[");
        lines.push(content);
        lines.push("\\]");
      }
      continue;
    }
    if (block.type === "table") {
      lines.push(renderTableTex(block, context));
      continue;
    }
    if (block.type === "html") {
      const text = block.source.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
      if (text) lines.push(escapeTex(text));
      continue;
    }
    lines.push(renderBlockInline(block, context));
  }
  closeAllLists();
  lines.push("\\end{document}");
  return `${lines.join("\n")}\n`;
}

export function latexPdfCommand(
  filename: string,
  engine: "xelatex" | "lualatex" | "pdflatex" = "xelatex",
): string[] {
  return [engine, "-interaction=nonstopmode", "-halt-on-error", filename];
}
