import { cloneDocument, makeBlock } from "../model/document.ts";
import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { lexInline, type InlineToken } from "../parse/inline-lexer.ts";
import {
  ALERT_KINDS as CANONICAL_ALERT_KINDS,
  alertKind,
  normalizeAlertKind as resolveAlertKind,
} from "../parse/reference.ts";
import { parseTableBlockForAttrs } from "../parse/table.ts";
import { splitLinePrefix } from "../model/prefix.ts";
import type { BlockAttrs } from "../model/types.ts";
import {
  replaceBlockSource, type CommandOutcome,
} from "./block-commands.ts";

export const ALERT_KINDS = CANONICAL_ALERT_KINDS;

export type AlertKind = string;

export function normalizeAlertKind(value: unknown): AlertKind {
  const text = typeof value === "string" ? value.trim() : "";
  return resolveAlertKind(text) ?? "note";
}

function alertHeaderLine(kind: string): string {
  return `> [!${kind.toUpperCase()}]`;
}

function alertHeaderIndex(doc: DocumentModel, index: number): number {
  for (let cursor = index; cursor >= 0; cursor -= 1) {
    const block = doc.blocks[cursor]!;
    if (block.type !== "quote") return cursor === index ? -1 : -2;
    if (alertKind(block.source)) return cursor;
  }
  return -1;
}

function removeAlertGroup(doc: DocumentModel, headerIndex: number): DocumentModel {
  const next = cloneDocument(doc);
  next.blocks.splice(headerIndex, 1);
  if (next.blocks.length === 0) {
    next.blocks.push(makeBlock("paragraph", ""));
  }
  return next;
}

function changeAlertHeader(
  doc: DocumentModel,
  headerIndex: number,
  kind: AlertKind,
): DocumentModel {
  const next = cloneDocument(doc);
  const header = next.blocks[headerIndex]!;
  header.source = header.source.replace(
    /\[![A-Za-z]+\]/,
    `[!${kind.toUpperCase()}]`,
  );
  return next;
}

function quoteParagraphForAlert(
  content: string,
  kind: AlertKind,
  offset: number,
): { source: string; caret: number } {
  const header = alertHeaderLine(kind);
  const lines = content.split("\n");
  const clamped = Math.max(0, Math.min(content.length, offset));
  let position = 0;
  let caret = header.length + 1;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (clamped <= position + line.length) {
      caret += 2 + Math.min(clamped - position, line.length);
      break;
    }
    position += line.length + 1;
    caret += 2 + line.length + 1;
  }
  const quoted = lines.map((line) => `> ${line}`).join("\n");
  return { source: `${header}\n${quoted}`, caret };
}

export function toggleAlertBlock(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  kindValue: unknown,
): CommandOutcome | null {
  const kind = normalizeAlertKind(kindValue);
  const index = doc.blocks.findIndex((block) => block.id === blockId);
  if (index < 0) return null;
  const block = doc.blocks[index]!;
  if (block.type === "quote") {
    const headerIndex = alertHeaderIndex(doc, index);
    if (headerIndex >= 0) {
      const header = doc.blocks[headerIndex]!;
      const currentKind = alertKind(header.source);
      if (currentKind === kind) {
        const next = removeAlertGroup(doc, headerIndex);
        if (headerIndex === index) {
          const target = next.blocks[Math.min(index, next.blocks.length - 1)]!;
          return {
            doc: next,
            selection: { blockId: target.id, anchor: 0, head: 0 },
          };
        }
        return {
          doc: next,
          selection: { blockId, anchor: offset, head: offset },
        };
      }
      return {
        doc: changeAlertHeader(doc, headerIndex, kind),
        selection: { blockId, anchor: offset, head: offset },
      };
    }
    const header = alertHeaderLine(kind);
    const nextSource = `${header}\n${block.source}`;
    return replaceBlockSource(
      doc,
      blockId,
      nextSource,
      offset + header.length + 1,
    );
  }
  if (block.type !== "paragraph" && block.type !== "blank") return null;
  const quoted = quoteParagraphForAlert(block.source, kind, offset);
  return replaceBlockSource(doc, blockId, quoted.source, quoted.caret);
}

function nextFootnoteLabel(doc: DocumentModel, preferred?: string): string {
  if (preferred && preferred.trim() && !/\s/.test(preferred.trim())) {
    const exists = doc.blocks.some((block) =>
      block.source.includes(`[^${preferred.trim()}]`),
    );
    if (!exists) return preferred.trim();
  }
  const used = new Set<number>();
  for (const block of doc.blocks) {
    for (const match of block.source.matchAll(/\[\^([^\]]+)\]/g)) {
      const label = match[1] ?? "";
      if (/^\d+$/.test(label)) used.add(Number(label));
    }
  }
  let next = 1;
  while (used.has(next)) next += 1;
  return String(next);
}

export function insertFootnoteOutcome(
  doc: DocumentModel,
  selection: SourceSelection,
  preferred?: string,
): CommandOutcome | null {
  const index = doc.blocks.findIndex((block) => block.id === selection.blockId);
  if (index < 0) return null;
  const block = doc.blocks[index]!;
  if (block.type === "code" || block.type === "math" ||
    block.type === "frontMatter" || block.type === "html" ||
    block.type === "table") {
    return null;
  }
  const label = nextFootnoteLabel(doc, preferred);
  const from = Math.min(selection.anchor, selection.head);
  const to = Math.max(selection.anchor, selection.head);
  const next = cloneDocument(doc);
  const target = next.blocks[index]!;
  const reference = `[^${label}]`;
  target.source =
    `${target.source.slice(0, from)}${reference}${target.source.slice(to)}`;
  const definitionSource = `[^${label}]: `;
  const definition = makeBlock("footnoteDef", definitionSource, { label });
  if (next.blocks.length > 0 && next.blocks[next.blocks.length - 1]!.type !== "blank") {
    next.blocks.push(makeBlock("blank", ""));
  }
  next.blocks.push(definition);
  return {
    doc: next,
    selection: {
      blockId: definition.id,
      anchor: definitionSource.length,
      head: definitionSource.length,
    },
  };
}

export function wrapInlineMarkup(
  doc: DocumentModel,
  blockId: string,
  from: number,
  to: number,
  open: string,
  close: string,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const block = next.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const source = block.source;
  const start = Math.max(0, Math.min(source.length, Math.min(from, to)));
  const end = Math.max(start, Math.min(source.length, Math.max(from, to)));
  if (
    start >= open.length &&
    end + close.length <= source.length &&
    source.slice(start - open.length, start) === open &&
    source.slice(end, end + close.length) === close
  ) {
    const inner = source.slice(start, end);
    block.source =
      source.slice(0, start - open.length) +
      inner +
      source.slice(end + close.length);
    return {
      doc: next,
      selection: {
        blockId,
        anchor: start - open.length,
        head: start - open.length + inner.length,
      },
    };
  }
  const inner = source.slice(start, end);
  block.source =
    `${source.slice(0, start)}${open}${inner}${close}${source.slice(end)}`;
  const anchor = start + open.length;
  return {
    doc: next,
    selection: { blockId, anchor, head: anchor + inner.length },
  };
}

function findLinkToken(
  tokens: InlineToken[],
  low: number,
  high: number,
): InlineToken | null {
  for (const token of tokens) {
    if (token.type === "link" || token.type === "autolink") {
      if (token.start <= high && low <= token.end) return token;
    }
    if (token.children) {
      const nested = findLinkToken(token.children, low, high);
      if (nested) return nested;
    }
  }
  return null;
}

export function removeLinkCommand(
  doc: DocumentModel,
  blockId: string,
  anchor: number,
  head: number,
): CommandOutcome | null {
  const next = cloneDocument(doc);
  const block = next.blocks.find((item) => item.id === blockId);
  if (!block) return null;
  const low = Math.max(0, Math.min(block.source.length, Math.min(anchor, head)));
  const high = Math.max(0, Math.min(block.source.length, Math.max(anchor, head)));
  const token = findLinkToken(lexInline(block.source), low, high);
  if (!token) return null;
  let replacement: string;
  if (token.type === "autolink") {
    replacement = token.attrs.href ?? token.raw.replace(/^<|>$/g, "");
  } else {
    const labelStart = token.attrs.labelStart ?? token.start + 1;
    const labelEnd = token.attrs.labelEnd ?? token.end;
    replacement = block.source.slice(labelStart, labelEnd);
  }
  block.source =
    `${block.source.slice(0, token.start)}${replacement}${block.source.slice(token.end)}`;
  const start = token.start;
  return {
    doc: next,
    selection: {
      blockId,
      anchor: start,
      head: start + replacement.length,
    },
  };
}

function lineIndexAt(source: string, offset: number): number {
  return source.slice(0, offset).split("\n").length - 1;
}

function lineStartOffset(source: string, lineIndex: number): number {
  let offset = 0;
  for (let index = 0; index < lineIndex; index += 1) {
    const next = source.indexOf("\n", offset);
    if (next < 0) return source.length;
    offset = next + 1;
  }
  return offset;
}

function moveWithinBlockLines(
  source: string,
  anchor: number,
  head: number,
  delta: -1 | 1,
): { source: string; anchor: number; head: number } | null {
  const low = Math.min(anchor, head);
  const high = Math.max(anchor, head);
  const line = lineIndexAt(source, low);
  if (line !== lineIndexAt(source, high)) return null;
  const lines = source.split("\n");
  const target = line + delta;
  if (target < 0 || target >= lines.length) return null;
  const lowStart = lineStartOffset(source, line);
  const highStart = lineStartOffset(source, line);
  const lowColumn = low - lowStart;
  const highColumn = high - highStart;
  const swap = lines[line]!;
  lines[line] = lines[target]!;
  lines[target] = swap;
  const nextSource = lines.join("\n");
  const targetStart = lineStartOffset(nextSource, target);
  const mappedLow = targetStart + Math.min(lowColumn, lines[target]!.length);
  const mappedHigh = targetStart + Math.min(highColumn, lines[target]!.length);
  if (anchor <= head) {
    return { source: nextSource, anchor: mappedLow, head: mappedHigh };
  }
  return { source: nextSource, anchor: mappedHigh, head: mappedLow };
}

export function moveLinesCommand(
  doc: DocumentModel,
  selection: SourceSelection,
  delta: -1 | 1,
): CommandOutcome | null {
  const index = doc.blocks.findIndex((block) => block.id === selection.blockId);
  if (index < 0) return null;
  const block = doc.blocks[index]!;
  if (
    block.type === "blank" || block.type === "frontMatter" ||
    block.type === "linkDef"
  ) {
    return null;
  }
  if (
    block.source.includes("\n") &&
    (block.type === "paragraph" || block.type === "quote" ||
      block.type === "listItem")
  ) {
    const moved = moveWithinBlockLines(
      block.source,
      selection.anchor,
      selection.head,
      delta,
    );
    if (moved) {
      const next = cloneDocument(doc);
      const target = next.blocks[index]!;
      target.source = moved.source;
      return {
        doc: next,
        selection: {
          blockId: block.id,
          anchor: moved.anchor,
          head: moved.head,
        },
      };
    }
  }
  let targetIndex = index + delta;
  while (
    targetIndex >= 0 &&
    targetIndex < doc.blocks.length &&
    doc.blocks[targetIndex]!.type === "blank"
  ) {
    targetIndex += delta;
  }
  if (
    targetIndex < 0 || targetIndex >= doc.blocks.length ||
    doc.blocks[targetIndex]!.type === "frontMatter"
  ) {
    return null;
  }
  const next = cloneDocument(doc);
  const current = next.blocks[index]!;
  const target = next.blocks[targetIndex]!;
  next.blocks[index] = target;
  next.blocks[targetIndex] = current;
  return {
    doc: next,
    selection: {
      blockId: current.id,
      anchor: selection.anchor,
      head: selection.head,
    },
  };
}

function padCell(value: string, width: number, align: "left" | "center" | "right" | null): string {
  const gap = Math.max(0, width - value.length);
  if (align === "center") {
    const left = Math.floor(gap / 2);
    return `${" ".repeat(left)}${value}${" ".repeat(gap - left)}`;
  }
  if (align === "right") return `${" ".repeat(gap)}${value}`;
  return `${value}${" ".repeat(gap)}`;
}

function delimiterCell(align: "left" | "center" | "right" | null, width: number): string {
  const inner = Math.max(3, width);
  if (align === "center") {
    return `:${"-".repeat(Math.max(1, inner - 2))}:`;
  }
  if (align === "left") return `:${"-".repeat(Math.max(2, inner - 1))}`;
  if (align === "right") return `${"-".repeat(Math.max(2, inner - 1))}:`;
  return "-".repeat(inner);
}

export function formatTableOutcome(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "table") return null;
  const model = parseTableBlockForAttrs(block.source, block.attrs);
  if (!model) return null;
  const rows = [model.header, ...model.body].map((row) =>
    Array.from({ length: model.columns }, (_, column) => {
      const cell = row.cells[column];
      return cell ? block.source.slice(cell.start, cell.end).trim() : "";
    }),
  );
  const widths = Array.from({ length: model.columns }, (_, column) => {
    let width = 3;
    for (const row of rows) width = Math.max(width, row[column]!.length);
    return width;
  });
  const formatRow = (cells: string[]): string =>
    `| ${cells.map((cell, column) =>
      padCell(cell, widths[column]!, model.align[column] ?? null),
    ).join(" | ")} |`;
  const delimiter = `| ${model.align.map((align, column) =>
    padCell(delimiterCell(align, widths[column]!), widths[column]!, null),
  ).join(" | ")} |`;
  const firstLine = block.source.split("\n", 1)[0] ?? "";
  const prefix = splitLinePrefix(firstLine, block.attrs).prefix;
  const lines = [`${prefix}${formatRow(rows[0]!)}`, `${prefix}${delimiter}`];
  for (let index = 1; index < rows.length; index += 1) {
    lines.push(`${prefix}${formatRow(rows[index]!)}`);
  }
  const source = lines.join("\n");
  const next = cloneDocument(doc);
  next.blocks.find((item) => item.id === blockId)!.source = source;
  const caret = Math.max(0, Math.min(source.length, offset));
  return {
    doc: next,
    selection: { blockId, anchor: caret, head: caret },
  };
}

function tableRows(
  source: string,
  model: NonNullable<ReturnType<typeof parseTableBlockForAttrs>>,
): string[][] {
  return [model.header, ...model.body].map((row) =>
    Array.from({ length: model.columns }, (_, column) => {
      const cell = row.cells[column];
      return cell ? source.slice(cell.start, cell.end).trim() : "";
    }),
  );
}

function escapeTableCell(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function copyTableSource(source: string, attrs: BlockAttrs = {}): boolean {
  const model = parseTableBlockForAttrs(source, attrs);
  if (!model) return false;
  const rows = tableRows(source, model);
  const header = rows[0] ?? [];
  const body = rows.slice(1);
  const text = rows.map((row) => row.join("\t")).join("\n");
  const cellHtml = (tag: string, cell: string): string =>
    `<${tag}>${escapeTableCell(cell)}</${tag}>`;
  const html = "<table><thead><tr>" +
    header.map((cell) => cellHtml("th", cell)).join("") +
    "</tr></thead><tbody>" +
    body.map((row) =>
      "<tr>" + row.map((cell) => cellHtml("td", cell)).join("") + "</tr>",
    ).join("") +
    "</tbody></table>";
  const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
  if (!clipboard) return false;
  if (clipboard.write && typeof ClipboardItem !== "undefined") {
    void clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ]).catch(() => clipboard.writeText(text).catch(() => undefined));
    return true;
  }
  if (clipboard.writeText) {
    void clipboard.writeText(text).catch(() => undefined);
    return true;
  }
  return false;
}

export function toggleTableRowHeadersOutcome(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const index = doc.blocks.findIndex((block) => block.id === blockId);
  if (index < 0 || doc.blocks[index]!.type !== "table") return null;
  const startNeedle = "{% rowheaders %}";
  const endNeedle = "{% endrowheaders %}";
  const next = cloneDocument(doc);
  let beforeIndex = index - 1;
  while (beforeIndex >= 0 && next.blocks[beforeIndex]!.type === "blank") beforeIndex -= 1;
  let afterIndex = index + 1;
  while (afterIndex < next.blocks.length && next.blocks[afterIndex]!.type === "blank") {
    afterIndex += 1;
  }
  const before = next.blocks[beforeIndex];
  const after = next.blocks[afterIndex];
  const wrapped =
    before?.source.trim() === startNeedle &&
    after?.source.trim() === endNeedle;
  if (wrapped) {
    const remove = new Set<number>([beforeIndex, afterIndex]);
    if (next.blocks[beforeIndex + 1]?.type === "blank") {
      remove.add(beforeIndex + 1);
    }
    if (next.blocks[afterIndex - 1]?.type === "blank") {
      remove.add(afterIndex - 1);
    }
    next.blocks = next.blocks.filter((_, cursor) => !remove.has(cursor));
  } else {
    next.blocks.splice(
      index + 1,
      0,
      makeBlock("blank", ""),
      makeBlock("paragraph", endNeedle),
    );
    next.blocks.splice(
      index,
      0,
      makeBlock("paragraph", startNeedle),
      makeBlock("blank", ""),
    );
  }
  return {
    doc: next,
    selection: { blockId, anchor: offset, head: offset },
  };
}
