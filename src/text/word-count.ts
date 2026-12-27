import { parseDocument } from "../parse/block-parser.ts";
import { blockContentRange } from "../model/markers.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import { fenceContentRange } from "../editor/code-commands.ts";
import type { BlockNode } from "../model/types.ts";

export interface WordCountOptions {
  readingSpeed?: number;
}

export interface WordCountStats {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  lines: number;
  readingTimeMinutes: number;
}

function flattenTokens(source: string, tokens: InlineToken[]): string {
  let output = "";
  for (const token of tokens) {
    if (token.type === "text") output += token.raw;
    else if (token.type === "escape") output += token.raw.slice(1);
    else if (token.type === "code") {
      const start = token.attrs.contentStart ?? token.start;
      const end = token.attrs.contentEnd ?? token.end;
      output += source.slice(start, end);
    } else if (token.type === "link") {
      if (token.children) output += flattenTokens(source, token.children);
      else {
        const start = token.attrs.labelStart ?? token.start + 1;
        const end = token.attrs.labelEnd ?? token.end;
        output += source.slice(start, end);
      }
    } else if (token.type === "image") {
      output += token.attrs.alt ?? "";
    } else if (token.type === "entity") {
      output += token.attrs.entity ?? "";
    } else if (token.type === "autolink") {
      output += token.raw;
    } else if (token.type === "hardBreak" || token.type === "softBreak") {
      output += " ";
    } else if (token.type === "html") {
      output += token.raw.replace(/<[^>]*>/g, " ");
    } else if (token.type === "inlineMath") {
      const start = token.attrs.contentStart ?? token.start;
      const end = token.attrs.contentEnd ?? token.end;
      output += ` ${source.slice(start, end)} `;
    } else if (token.children) {
      output += flattenTokens(source, token.children);
    } else if (token.attrs.contentStart !== undefined) {
      output += source.slice(
        token.attrs.contentStart,
        token.attrs.contentEnd ?? token.end,
      );
    }
  }
  return output;
}

function rawBlockText(block: BlockNode): string {
  if (block.type === "code") {
    const range = fenceContentRange(block.source);
    return range ? block.source.slice(range.start, range.end) : block.source;
  }
  if (block.type === "math") {
    const lines = block.source.split("\n");
    if (lines.length >= 2 && lines[0]!.trim() === "$$") {
      const closed = lines[lines.length - 1]!.trim() === "$$";
      return lines.slice(1, closed ? -1 : undefined).join("\n");
    }
    return block.source;
  }
  if (block.type === "html") {
    return block.source.replace(/<[^>]*>/g, " ").replace(/&[a-z#0-9]+;/gi, " ");
  }
  if (block.type === "toc" || block.type === "hr" || block.type === "linkDef") {
    return "";
  }
  if (block.type === "table") {
    const cells: string[] = [];
    for (const line of block.source.split("\n")) {
      if (/^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)+\|?\s*$/.test(line)) continue;
      const stripped = line.replace(/^\s*\|/, "").replace(/\|\s*$/, "");
      for (const piece of stripped.split(/(?<!\\)\|/)) {
        const tokens = lexInline(piece);
        cells.push(flattenTokens(piece, tokens));
      }
    }
    return cells.join(" ");
  }
  const range = blockContentRange(block);
  const tokens = lexInline(block.source, range.contentStart, range.contentEnd);
  return flattenTokens(block.source, tokens);
}

function visibleText(markdown: string): string {
  const doc = parseDocument(markdown);
  const parts: string[] = [];
  for (const block of doc.blocks) {
    if (block.type === "frontMatter" || block.type === "blank") continue;
    const text = rawBlockText(block).replace(/\s+/g, " ").trim();
    if (text) parts.push(text);
  }
  return parts.join("\n");
}

export function countMarkdown(
  markdown: string,
  options: WordCountOptions = {},
): WordCountStats {
  const text = visibleText(markdown);
  const wordPattern =
    /[\p{Script=Han}]|[\p{L}\p{N}]+(?:['\u2019-][\p{L}\p{N}]+)*/gu;
  const words = (text.match(wordPattern) ?? []).length;
  const chars = Array.from(markdown);
  const readingSpeed = Math.max(1, options.readingSpeed ?? 275);
  return {
    words,
    characters: chars.length,
    charactersNoSpaces: chars.filter((char) => !/\s/.test(char)).length,
    lines: markdown === "" ? 0 : markdown.split("\n").length,
    readingTimeMinutes: words === 0 ? 0 : Math.ceil(words / readingSpeed),
  };
}
