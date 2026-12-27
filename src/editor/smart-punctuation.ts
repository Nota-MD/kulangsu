import type { DocumentModel } from "../model/types.ts";
import { isRawBlockType } from "../model/block-types.ts";
import { replaceBlockSource, type CommandOutcome } from "./block-commands.ts";

export type SmartQuoteStyle = "curly" | "straight";
export type SmartDashStyle = "en-em" | "em";

export interface SmartOptions {
  quotes: boolean;
  dashes: boolean;
  doubleQuoteStyle?: SmartQuoteStyle;
  singleQuoteStyle?: SmartQuoteStyle;
  dashStyle?: SmartDashStyle;
}

interface Replacement {
  deleteBefore: number;
  text: string;
}

function isOpeningContext(before: string): boolean {
  if (before.length === 0) return true;
  const previous = before[before.length - 1]!;
  return /[\s([{<\u2014\u2013\u201c\u2018]/u.test(previous);
}

function replacementFor(
  source: string,
  offset: number,
  key: string,
  options: SmartOptions,
): Replacement | null {
  if (key.length !== 1) return null;
  const before = source.slice(0, offset);
  if (before.endsWith("\\")) return null;
  if (options.dashes && key === "-") {
    if ((options.dashStyle ?? "en-em") === "em") {
      if (before.endsWith("-") || before.endsWith("\u2013")) {
        return { deleteBefore: 1, text: "\u2014" };
      }
    } else {
      if (before.endsWith("--")) return { deleteBefore: 2, text: "\u2014" };
      if (before.endsWith("-")) return { deleteBefore: 1, text: "\u2013" };
      if (before.endsWith("\u2013")) return { deleteBefore: 1, text: "\u2014" };
    }
  }
  if (options.dashes && key === "." && before.endsWith("..")) {
    return { deleteBefore: 2, text: "\u2026" };
  }
  if (options.quotes && key === '"') {
    if ((options.doubleQuoteStyle ?? "curly") === "straight") return null;
    return {
      deleteBefore: 0,
      text: isOpeningContext(before) ? "\u201c" : "\u201d",
    };
  }
  if (options.quotes && key === "'") {
    if ((options.singleQuoteStyle ?? "curly") === "straight") return null;
    return {
      deleteBefore: 0,
      text: isOpeningContext(before) ? "\u2018" : "\u2019",
    };
  }
  return null;
}

export function smartPunctuationOutcome(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  key: string,
  options: SmartOptions,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || isRawBlockType(block.type)) return null;
  const at = Math.max(0, Math.min(block.source.length, offset));
  const replacement = replacementFor(block.source, at, key, options);
  if (!replacement) return null;
  const start = Math.max(0, at - replacement.deleteBefore);
  const nextSource =
    block.source.slice(0, start) + replacement.text + block.source.slice(at);
  const caret = start + replacement.text.length;
  return replaceBlockSource(doc, blockId, nextSource, caret);
}
