import { EditorState, type Range } from "@codemirror/state";
import {
  Decoration, GutterMarker, WidgetType, type DecorationSet, type EditorView,
} from "@codemirror/view";
import { fenceEnd, fenceStart } from "../model/markers.ts";
import { splitBlockLines } from "../model/prefix.ts";
import type { BlockNode } from "../model/types.ts";
import { highlightCodeSegments } from "../render/code-highlight.ts";

export interface CodeMeta {
  blockId: string;
  lang: string;
  closed: boolean;
  emptyClosed: boolean;
  unclosedTrailing: boolean;
  rawOpenLine: string;
  rawCloseLine: string;
  prefixes: string[];
  defaultPrefix: string;
  value: string;
}

function splitLine(line: string, prefix: string, openerIndent: number): { line: string; prefix: string } {
  let count = 0;
  while (count < openerIndent && line[count] === " ") count += 1;
  return { line: line.slice(count), prefix: prefix + line.slice(0, count) };
}

export function readMeta(block: BlockNode): CodeMeta | null {
  const layout = splitBlockLines(block.source, block.attrs);
  const rawLines = layout.rawLines;
  const lines = layout.lines;
  const first = lines[0] ?? "";
  const opener = fenceStart(first);
  if (!opener) return null;
  const closed = lines.length >= 2 &&
    fenceEnd(lines[lines.length - 1] ?? "", opener);
  const openerIndent = /^ */.exec(first)?.[0]?.length ?? 0;
  const middle: string[] = [];
  const prefixes: string[] = [];
  const limit = closed ? lines.length - 1 : lines.length;
  for (let index = 1; index < limit; index += 1) {
    const stripped = splitLine(
      lines[index] ?? "", layout.prefixes[index] ?? "", openerIndent,
    );
    middle.push(stripped.line);
    prefixes.push(stripped.prefix);
  }
  const content = closed
    ? (middle.length > 0 ? `${middle.join("\n")}\n` : "")
    : middle.join("\n");
  const trailing = content.endsWith("\n");
  const value = trailing ? content.slice(0, -1) : content;
  const basePrefix = layout.prefixes[0] ?? "";
  const defaultPrefix = prefixes[0] ?? `${basePrefix}${" ".repeat(openerIndent)}`;
  return {
    blockId: block.id,
    lang: String(block.attrs.lang ?? ""),
    closed,
    emptyClosed: closed && middle.length === 0,
    unclosedTrailing: !closed && trailing,
    rawOpenLine: rawLines[0] ?? "",
    rawCloseLine: closed ? (rawLines[rawLines.length - 1] ?? "") : "",
    prefixes,
    defaultPrefix,
    value,
  };
}

function prefixFor(meta: CodeMeta, index: number): string {
  return meta.prefixes[index] ?? meta.defaultPrefix;
}

export function reconstructSource(meta: CodeMeta, value: string): string {
  const middle = meta.closed && meta.emptyClosed && value === ""
    ? [] : value.split("\n");
  const raw = [meta.rawOpenLine];
  for (let index = 0; index < middle.length; index += 1) {
    raw.push(`${prefixFor(meta, index)}${middle[index]!}`);
  }
  if (meta.closed) raw.push(meta.rawCloseLine);
  let source = raw.join("\n");
  if (!meta.closed && meta.unclosedTrailing && !value.endsWith("\n")) {
    source += "\n";
  }
  return source;
}

function lineStarts(source: string): number[] {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\n") starts.push(index + 1);
  }
  return starts;
}

export function sourceToDoc(view: EditorView, meta: CodeMeta, source: string, offset: number): number {
  const starts = lineStarts(source);
  const clamped = Math.max(0, Math.min(source.length, offset));
  let lineIndex = starts.length - 1;
  for (let index = 0; index < starts.length; index += 1) {
    const end = index + 1 < starts.length ? starts[index + 1]! - 1 : source.length;
    if (clamped <= end) {
      lineIndex = index;
      break;
    }
  }
  if (lineIndex === 0) return 0;
  if (meta.closed && lineIndex >= starts.length - 1) {
    return view.state.doc.length;
  }
  const value = view.state.doc.toString();
  if (meta.closed && meta.emptyClosed && value === "") return 0;
  const contentIndex = lineIndex - 1;
  const lineNumber = Math.max(
    1, Math.min(view.state.doc.lines, contentIndex + 1),
  );
  const docLine = view.state.doc.line(lineNumber);
  const prefixLength = prefixFor(meta, contentIndex).length;
  const ch = Math.max(
    0,
    Math.min(docLine.length, clamped - starts[lineIndex]! - prefixLength),
  );
  return docLine.from + ch;
}

export function docToSource(meta: CodeMeta, source: string, view: EditorView, position: number): number {
  const value = view.state.doc.toString();
  const starts = lineStarts(source);
  if (meta.closed && meta.emptyClosed && value === "") {
    return Math.min(source.length, meta.rawOpenLine.length + 1);
  }
  const pos = Math.max(0, Math.min(view.state.doc.length, position));
  const docLine = view.state.doc.lineAt(pos);
  const ch = pos - docLine.from;
  const rawIndex = Math.min(starts.length - 1, docLine.number);
  const prefixLength = prefixFor(meta, docLine.number - 1).length;
  return Math.min(
    source.length,
    starts[rawIndex]! + Math.min(docLine.length + prefixLength, prefixLength + ch),
  );
}

class HiddenWidget extends WidgetType {
  constructor(readonly text: string, readonly cls: string) { super(); }
  eq(other: WidgetType): boolean {
    return other instanceof HiddenWidget && other.text === this.text && other.cls === this.cls;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = `ne-meta ${this.cls}`;
    span.textContent = this.text;
    return span;
  }

  coordsAt(dom: HTMLElement, _pos: number, _side: number): {
    left: number; right: number; top: number; bottom: number;
  } | null {
    if (this.cls !== "ne-code-newline") return null;
    const line = dom.closest<HTMLElement>(".cm-line");
    if (!line) return null;
    if ((line.textContent ?? "").replace(/\n/g, "") !== "") return null;
    const rect = line.getBoundingClientRect();
    const left = rect.left + (Number.parseFloat(getComputedStyle(line).paddingLeft) || 0);
    return { left, right: left, top: rect.top, bottom: rect.bottom };
  }

  ignoreEvent(): boolean { return true; }
}

export function buildDecorations(state: EditorState, meta: CodeMeta): DecorationSet {
  const value = state.doc.toString();
  const emptyFence = meta.closed && meta.emptyClosed && value === "";
  const ranges: Range<Decoration>[] = [];
  for (let number = 1; number <= state.doc.lines; number += 1) {
    const line = state.doc.line(number);
    ranges.push(
      Decoration.line({ attributes: { class: "CodeMirror-line" } }).range(line.from),
    );
    if (emptyFence) {
      ranges.push(
        Decoration.widget({
          widget: new HiddenWidget("", "ne-code-newline"),
          side: 1,
        }).range(line.to),
      );
      continue;
    }
    const prefix = prefixFor(meta, number - 1);
    if (prefix) {
      ranges.push(
        Decoration.widget({
          widget: new HiddenWidget(prefix, "ne-code-prefix"),
          side: -1,
        }).range(line.from),
      );
    }
    const newline = meta.closed || number < state.doc.lines ||
      (meta.unclosedTrailing && !value.endsWith("\n"));
    if (newline) {
      ranges.push(
        Decoration.widget({
          widget: new HiddenWidget("\n", "ne-code-newline"),
          side: 1,
        }).range(line.to),
      );
    }
  }
  let offset = 0;
  for (const segment of highlightCodeSegments(value, meta.lang)) {
    let cursor = 0;
    while (cursor < segment.text.length) {
      const newline = segment.text.indexOf("\n", cursor);
      const end = newline < 0 ? segment.text.length : newline;
      const length = end - cursor;
      if (length > 0 && segment.className) {
        ranges.push(
          Decoration.mark({ class: segment.className }).range(
            offset, offset + length,
          ),
        );
      }
      offset += length;
      if (newline < 0) break;
      offset += 1;
      cursor = newline + 1;
    }
  }
  return Decoration.set(ranges, true);
}

export class SpacerMarker extends GutterMarker {
  constructor(readonly width = "2ch") { super(); }
  toDOM(): Node {
    const span = document.createElement("span");
    span.className = "ne-code-lineno-spacer";
    span.style.visibility = "hidden";
    span.style.width = this.width;
    return span;
  }
}

export class NumberMarker extends GutterMarker {
  constructor(readonly number: string) { super(); }
  eq(other: GutterMarker): boolean {
    return other instanceof NumberMarker && other.number === this.number;
  }

  toDOM(): Node {
    const span = document.createElement("span");
    span.className = "CodeMirror-linenumber CodeMirror-gutter-elt";
    span.setAttribute("data-line-number", this.number);
    span.setAttribute("aria-hidden", "true");
    return span;
  }
}

export function syncCompatClasses(wrapper: HTMLElement): void {
  wrapper.querySelector(".cm-scroller")?.classList.add("CodeMirror-scroll");
  const content = wrapper.querySelector(".cm-content");
  content?.classList.add("CodeMirror-lines", "CodeMirror-code");
  wrapper.querySelector(".cm-gutters")?.classList.add("CodeMirror-gutters");
}

