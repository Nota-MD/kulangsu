import { cloneDocument } from "../model/document.ts";
import type { DocumentModel } from "../model/types.ts";
import { markdownFeatures } from "../parse/features.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import type { CommandOutcome } from "./block-commands.ts";

export type AutoPairMode = "prose" | "code" | "raw";

export interface AutoPairOptions {
  autoPair: boolean;
  mode: AutoPairMode;
}

export type AutoPairPlan =
  | { kind: "none" }
  | { kind: "skip"; advance: number }
  | { kind: "pair"; close: string };

const NONE: AutoPairPlan = { kind: "none" };

const BRACKET_PAIRS: Record<string, string> = {
  "(": ")", "[": "]", "{": "}",
};
const CLOSE_TO_OPEN: Record<string, string> = {
  ")": "(", "]": "[", "}": "{",
};
const SYMBOL_PAIRS: Record<string, string> = {
  "*": "*", _: "_", "`": "`", $: "$",
};
const WRAP_SYMBOLS = new Set(["*", "_", "`", "$", "~", "=", "^"]);
const CODE_PAIRS = new Set(["(", ")", "[", "]", "{", "}", '"', "'"]);
const QUOTES = new Set(['"', "'"]);
const CLOSING_KEYS = new Set([")", "]", "}", "*", "_", "`", "$"]);
const SMART_QUOTES: Record<string, string> = {
  "\u201c": "\u201d",
  "\u2018": "\u2019",
};

function isWordChar(char: string | undefined): boolean {
  return !!char && /[\p{L}\p{N}_]/u.test(char);
}

function isQuoteCloser(key: string, char: string | undefined): boolean {
  return !!char && (char === key || SMART_QUOTES[key] === char);
}

function tokenAt(source: string, offset: number): InlineToken | null {
  const tokens = lexInline(source);
  for (const token of tokens) {
    if (token.start > offset) break;
    if (offset < token.start || offset > token.end) continue;
    if (token.type === "code" || token.type === "inlineMath") {
      const start = token.attrs.contentStart ?? token.start;
      const end = token.attrs.contentEnd ?? token.end;
      if (offset >= start && offset <= end) return token;
    }
  }
  return null;
}

function countUnescaped(text: string, key: string): number {
  if (key === "_") {
    text = text.replace(/([A-Za-z])_([A-Za-z])/g, "$1$2");
  }
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "\\") {
      index += 1;
      continue;
    }
    if (text[index] === key) count += 1;
  }
  return count;
}

function quoteBalanced(prefix: string, key: string): boolean {
  let count = 0;
  for (let index = 0; index < prefix.length; index += 1) {
    const char = prefix[index]!;
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (key === '"' && (char === '"' || char === "\u201c" || char === "\u201d")) {
      count += 1;
    } else if (key === "'" && (char === "'" || char === "\u2018" || char === "\u2019")) {
      if (char === "'" && isWordChar(prefix[index - 1]) && isWordChar(prefix[index + 1])) {
        continue;
      }
      count += 1;
    }
  }
  return count % 2 === 1;
}

function pairForBracket(source: string, offset: number, key: string): string | undefined {
  const close = BRACKET_PAIRS[key];
  if (!close) return undefined;
  const previous = source[offset - 1];
  if (previous === "\\") return undefined;
  const next = source[offset];
  if (next !== undefined && /^[^\[\]{}()"'\s`>$]/.test(next)) return undefined;
  return close;
}

function quoteCanPair(source: string, offset: number, key: string): boolean {
  const previous = source[offset - 1];
  const next = source[offset];
  if (previous === key || previous === "\\") return false;
  if (isWordChar(previous) || isWordChar(next)) return false;
  if (previous && /^[.?,!:~)\]]/.test(previous)) {
    if (!(previous === "." && source.slice(0, offset).endsWith("..."))) return false;
  }
  return !quoteBalanced(source.slice(0, offset), key);
}

function symbolCanPair(source: string, offset: number, key: string): boolean {
  if (key === "$" && !markdownFeatures().inlineMath) return false;
  const previous = source[offset - 1] ?? "";
  const next = source[offset] ?? "";
  if (previous === "\\") return false;
  if (markdownFeatures().inlineMath && previous === "$" && /[*`^_~=]/.test(key)) {
    return false;
  }
  const token = tokenAt(source, offset);
  if (token) {
    if (token.type === "code" && key !== "`") return false;
    if (token.type === "inlineMath" && key !== "$") return false;
  }
  if (key === "`") {
    const lineStart = source.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
    const prefix = source.slice(lineStart, offset);
    if (/^`*$/.test(prefix.trim())) return false;
  }
  const prefix = source.slice(0, offset);
  if (countUnescaped(prefix, key) % 2 === 1) return false;
  const previousSpace = previous.trim().length === 0;
  if (previousSpace && !/^[^\s\>\)\]}'";:.,?!~*\/&#=_+-]/.test(next)) {
    return true;
  }
  return 1 < (previous + "a").trim().split(/\b/).length;
}

function prosePlan(
  source: string,
  offset: number,
  key: string,
): AutoPairPlan {
  if (CLOSING_KEYS.has(key) || QUOTES.has(key)) {
    if (source[offset] === key) return { kind: "skip", advance: 1 };
  }
  if (QUOTES.has(key)) {
    if (source.length === 0) return { kind: "pair", close: key };
    if (isQuoteCloser(key, source[offset])) return { kind: "skip", advance: 1 };
    return quoteCanPair(source, offset, key)
      ? { kind: "pair", close: key }
      : NONE;
  }
  if (BRACKET_PAIRS[key]) {
    const close = pairForBracket(source, offset, key);
    return close ? { kind: "pair", close } : NONE;
  }
  if (SYMBOL_PAIRS[key]) {
    if (!symbolCanPair(source, offset, key)) return NONE;
    return { kind: "pair", close: SYMBOL_PAIRS[key]! };
  }
  return NONE;
}

function codePlan(source: string, offset: number, key: string): AutoPairPlan {
  if (CODESKIP.has(key) && source[offset] === key) {
    return { kind: "skip", advance: 1 };
  }
  if (BRACKET_PAIRS[key]) {
    return { kind: "pair", close: BRACKET_PAIRS[key]! };
  }
  if (QUOTES.has(key)) {
    if (source[offset] === key) return { kind: "skip", advance: 1 };
    return { kind: "pair", close: key };
  }
  return NONE;
}

const CODESKIP = new Set([")", "]", "}", '"', "'", "*", "_", "`", "$"]);

export function autoPairTypingPlan(
  source: string,
  offset: number,
  key: string,
  options: AutoPairOptions,
): AutoPairPlan {
  if (!options.autoPair || key.length !== 1) return NONE;
  if (options.mode === "raw") {
    if (CLOSING_KEYS.has(key) && source[offset] === key) {
      return { kind: "skip", advance: 1 };
    }
    return NONE;
  }
  if (options.mode === "code") return codePlan(source, offset, key);
  return prosePlan(source, offset, key);
}

export function autoPairWrapClose(key: string, mode: AutoPairMode): string | undefined {
  if (mode === "raw") return undefined;
  if (mode === "code") {
    if (CODE_PAIRS.has(key) && !CLOSE_TO_OPEN[key]) {
      return QUOTES.has(key) ? key : BRACKET_PAIRS[key];
    }
    return WRAP_SYMBOLS.has(key) ? key : undefined;
  }
  if (BRACKET_PAIRS[key]) return BRACKET_PAIRS[key];
  if (QUOTES.has(key)) return key;
  if (SYMBOL_PAIRS[key]) return SYMBOL_PAIRS[key];
  if (WRAP_SYMBOLS.has(key)) return key;
  return undefined;
}

function pairRemovalClose(
  open: string,
  mode: AutoPairMode,
): string | undefined {
  if (BRACKET_PAIRS[open]) return BRACKET_PAIRS[open];
  if (QUOTES.has(open)) return open;
  if (SMART_QUOTES[open]) return SMART_QUOTES[open];
  if (mode === "prose" && SYMBOL_PAIRS[open]) return SYMBOL_PAIRS[open];
  return undefined;
}

export function autoPairBackspaceOutcome(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  options: AutoPairOptions,
): CommandOutcome | null {
  if (!options.autoPair || options.mode === "raw") return null;
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const at = Math.max(0, Math.min(block.source.length, offset));
  if (at <= 0 || at >= block.source.length) return null;
  const open = block.source[at - 1]!;
  const close = block.source[at]!;
  if (pairRemovalClose(open, options.mode) !== close) return null;
  if (at >= 2 && block.source[at - 2] === "\\") return null;
  const next = cloneDocument(doc);
  const target = next.blocks.find((item) => item.id === blockId)!;
  target.source = `${block.source.slice(0, at - 1)}${block.source.slice(at + 1)}`;
  return {
    doc: next,
    selection: { blockId, anchor: at - 1, head: at - 1 },
  };
}
