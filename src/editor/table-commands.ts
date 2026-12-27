import { parseTableBlockForAttrs, splitTableLine } from "../parse/table.ts";
import { replaceBlockSource, type CommandOutcome } from "./block-commands.ts";
import { splitLinePrefix } from "../model/prefix.ts";
import type { BlockAttrs, DocumentModel } from "../model/types.ts";

function lineIndexAt(source: string, offset: number): number {
  let line = 0;
  const limit = Math.max(0, Math.min(offset, source.length));
  for (let index = 0; index < limit; index += 1) {
    if (source[index] === "\n") line += 1;
  }
  return line;
}

function tablePrefix(source: string, attrs: BlockAttrs): string {
  const first = source.split("\n", 1)[0] ?? "";
  return splitLinePrefix(first, attrs).prefix;
}

function emptyRow(columns: number): string {
  return `|${Array.from({ length: Math.max(1, columns) }, () => "  ").join("|")}|`;
}

function firstCellOffset(row: string): number {
  const cells = splitTableLine(row, 0, row.length);
  return cells[0]?.start ?? 2;
}

function insertAtLineEnd(
  source: string,
  lineEnd: number,
  row: string,
): { source: string; rowStart: number } {
  if (lineEnd < source.length && source[lineEnd] === "\n") {
    const rowStart = lineEnd + 1;
    return {
      source: `${source.slice(0, rowStart)}${row}\n${source.slice(rowStart)}`,
      rowStart,
    };
  }
  const rowStart = source.length + 1;
  return { source: `${source}\n${row}`, rowStart };
}

export function insertTableRow(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  placement: "above" | "below" = "below",
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "table") return null;
  const model = parseTableBlockForAttrs(block.source, block.attrs);
  if (!model) return null;
  const line = lineIndexAt(block.source, offset);
  let row: string;
  let lineEnd: number;
  if (line <= 1) {
    row = emptyRow(model.columns);
    lineEnd = model.delimiter.lineEnd;
  } else {
    const bodyIndex = Math.min(line - 2, model.body.length - 1);
    const target = model.body[bodyIndex];
    if (!target) {
      row = emptyRow(model.columns);
      lineEnd = model.delimiter.lineEnd;
    } else {
      row = emptyRow(model.columns);
      lineEnd = target.lineEnd;
    }
  }
  const prefix = tablePrefix(block.source, block.attrs);
  if (placement === "above" && line >= 2) {
    const bodyIndex = Math.min(line - 2, model.body.length - 1);
    const target = model.body[bodyIndex];
    if (target) {
      const rowSource = `${prefix}${row}\n`;
      const source = block.source.slice(0, target.lineStart) +
        rowSource + block.source.slice(target.lineStart);
      const caret = target.lineStart + prefix.length + firstCellOffset(row);
      return replaceBlockSource(doc, blockId, source, caret, { keepType: true });
    }
  }
  const inserted = insertAtLineEnd(block.source, lineEnd, `${prefix}${row}`);
  const caret = inserted.rowStart + prefix.length + firstCellOffset(row);
  return replaceBlockSource(doc, blockId, inserted.source, caret, {
    keepType: true,
  });
}

export function deleteTableRow(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "table") return null;
  const model = parseTableBlockForAttrs(block.source, block.attrs);
  if (!model || model.body.length === 0) return null;
  const line = lineIndexAt(block.source, offset);
  if (line < 2) return null;
  const bodyIndex = Math.min(line - 2, model.body.length - 1);
  const target = model.body[bodyIndex];
  if (!target) return null;
  let removeStart = target.lineStart;
  let removeEnd = target.lineEnd;
  if (removeEnd < block.source.length && block.source[removeEnd] === "\n") {
    removeEnd += 1;
  } else if (removeStart > 0 && block.source[removeStart - 1] === "\n") {
    removeStart -= 1;
  }
  const nextSource =
    block.source.slice(0, removeStart) + block.source.slice(removeEnd);
  const previous =
    bodyIndex > 0 ? model.body[bodyIndex - 1] : model.header;
  const caret = Math.max(0, Math.min(nextSource.length, previous?.cells[0]?.start ?? 2));
  return replaceBlockSource(doc, blockId, nextSource, caret, {
    keepType: true,
  });
}

export function createTableFromHeader(
  doc: DocumentModel,
  blockId: string,
  source: string,
): CommandOutcome | null {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "paragraph") return null;
  if (source.includes("\n")) return null;
  const trimmed = source.trim();
  if (!trimmed.includes("|")) return null;
  const cells = splitTableLine(source, 0, source.length);
  if (cells.length === 0) return null;
  const hasPipe = source.slice(cells[0]?.start ?? 0, source.length).includes("|");
  if (!hasPipe) return null;
  const delimiter = `|${cells.map(() => " --- ").join("|")}|`;
  const body = emptyRow(cells.length);
  const nextSource = `${source}\n${delimiter}\n${body}`;
  const rowStart = source.length + 1 + delimiter.length + 1;
  const caret = rowStart + firstCellOffset(body);
  return replaceBlockSource(doc, blockId, nextSource, caret);
}

function tableAt(
  doc: DocumentModel,
  blockId: string,
) {
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || block.type !== "table") return null;
  const model = parseTableBlockForAttrs(block.source, block.attrs);
  if (!model) return null;
  return { block, model };
}

function cellsOfRow(
  source: string,
  row: { cells: Array<{ start: number; end: number }> },
  columns: number,
): string[] {
  const cells: string[] = [];
  for (let index = 0; index < columns; index += 1) {
    const span = row.cells[index];
    cells.push(span ? source.slice(span.start, span.end) : "");
  }
  return cells;
}

function formatTableRow(cells: string[]): string {
  return `| ${cells.join(" | ")} |`;
}

function columnAtOffset(
  source: string,
  model: NonNullable<ReturnType<typeof parseTableBlockForAttrs>>,
  offset: number,
  attrs: BlockAttrs,
): { line: number; column: number } {
  const line = lineIndexAt(source, offset);
  let cells = model.header.cells;
  if (line === 1) {
    const delimiterLine = source.slice(model.delimiter.lineStart, model.delimiter.lineEnd);
    const prefixLength = splitLinePrefix(delimiterLine, attrs).prefix.length;
    cells = splitTableLine(source, model.delimiter.lineStart + prefixLength, model.delimiter.lineEnd);
  } else if (line >= 2) {
    const bodyIndex = Math.min(line - 2, model.body.length - 1);
    const row = model.body[bodyIndex];
    if (row) cells = row.cells;
  }
  let column = 0;
  for (let index = 0; index < cells.length; index += 1) {
    const cell = cells[index]!;
    if (offset >= cell.start) column = index;
    if (offset <= cell.end) return { line: Math.min(line, model.body.length + 1), column: index };
  }
  return { line: Math.min(line, model.body.length + 1), column };
}

function cellOffsetAtLine(
  source: string,
  line: number,
  column: number,
  attrs: BlockAttrs = {},
): number {
  const lines = source.split("\n");
  let lineStart = 0;
  for (let index = 0; index < Math.min(line, lines.length); index += 1) {
    lineStart += lines[index]!.length + 1;
  }
  const lineText = lines[Math.min(line, lines.length - 1)] ?? "";
  const prefixLength = splitLinePrefix(lineText, attrs).prefix.length;
  const cells = splitTableLine(source, lineStart + prefixLength, lineStart + lineText.length);
  const span = cells[Math.max(0, Math.min(column, cells.length - 1))];
  return span ? span.start : lineStart + prefixLength + 2;
}

function rebuildTable(
  source: string,
  model: NonNullable<ReturnType<typeof parseTableBlockForAttrs>>,
  header: string[],
  delimiter: string[],
  body: string[][],
  prefix = "",
): string {
  const lines = [
    formatTableRow(header),
    formatTableRow(delimiter),
    ...body.map((row) => formatTableRow(row)),
  ];
  void model;
  void source;
  return lines.map((line) => `${prefix}${line}`).join("\n");
}

function delimiterCells(
  source: string,
  model: NonNullable<ReturnType<typeof parseTableBlockForAttrs>>,
  attrs: BlockAttrs = {},
): string[] {
  const lineText = source.slice(model.delimiter.lineStart, model.delimiter.lineEnd);
  const prefixLength = splitLinePrefix(lineText, attrs).prefix.length;
  const spans = splitTableLine(
    source,
    model.delimiter.lineStart + prefixLength,
    model.delimiter.lineEnd,
  );
  return spans.map((span) => source.slice(span.start, span.end));
}

export function addTableColumn(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  placement: "left" | "right" = "right",
): CommandOutcome | null {
  const found = tableAt(doc, blockId);
  if (!found) return null;
  const { block, model } = found;
  const at = columnAtOffset(block.source, model, offset, block.attrs);
  const insertAt = at.column + (placement === "left" ? 0 : 1);
  const header = cellsOfRow(block.source, model.header, model.columns);
  header.splice(insertAt, 0, "");
  const delimiter = delimiterCells(block.source, model, block.attrs);
  delimiter.splice(insertAt, 0, "---");
  const body = model.body.map((row) => {
    const cells = cellsOfRow(block.source, row, model.columns);
    cells.splice(insertAt, 0, "");
    return cells;
  });
  const nextSource = rebuildTable(block.source, model, header, delimiter, body, tablePrefix(block.source, block.attrs));
  const targetLine = at.line === 0 ? 0 : Math.min(at.line, body.length + 1);
  const caret = cellOffsetAtLine(nextSource, targetLine, insertAt, block.attrs);
  return replaceBlockSource(doc, blockId, nextSource, caret, { keepType: true });
}

export function deleteTableColumn(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): CommandOutcome | null {
  const found = tableAt(doc, blockId);
  if (!found) return null;
  const { block, model } = found;
  if (model.columns <= 1) return null;
  const at = columnAtOffset(block.source, model, offset, block.attrs);
  const removeAt = Math.min(at.column, model.columns - 1);
  const header = cellsOfRow(block.source, model.header, model.columns);
  header.splice(removeAt, 1);
  const delimiter = delimiterCells(block.source, model, block.attrs);
  delimiter.splice(removeAt, 1);
  const body = model.body.map((row) => {
    const cells = cellsOfRow(block.source, row, model.columns);
    cells.splice(removeAt, 1);
    return cells;
  });
  const nextSource = rebuildTable(block.source, model, header, delimiter, body, tablePrefix(block.source, block.attrs));
  const targetLine = at.line === 0 ? 0 : Math.min(at.line, body.length + 1);
  const targetColumn = Math.min(removeAt, model.columns - 2);
  const caret = cellOffsetAtLine(nextSource, targetLine, targetColumn, block.attrs);
  return replaceBlockSource(doc, blockId, nextSource, caret, { keepType: true });
}

export function setTableColumnAlignment(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  alignment: "left" | "center" | "right" | null,
): CommandOutcome | null {
  const found = tableAt(doc, blockId);
  if (!found) return null;
  const { block, model } = found;
  const at = columnAtOffset(block.source, model, offset, block.attrs);
  const column = at.column;
  const delimiter = delimiterCells(block.source, model, block.attrs);
  delimiter[column] =
    alignment === "left"
      ? ":---"
      : alignment === "center"
        ? ":---:"
        : alignment === "right"
          ? "---:"
          : "---";
  const prefix = tablePrefix(block.source, block.attrs);
  const delimiterLine = `${prefix}${formatTableRow(delimiter)}`;
  const delta =
    delimiterLine.length - (model.delimiter.lineEnd - model.delimiter.lineStart);
  const nextSource =
    block.source.slice(0, model.delimiter.lineStart) +
    delimiterLine +
    block.source.slice(model.delimiter.lineEnd);
  let caret = offset;
  if (at.line === 1) {
    caret = cellOffsetAtLine(nextSource, 1, column, block.attrs);
  } else if (at.line > 1) {
    caret = offset + delta;
  }
  return replaceBlockSource(doc, blockId, nextSource, caret, { keepType: true });
}

export function moveTableCell(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  direction: number,
): CommandOutcome | null {
  const found = tableAt(doc, blockId);
  if (!found) return null;
  const { block, model } = found;
  const at = columnAtOffset(block.source, model, offset, block.attrs);
  const lineCount = model.body.length + 2;
  let targetLine = at.line;
  let targetColumn = at.column + direction;
  if (targetColumn >= model.columns) {
    targetColumn = 0;
    targetLine += 1;
    if (targetLine >= lineCount) {
      return insertTableRow(doc, blockId, block.source.length);
    }
  } else if (targetColumn < 0) {
    if (targetLine <= 0) return null;
    targetLine -= 1;
    targetColumn = model.columns - 1;
  }
  if (targetLine === 1) {
    targetLine = direction > 0 ? 2 : 0;
    if (targetLine >= lineCount && direction > 0) {
      return insertTableRow(doc, blockId, block.source.length);
    }
  }
  const caret = cellOffsetAtLine(block.source, targetLine, targetColumn, block.attrs);
  return { doc, selection: { blockId, anchor: caret, head: caret } };
}

export function tableCellInfo(
  doc: DocumentModel,
  blockId: string,
  offset: number,
): { line: number; column: number; align: "left" | "center" | "right" | null } | null {
  const found = tableAt(doc, blockId);
  if (!found) return null;
  const at = columnAtOffset(found.block.source, found.model, offset, found.block.attrs);
  return {
    line: at.line,
    column: at.column,
    align: found.model.align[at.column] ?? null,
  };
}

export function resizeTable(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  rows: number,
  columns: number,
): CommandOutcome | null {
  const found = tableAt(doc, blockId);
  if (!found) return null;
  const { block, model } = found;
  const targetColumns = Math.max(1, Math.min(50, Math.floor(columns)));
  const targetRows = Math.max(0, Math.min(500, Math.floor(rows)));
  if (targetColumns === model.columns && targetRows === model.body.length) {
    return null;
  }
  const fit = (cells: string[]): string[] => {
    const next = cells.slice(0, targetColumns);
    while (next.length < targetColumns) next.push("");
    return next;
  };
  const header = fit(cellsOfRow(block.source, model.header, model.columns));
  const delimiter = fit(delimiterCells(block.source, model, block.attrs)).map(
    (cell) => cell || "---",
  );
  let body = model.body.map((row) =>
    fit(cellsOfRow(block.source, row, model.columns)),
  );
  body = body.slice(0, targetRows);
  while (body.length < targetRows) {
    body.push(Array.from({ length: targetColumns }, () => ""));
  }
  const nextSource = rebuildTable(block.source, model, header, delimiter, body, tablePrefix(block.source, block.attrs));
  const at = columnAtOffset(block.source, model, offset, block.attrs);
  const line = at.line === 0 ? 0 : Math.min(at.line, body.length + 1);
  const column = Math.min(at.column, targetColumns - 1);
  const caret = cellOffsetAtLine(nextSource, line, column, block.attrs);
  return replaceBlockSource(doc, blockId, nextSource, caret, { keepType: true });
}

export function moveTableRow(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  delta: number,
): CommandOutcome | null {
  const found = tableAt(doc, blockId);
  if (!found) return null;
  const { block, model } = found;
  const at = columnAtOffset(block.source, model, offset, block.attrs);
  if (at.line < 2) return null;
  const bodyIndex = Math.min(at.line - 2, model.body.length - 1);
  const target = bodyIndex + delta;
  if (target < 0 || target >= model.body.length || target === bodyIndex) {
    return null;
  }
  const header = cellsOfRow(block.source, model.header, model.columns);
  const delimiter = delimiterCells(block.source, model, block.attrs);
  const body = model.body.map((row) =>
    cellsOfRow(block.source, row, model.columns),
  );
  const moved = body[bodyIndex]!;
  body[bodyIndex] = body[target]!;
  body[target] = moved;
  const nextSource = rebuildTable(block.source, model, header, delimiter, body, tablePrefix(block.source, block.attrs));
  const caret = cellOffsetAtLine(nextSource, target + 2, at.column, block.attrs);
  return replaceBlockSource(doc, blockId, nextSource, caret, { keepType: true });
}

export function moveTableColumn(
  doc: DocumentModel,
  blockId: string,
  offset: number,
  delta: number,
): CommandOutcome | null {
  const found = tableAt(doc, blockId);
  if (!found) return null;
  const { block, model } = found;
  const at = columnAtOffset(block.source, model, offset, block.attrs);
  const target = at.column + delta;
  if (target < 0 || target >= model.columns || target === at.column) {
    return null;
  }
  const swap = (cells: string[]): string[] => {
    const next = [...cells];
    const moved = next[at.column]!;
    next[at.column] = next[target]!;
    next[target] = moved;
    return next;
  };
  const header = swap(cellsOfRow(block.source, model.header, model.columns));
  const delimiter = swap(delimiterCells(block.source, model, block.attrs));
  const body = model.body.map((row) =>
    swap(cellsOfRow(block.source, row, model.columns)),
  );
  const nextSource = rebuildTable(block.source, model, header, delimiter, body, tablePrefix(block.source, block.attrs));
  const line = at.line === 0 ? 0 : Math.min(at.line, body.length + 1);
  const caret = cellOffsetAtLine(nextSource, line, target, block.attrs);
  return replaceBlockSource(doc, blockId, nextSource, caret, { keepType: true });
}
