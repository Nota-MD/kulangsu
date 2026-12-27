import { listMarkerInfo } from "../model/markers.ts";
import { hasBlockPrefix, splitBlockLines } from "../model/prefix.ts";
import type { BlockAttrs } from "../model/types.ts";

export type TableAlign = "left" | "center" | "right" | null;

export interface TableCellSpan {
  start: number;
  end: number;
}

export interface TableRowSpan {
  lineStart: number;
  lineEnd: number;
  cells: TableCellSpan[];
}

export interface TableModel {
  align: TableAlign[];
  columns: number;
  header: TableRowSpan;
  delimiter: { lineStart: number; lineEnd: number };
  body: TableRowSpan[];
}

function isSpace(char: string | undefined): boolean {
  return char === " " || char === "\t";
}

function findBacktickClose(
  source: string,
  start: number,
  end: number,
  run: number,
): number {
  let index = start;
  while (index < end) {
    if (source[index] !== "`") {
      index += 1;
      continue;
    }
    let count = 0;
    while (index + count < end && source[index + count] === "`") count += 1;
    if (count === run) return index;
    index += count;
  }
  return -1;
}

export function splitTableLine(
  source: string,
  lineStart: number,
  lineEnd: number,
): TableCellSpan[] {
  let index = lineStart;
  while (index < lineEnd && isSpace(source[index])) index += 1;
  if (source[index] === "|") index += 1;
  const cells: TableCellSpan[] = [];
  let cellStart = index;
  while (cellStart <= lineEnd) {
    let cursor = cellStart;
    while (cursor < lineEnd) {
      const char = source[cursor]!;
      if (char === "\\") {
        cursor += 2;
        continue;
      }
      if (char === "`") {
        let run = 0;
        while (cursor + run < lineEnd && source[cursor + run] === "`") run += 1;
        const close = findBacktickClose(source, cursor + run, lineEnd, run);
        cursor = close >= 0 ? close + run : cursor + run;
        continue;
      }
      if (char === "|") break;
      cursor += 1;
    }
    const segmentEnd = Math.min(cursor, lineEnd);
    let start = cellStart;
    let end = segmentEnd;
    while (start < end && isSpace(source[start])) start += 1;
    while (end > start && isSpace(source[end - 1])) end -= 1;
    if (cursor >= lineEnd) {
      cells.push({ start, end });
      break;
    }
    let after = cursor + 1;
    while (after < lineEnd && isSpace(source[after])) after += 1;
    if (after >= lineEnd) {
      cells.push({ start, end });
      break;
    }
    cells.push({ start, end });
    cellStart = cursor + 1;
  }
  if (cells.length === 0) cells.push({ start: lineEnd, end: lineEnd });
  return cells;
}

function lineHasPipe(source: string, start: number, end: number): boolean {
  for (let index = start; index < end; index += 1) {
    if (source[index] === "\\") {
      index += 1;
      continue;
    }
    if (source[index] === "|") return true;
  }
  return false;
}

function alignmentOf(
  source: string,
  cell: TableCellSpan,
): TableAlign | undefined {
  const raw = source.slice(cell.start, cell.end);
  if (!/^:?-+:?$/.test(raw)) return undefined;
  const left = raw.startsWith(":");
  const right = raw.endsWith(":");
  if (left && right) return "center";
  if (left) return "left";
  if (right) return "right";
  return null;
}

function parseLineRanges(source: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  let start = 0;
  for (const line of source.split("\n")) {
    ranges.push({ start, end: start + line.length });
    start += line.length + 1;
  }
  return ranges;
}

export function parseTableBlock(source: string): TableModel | null {
  const ranges = parseLineRanges(source);
  if (ranges.length < 2) return null;
  const headerRange = ranges[0]!;
  const delimiterRange = ranges[1]!;
  const delimiterLine = source.slice(delimiterRange.start, delimiterRange.end);
  if (listMarkerInfo(delimiterLine)) return null;
  if (!lineHasPipe(source, delimiterRange.start, delimiterRange.end)) return null;
  const headerCells = splitTableLine(source, headerRange.start, headerRange.end);
  const delimiterCells = splitTableLine(
    source,
    delimiterRange.start,
    delimiterRange.end,
  );
  if (headerCells.length === 0 || headerCells.length !== delimiterCells.length) {
    return null;
  }
  const align: TableAlign[] = [];
  for (const cell of delimiterCells) {
    const value = alignmentOf(source, cell);
    if (value === undefined) return null;
    align.push(value);
  }
  const header: TableRowSpan = {
    lineStart: headerRange.start,
    lineEnd: headerRange.end,
    cells: headerCells,
  };
  const body: TableRowSpan[] = [];
  for (let index = 2; index < ranges.length; index += 1) {
    const range = ranges[index]!;
    body.push({
      lineStart: range.start,
      lineEnd: range.end,
      cells: splitTableLine(source, range.start, range.end),
    });
  }
  return {
    align,
    columns: headerCells.length,
    header,
    delimiter: { lineStart: delimiterRange.start, lineEnd: delimiterRange.end },
    body,
  };
}

export function parseTableBlockForAttrs(
  source: string,
  attrs: BlockAttrs,
): TableModel | null {
  if (!hasBlockPrefix(attrs)) return parseTableBlock(source);
  const layout = splitBlockLines(source, attrs);
  const clean = layout.lines.join("\n");
  const cleanModel = parseTableBlock(clean);
  if (!cleanModel) return null;
  const rawStarts: number[] = [];
  const cleanStarts: number[] = [];
  let rawOffset = 0;
  let cleanOffset = 0;
  for (let index = 0; index < layout.rawLines.length; index += 1) {
    rawStarts.push(rawOffset);
    cleanStarts.push(cleanOffset);
    rawOffset += layout.rawLines[index]!.length + 1;
    cleanOffset += layout.lines[index]!.length + 1;
  }
  const mapOffset = (value: number): number => {
    for (let index = 0; index < layout.lines.length; index += 1) {
      const line = layout.lines[index]!;
      const start = cleanStarts[index]!;
      if (value <= start + line.length || index === layout.lines.length - 1) {
        const delta = Math.max(0, Math.min(line.length, value - start));
        return rawStarts[index]! + layout.prefixes[index]!.length + delta;
      }
    }
    return source.length;
  };
  const mapSpan = (span: TableCellSpan): TableCellSpan => ({
    start: mapOffset(span.start),
    end: mapOffset(span.end),
  });
  const mapLine = (start: number, end: number): { lineStart: number; lineEnd: number } => {
    const index = cleanStarts.indexOf(start);
    if (index < 0) {
      return { lineStart: mapOffset(start), lineEnd: mapOffset(end) };
    }
    return {
      lineStart: rawStarts[index]!,
      lineEnd: rawStarts[index]! + layout.rawLines[index]!.length,
    };
  };
  const mapRow = (row: TableRowSpan): TableRowSpan => ({
    ...mapLine(row.lineStart, row.lineEnd),
    cells: row.cells.map(mapSpan),
  });
  const delimiter = mapLine(
    cleanModel.delimiter.lineStart,
    cleanModel.delimiter.lineEnd,
  );
  return {
    align: cleanModel.align.slice(),
    columns: cleanModel.columns,
    header: mapRow(cleanModel.header),
    delimiter,
    body: cleanModel.body.map(mapRow),
  };
}
