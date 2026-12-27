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

import { latexMathToTypst } from "./latex-math-typst.ts";

export interface TypstExportOptions {
  paper?: string;
  margin?: string;
  fontSize?: string;
  font?: string | string[];
  cjk?: boolean;
  numberSections?: boolean;
  toc?: boolean;
  title?: string;
  author?: string;
  preamble?: string;
  imageBaseDir?: string;
  imageResolver?: (src: string) => string;
  imageMaxWidth?: string;
  preserveLineBreaks?: boolean;
}

function typstString(value: string): string {
  return JSON.stringify(value);
}
function escapeTypst(text: string): string {
  return text.replace(/[\\#$*_`<>@/\[\]~]/g, (char) => `\\${char}`);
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
    return block.source;
  }
  const first = lines[0] ?? "";
  const marker = /^ {0,3}(`{3,}|~{3,})/.exec(first)?.[1];
  if (!marker || lines.length < 2) return lines.slice(1).join("\n");
  const closing = new RegExp(`^ {0,3}${marker[0]}{${marker.length},}\\s*$`);
  const closed = closing.test(lines[lines.length - 1]!);
  return lines.slice(1, closed ? -1 : undefined).join("\n");
}

interface TypstContext {
  options: TypstExportOptions;
  footnotes: Map<string, string>;
  labels: Map<string, string>;
  usedLabels: Set<string>;
}

function safeLabel(raw: string, prefix: string, used: Set<string>): string {
  const base = raw.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") ||
    prefix;
  let label = base;
  let counter = 1;
  while (used.has(label)) {
    label = `${base}-${counter}`;
    counter += 1;
  }
  used.add(label);
  return label;
}

function inlineTypst(
  source: string,
  tokens: InlineToken[],
  context: TypstContext,
  renderRecursive: (source: string, tokens: InlineToken[]) => string,
): string {
  let output = "";
  for (const token of tokens) {
    if (token.type === "text") output += escapeTypst(token.raw);
    else if (token.type === "escape") output += escapeTypst(token.raw.slice(1));
    else if (token.type === "entity") {
      output += escapeTypst(token.attrs.entity ?? token.raw);
    } else if (token.type === "code") {
      const start = token.attrs.contentStart ?? token.start;
      const end = token.attrs.contentEnd ?? token.end;
      output += `#raw(${typstString(source.slice(start, end))})`;
    } else if (token.type === "strong" || token.type === "em" || token.type === "strike" ||
      token.type === "highlight" || token.type === "subscript" || token.type === "superscript") {
      const inner = token.children ? renderRecursive(source, token.children) : "";
      if (token.type === "strong") output += `*${inner}*`;
      else if (token.type === "em") output += `_${inner}_`;
      else if (token.type === "strike") output += `#strike[${inner}]`;
      else if (token.type === "highlight") output += `#highlight[${inner}]`;
      else if (token.type === "subscript") output += `#sub[${inner}]`;
      else output += `#super[${inner}]`;
    } else if (token.type === "link") {
      const href = token.attrs.href ?? "";
      const labelStart = token.attrs.labelStart ?? token.start + 1;
      const labelEnd = token.attrs.labelEnd ?? token.end;
      const label = token.children
        ? renderRecursive(source, token.children)
        : escapeTypst(source.slice(labelStart, labelEnd));
      if (href.startsWith("#")) {
        let slug = href.slice(1);
        try {
          slug = decodeURIComponent(slug);
        } catch {
          slug = href.slice(1);
        }
        const labelName = context.labels.get(slug);
        output += labelName ? `@${labelName}` : `#link(${typstString(href)})[${label}]`;
      } else {
        output += `#link(${typstString(href)})[${label}]`;
      }
    } else if (token.type === "autolink") {
      const href = token.attrs.href ?? token.raw;
      output += `#link(${typstString(href)})`;
    } else if (token.type === "image") {
      const rawSrc = token.attrs.src ?? "";
      const resolved = context.options.imageResolver
        ? context.options.imageResolver(rawSrc)
        : rawSrc;
      const base = context.options.imageBaseDir
        ? `${context.options.imageBaseDir.replace(/\/+$/, "")}/${rawSrc.replace(/^\/+/, "")}`
        : resolved;
      output += `#image(${typstString(base)}`;
      if (token.attrs.alt) output += `, alt: ${typstString(token.attrs.alt)}`;
      output += ")";
    } else if (token.type === "inlineMath") {
      const start = token.attrs.contentStart ?? token.start;
      const end = token.attrs.contentEnd ?? token.end;
      output += `$${latexMathToTypst(source.slice(start, end))}$`;
    } else if (token.type === "hardBreak") {
      output += "#linebreak()\n";
    } else if (token.type === "softBreak") {
      output += context.options.preserveLineBreaks ? "#linebreak()\n" : " ";
    } else if (token.type === "emoji") {
      output += escapeTypst(token.attrs.emoji ?? "");
    } else if (token.type === "footnoteRef") {
      const label = token.attrs.label ?? "";
      const body = context.footnotes.get(label);
      if (body !== undefined) {
        const nested = lexInline(body);
        output += `#footnote[${renderRecursive(body, nested)}]`;
      } else {
        output += escapeTypst(label);
      }
    } else if (token.type === "html") {
      output += escapeTypst(token.raw.replace(/<[^>]*>/g, " "));
    } else if (token.children) {
      output += renderRecursive(source, token.children);
    } else {
      output += escapeTypst(token.raw);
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

function blockInline(block: BlockNode, context: TypstContext): string {
  const source = cleanBlockSource(block);
  const range = blockContentRange(block);
  const tokens = source === block.source
    ? lexInline(source, range.contentStart, range.contentEnd)
    : lexInline(source);
  const renderRecursive = (innerSource: string, items: InlineToken[]): string =>
    inlineTypst(innerSource, items, context, renderRecursive);
  return inlineTypst(source, tokens, context, renderRecursive);
}

function singleImage(block: BlockNode): InlineToken | null {
  if (block.type !== "paragraph") return null;
  const source = cleanBlockSource(block);
  const range = blockContentRange(block);
  const tokens = (source === block.source
    ? lexInline(source, range.contentStart, range.contentEnd)
    : lexInline(source))
    .filter((token) => !(token.type === "text" && token.raw.trim() === ""));
  return tokens.length === 1 && tokens[0]!.type === "image" ? tokens[0]! : null;
}

function renderTableTypst(block: BlockNode, context: TypstContext): string {
  const model = parseTableBlockForAttrs(block.source, block.attrs);
  if (!model) return blockInline(block, context);
  const align = model.align
    .map((value) => (value === "center" ? "center" : value === "right" ? "right" : "left"))
    .join(", ");
  const cell = (start: number, end: number, header: boolean): string => {
    const text = block.source.slice(start, end);
    const tokens = lexInline(text);
    const renderRecursive = (source: string, items: InlineToken[]): string =>
      inlineTypst(source, items, context, renderRecursive);
    const rendered = inlineTypst(text, tokens, context, renderRecursive);
    return header ? `[*${rendered}*]` : `[${rendered}]`;
  };
  const header = model.header.cells.map((span) => cell(span.start, span.end, true)).join(", ");
  const rows = model.body.map((row) =>
    row.cells.map((span) => cell(span.start, span.end, false)).join(", "),
  );
  return [
    "#table(",
    `  columns: ${model.columns},`,
    `  align: (${align}),`,
    `  table.header(${header}),`,
    ...rows.map((row) => `  ${row},`),
    ")",
  ].join("\n");
}

function displayMathTypst(content: string): string[] {
  const labels: string[] = [];
  const tags: string[] = [];
  let clean = content.replace(/\\label\{([^}]+)\}/g, (_match, label: string) => {
    labels.push(label);
    return "";
  });
  clean = clean.replace(/\\tag\*?\{([^}]+)\}/g, (_match, tag: string) => {
    tags.push(tag);
    return "";
  });
  const env = /^\s*\\begin\{(align\*?|gather\*?|equation\*?|multline\*?|split)\}([\s\S]*)\\end\{\1\}\s*$/.exec(clean);
  if (env) {
    const name = env[1]!;
    const body = env[2]!;
    if (/^(equation|multline)/.test(name)) {
      const converted = latexMathToTypst(body);
      return [`$ ${converted} $${labels.length ? ` <${labels[0]}>` : ""}${tags.length ? ` #align(right)[(${escapeTypst(tags[0]!)})]` : ""}`];
    }
    return body.split(/\\\\/).map((row, index) => {
      const converted = latexMathToTypst(row.replace(/&/g, ""));
      const label = index === 0 && labels[0] ? ` <${labels[0]}>` : "";
      const tag = index === 0 && tags[0]
        ? ` #align(right)[(${escapeTypst(tags[0]!)})]`
        : "";
      return `$ ${converted} $${label}${tag}`;
    });
  }
  const converted = latexMathToTypst(clean);
  return [`$ ${converted} $${labels.length ? ` <${labels[0]}>` : ""}${tags.length ? ` #align(right)[(${escapeTypst(tags[0]!)})]` : ""}`];
}

function hasCjk(text: string): boolean {
  return /[\u3400-\u9fff\uf900-\ufaff]/u.test(text);
}

export function exportTypst(
  markdown: string,
  options: TypstExportOptions = {},
): string {
  const doc = parseDocument(markdown);
  const vars = parseFrontMatter(doc.blocks);
  const profile = documentProfileFromBlocks(doc.blocks);
  const cjk = options.cjk ?? hasCjk(markdown);
  const entries = outlineEntries(doc.blocks);
  const labels = new Map<string, string>();
  const usedLabels = new Set<string>();
  const blockLabels = new Map<string, string>();
  for (const entry of entries) {
    const label = safeLabel(entry.slug, "sec", usedLabels);
    labels.set(entry.slug, label);
    blockLabels.set(entry.blockId, label);
  }
  const footnotes = new Map<string, string>();
  for (const [label, definition] of collectFootnoteDefinitions(doc.blocks)) {
    footnotes.set(label, definition.body);
  }
  const context: TypstContext = { options, footnotes, labels, usedLabels };
  const title = options.title || profile.title || vars.title || "";
  const author = options.author || vars.author || "";
  const lines: string[] = [];
  if (title || author) {
    const documentArgs = [];
    if (title) documentArgs.push(`title: ${typstString(title)}`);
    if (author) documentArgs.push(`author: (${typstString(author)},)`);
    lines.push(`#set document(${documentArgs.join(", ")})`);
  }
  lines.push(`#set page(paper: ${typstString(options.paper ?? "a4")}, margin: ${options.margin ?? "2.5cm"})`);
  const textArgs = [`size: ${options.fontSize ?? "12pt"}`];
  if (cjk) textArgs.push('lang: "zh"');
  const font = options.font;
  if (font) {
    const fonts = Array.isArray(font) ? font : [font];
    textArgs.push(`font: (${fonts.map((item) => typstString(item)).join(", ")})`);
  }
  lines.push(`#set text(${textArgs.join(", ")})`);
  if (options.numberSections) lines.push('#set heading(numbering: "1.1.1")');
  if (options.preamble) lines.push(options.preamble);
  if (title) {
    lines.push(`#align(center)[#text(size: 20pt, weight: "bold")[${escapeTypst(title)}]]`);
  }
  if (author) lines.push(`#align(center)[${escapeTypst(author)}]`);
  const hasTocBlock = doc.blocks.some((block) => block.type === "toc");
  if (options.toc || hasTocBlock) lines.push("#outline()");
  const listStack: Array<{ indent: number; ordered: boolean }> = [];
  for (const block of doc.blocks) {
    if (block.type === "listItem") {
      const info = listInfoForBlock(block.source);
      const indent = info?.indent ?? 0;
      const ordered = info?.ordered ?? false;
      while (listStack.length > 0 && listStack[listStack.length - 1]!.indent > indent) {
        listStack.pop();
      }
      const top = listStack[listStack.length - 1];
      if (!top || top.indent < indent) listStack.push({ indent, ordered });
      else if (top.ordered !== ordered) top.ordered = ordered;
      const level = Math.max(0, listStack.length - 1);
      const marker = ordered ? "+" : "-";
      const task = info?.task ? (info.checked ? "\\[x\\] " : "\\[ \\] ") : "";
      lines.push(`${"  ".repeat(level)}${marker} ${task}${blockInline(block, context)}`);
      continue;
    }
    if (typeof block.attrs.listHostId === "string" && listStack.length > 0) {
      const indent = "  ".repeat(listStack.length);
      if (block.type === "blank") continue;
      if (block.type === "paragraph") {
        lines.push(`${indent}${blockInline(block, context)}`);
        continue;
      }
      if (block.type === "code") {
        const code = fenceInner(block);
        const lang = String(block.attrs.lang ?? "");
        if (["math", "latex", "tex"].includes(lang.trim().toLowerCase())) {
          for (const line of displayMathTypst(code)) lines.push(`${indent}${line}`);
          continue;
        }
        const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
        const fence = "`".repeat(Math.max(3, longest + 1));
        lines.push(`${indent}${fence}${lang}`);
        for (const line of code.split("\n")) lines.push(`${indent}${line}`);
        lines.push(`${indent}${fence}`);
        continue;
      }
      if (block.type === "math") {
        for (const line of displayMathTypst(fenceInner(block))) lines.push(`${indent}${line}`);
        continue;
      }
      if (block.type === "table") {
        for (const line of renderTableTypst(block, context).split("\n")) lines.push(`${indent}${line}`);
        continue;
      }
    }
    listStack.length = 0;
    if (block.type === "blank" || block.type === "frontMatter" ||
      block.type === "footnoteDef" || block.type === "linkDef") {
      continue;
    }
    if (block.type === "heading") {
      const level = Math.max(1, Math.min(6, Number(block.attrs.level ?? 1)));
      const label = blockLabels.get(block.id);
      const heading = `${"=".repeat(level)} ${blockInline(block, context)}${label ? ` <${label}>` : ""}`;
      lines.push(heading);
      continue;
    }
    if (block.type === "toc") {
      if (!options.toc) lines.push("#outline()");
      continue;
    }
    if (block.type === "hr") {
      lines.push("#line(length: 100%)");
      continue;
    }
    if (block.type === "paragraph") {
      const image = singleImage(block);
      if (image) {
        const rendered = inlineTypst(cleanBlockSource(block), [image], context, (source, items) => {
          const recursive = (innerSource: string, inner: InlineToken[]): string =>
            inlineTypst(innerSource, inner, context, recursive);
          return inlineTypst(source, items, context, recursive);
        });
        const limited = options.imageMaxWidth
          ? rendered.replace(/#image\(([^)]*)\)/, `#image($1, width: ${options.imageMaxWidth})`)
          : rendered;
        lines.push(`#align(center)[${limited}]`);
      } else {
        lines.push(blockInline(block, context));
      }
      continue;
    }
    if (block.type === "quote") {
      const kind = alertKind(block.source);
      const content = blockInline(block, context);
      if (kind) {
        lines.push("#block(fill: luma(240), inset: 10pt, radius: 4pt)[");
        const title = alertCustomTitle(block.source) || kind.toUpperCase();
        lines.push(`  *${escapeTypst(title)}:* ${content}`);
        lines.push("]");
      } else {
        lines.push("#quote(block: true)[");
        lines.push(content);
        lines.push("]");
      }
      continue;
    }
    if (block.type === "code") {
      const code = fenceInner(block);
      const lang = String(block.attrs.lang ?? "");
      if (["math", "latex", "tex"].includes(lang.trim().toLowerCase())) {
        for (const line of displayMathTypst(code)) lines.push(line);
        continue;
      }
      const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
      const fence = "`".repeat(Math.max(3, longest + 1));
      lines.push(`${fence}${lang}`);
      lines.push(code);
      lines.push(fence);
      continue;
    }
    if (block.type === "math") {
      for (const line of displayMathTypst(fenceInner(block))) lines.push(line);
      continue;
    }
    if (block.type === "table") {
      lines.push(renderTableTypst(block, context));
      continue;
    }
    if (block.type === "html") {
      const text = block.source.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
      if (text) lines.push(escapeTypst(text));
      continue;
    }
    lines.push(blockInline(block, context));
  }
  return `${lines.join("\n")}\n`;
}

export function typstPdfCommand(input: string, output?: string): string[] {
  return output ? ["typst", "compile", input, output] : ["typst", "compile", input];
}
