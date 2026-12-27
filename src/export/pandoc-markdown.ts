import { parseDocument } from "../parse/block-parser.ts";
import { serializeDocument } from "../model/document.ts";
import { fenceEnd, fenceStart } from "../model/markers.ts";
import { diagramKind } from "../model/block-types.ts";
import { hasBlockPrefix, splitBlockLines } from "../model/prefix.ts";
import { EMOJI } from "../parse/emoji.ts";
import {
  alertCustomTitle, alertKind, alertLabel,
} from "../parse/reference.ts";
import type { BlockNode } from "../model/types.ts";

export interface PandocPreprocessOptions {
  alerts?: boolean;
  toc?: boolean;
  rowHeaders?: boolean;
  emoji?: boolean;
  htmlImages?: boolean;
  kbd?: boolean;
  codeBlockMath?: boolean;
  diagrams?: "keep" | "text" | "omit";
  diagramResolver?: (kind: string, source: string) => string | null;
}

export interface PreparedPandocMarkdown {
  markdown: string;
  tocRequested: boolean;
}

function decodeAttr(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function htmlImageToMarkdown(tag: string): string | null {
  const attrs: Record<string, string> = {};
  const body = tag.replace(/^<img\b/i, "").replace(/\/?>\s*$/i, "");
  const attrPattern = /([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const match of body.matchAll(attrPattern)) {
    const name = (match[1] ?? "").toLowerCase();
    attrs[name] = decodeAttr(match[2] ?? match[3] ?? match[4] ?? "");
  }
  const src = attrs.src ?? "";
  if (!src) return null;
  const alt = (attrs.alt ?? "").replace(/[\[\]]/g, "");
  const title = attrs.title ? ` "${attrs.title.replace(/"/g, '\\"')}"` : "";
  return `![${alt}](${src}${title})`;
}

function transformInlineText(text: string, options: PandocPreprocessOptions): string {
  let output = "";
  let index = 0;
  let buffer = "";
  const flush = (): void => {
    if (!buffer) return;
    let value = buffer;
    if (options.kbd !== false) {
      value = value.replace(/<kbd>([\s\S]*?)<\/kbd>/gi, "`$1`");
    }
    if (options.htmlImages !== false) {
      value = value.replace(/<img\b[^>]*\/?>/gi, (tag) =>
        htmlImageToMarkdown(tag) ?? tag,
      );
    }
    value = value.replace(/<u>([\s\S]*?)<\/u>/gi, "[$1]{.underline}");
    if (options.emoji !== false) {
      value = value.replace(/:([a-z0-9_+-]+):/gi, (match, name: string) => {
        const emoji = EMOJI[name.toLowerCase()] ?? EMOJI[name];
        return emoji ?? match;
      });
    }
    output += value;
    buffer = "";
  };
  while (index < text.length) {
    const char = text[index]!;
    if (char === "`") {
      flush();
      let run = 0;
      while (text[index + run] === "`") run += 1;
      const close = text.indexOf("`".repeat(run), index + run);
      if (close < 0) {
        output += text.slice(index);
        return output;
      }
      output += text.slice(index, close + run);
      index = close + run;
      continue;
    }
    if (char === "$" && text[index + 1] === "$") {
      flush();
      const close = text.indexOf("$$", index + 2);
      if (close < 0) {
        output += text.slice(index);
        return output;
      }
      output += text.slice(index, close + 2);
      index = close + 2;
      continue;
    }
    if (char === "$") {
      const close = text.indexOf("$", index + 1);
      if (close > 0) {
        flush();
        output += text.slice(index, close + 1);
        index = close + 1;
        continue;
      }
    }
    buffer += char;
    index += 1;
  }
  flush();
  return output;
}

function fenceInnerLines(block: BlockNode): string[] {
  const layout = splitBlockLines(block.source, block.attrs);
  const lines = layout.lines;
  const open = fenceStart(lines[0] ?? "");
  if (!open || lines.length < 2) return lines.slice(1);
  const closed = fenceEnd(lines[lines.length - 1] ?? "", open);
  return lines.slice(1, closed ? -1 : undefined);
}

function diagramReplacement(
  block: BlockNode,
  kind: string,
  options: PandocPreprocessOptions,
): string | null {
  const inner = fenceInnerLines(block).join("\n");
  if (options.diagramResolver) {
    const path = options.diagramResolver(kind, inner);
    if (path) {
      const label = kind === "mermaid" ? "Mermaid diagram" : `${kind} diagram`;
      return `![${label}](${path})`;
    }
  }
  const mode = options.diagrams ?? "keep";
  if (mode === "omit") return "";
  if (mode === "text") {
    const layout = splitBlockLines(block.source, block.attrs);
    const prefix = layout.prefixes[0] ?? "";
    const opener = layout.lines[0] ?? "";
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(opener);
    if (fenceMatch) {
      const rest = opener.slice(fenceMatch[0].length).replace(/^\S+/, "");
      layout.rawLines[0] = `${prefix}${fenceMatch[1]}text${rest}`;
      return layout.rawLines.join("\n");
    }
  }
  return null;
}

function mathFenceReplacement(block: BlockNode): string | null {
  if (hasBlockPrefix(block.attrs)) {
    const layout = splitBlockLines(block.source, block.attrs);
    const prefix = layout.prefixes[0] ?? "";
    const inner = fenceInnerLines(block);
    return [
      `${prefix}$$`,
      ...inner.map((line) => `${prefix}${line}`),
      `${prefix}$$`,
    ].join("\n");
  }
  return `$$\n${fenceInnerLines(block).join("\n")}\n$$`;
}

export function preparePandocMarkdown(
  markdown: string,
  options: PandocPreprocessOptions = {},
): PreparedPandocMarkdown {
  if (markdown === "") return { markdown: "", tocRequested: false };
  const doc = parseDocument(markdown);
  const blocks: BlockNode[] = [];
  let tocRequested = false;
  for (const block of doc.blocks) {
    if (block.type === "quote" && options.alerts !== false) {
      const kind = alertKind(block.source);
      if (kind) {
        const title = alertCustomTitle(block.source) || alertLabel(kind);
        blocks.push({ ...block, attrs: { ...block.attrs }, source: `> **${title}**` });
        continue;
      }
    }
    if (block.type === "paragraph" && options.rowHeaders !== false) {
      const trimmed = block.source.trim();
      if (trimmed === "{% rowheaders %}" || trimmed === "{% endrowheaders %}") {
        continue;
      }
    }
    if (block.type === "toc" && options.toc !== false) {
      tocRequested = true;
      continue;
    }
    if (block.type === "math") {
      const layout = splitBlockLines(block.source, block.attrs);
      if (fenceStart(layout.lines[0] ?? "") && options.codeBlockMath !== false) {
        const replacement = mathFenceReplacement(block);
        if (replacement !== null) {
          blocks.push({ ...block, attrs: { ...block.attrs }, source: replacement });
          continue;
        }
      }
    }
    if (block.type === "code") {
      const kind = diagramKind(block);
      if (kind) {
        const replacement = diagramReplacement(block, kind, options);
        if (replacement !== null) {
          if (replacement) {
            blocks.push({
              ...block, attrs: { ...block.attrs }, type: "paragraph", source: replacement,
            });
          }
          continue;
        }
      }
      const lang = String(block.attrs.lang ?? "").toLowerCase();
      if (
        options.codeBlockMath !== false &&
        (lang === "math" || lang === "latex" || lang === "tex")
      ) {
        const replacement = mathFenceReplacement(block);
        if (replacement !== null) {
          blocks.push({ ...block, attrs: { ...block.attrs }, type: "math", source: replacement });
          continue;
        }
      }
    }
    if (
      block.type === "code" || block.type === "math" ||
      block.type === "frontMatter" || block.type === "html" ||
      block.type === "linkDef" || block.type === "toc"
    ) {
      blocks.push(block);
      continue;
    }
    blocks.push({
      ...block,
      attrs: { ...block.attrs },
      source: transformInlineText(block.source, options),
    });
  }
  return {
    markdown: serializeDocument({ blocks }),
    tocRequested,
  };
}
