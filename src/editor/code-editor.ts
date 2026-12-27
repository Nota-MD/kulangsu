import { EditorState, Prec, type Range } from "@codemirror/state";
import { defaultKeymap } from "@codemirror/commands";
import {
  Decoration, EditorView, GutterMarker, ViewPlugin, WidgetType,
  drawSelection, gutter, highlightActiveLine, keymap,
  type Command, type DecorationSet, type ViewUpdate,
} from "@codemirror/view";
import { fenceEnd, fenceHeaderParts, fenceStart } from "../model/markers.ts";
import { isDiagramBlock, isMathFenceBlock } from "../model/block-types.ts";
import { splitBlockLines } from "../model/prefix.ts";
import type { BlockNode, DocumentModel, SourceSelection } from "../model/types.ts";
import {
  highlightCodeSegments, parseFenceNumberOptions,
} from "../render/code-highlight.ts";

export interface CodeEditorConfig {
  lineNumbers?: boolean;
  lineWrap?: boolean;
  indentSize?: number;
  readOnly?: boolean;
}

export interface CodeEditorHost {
  blockElement(blockId: string): HTMLElement | null;
  leave(blockId: string, direction: "up" | "down"): boolean;
  backspaceAtStart(blockId: string): boolean;
  deleteEmpty(blockId: string): boolean;
  undo(): void;
  redo(): void;
  changed(
    blockId: string,
    source: string,
    anchor: number,
    head: number,
  ): void;
  selected(blockId: string, anchor: number, head: number): void;
}

interface CodeMeta {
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

interface ActiveCode {
  blockId: string;
  element: HTMLElement;
  wrapper: HTMLElement;
  view: EditorView;
  meta: CodeMeta;
  lastSource: string;
  syncing: boolean;
}

function splitLine(line: string, prefix: string, openerIndent: number): { line: string; prefix: string } {
  let count = 0;
  while (count < openerIndent && line[count] === " ") count += 1;
  return { line: line.slice(count), prefix: prefix + line.slice(0, count) };
}

function readMeta(block: BlockNode): CodeMeta | null {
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

function reconstructSource(meta: CodeMeta, value: string): string {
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

function sourceToDoc(view: EditorView, meta: CodeMeta, source: string, offset: number): number {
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

function docToSource(meta: CodeMeta, source: string, view: EditorView, position: number): number {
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

  ignoreEvent(): boolean { return true; }
}

function buildDecorations(state: EditorState, meta: CodeMeta): DecorationSet {
  const value = state.doc.toString();
  const emptyFence = meta.closed && meta.emptyClosed && value === "";
  const ranges: Range<Decoration>[] = [];
  for (let number = 1; number <= state.doc.lines; number += 1) {
    const line = state.doc.line(number);
    ranges.push(
      Decoration.line({ attributes: { class: "CodeMirror-line" } }).range(line.from),
    );
    if (emptyFence) continue;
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

class SpacerMarker extends GutterMarker {
  toDOM(): Node {
    const span = document.createElement("span");
    span.className = "ne-code-lineno-spacer";
    span.style.visibility = "hidden";
    span.style.width = "2ch";
    return span;
  }
}

class NumberMarker extends GutterMarker {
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

function syncCompatClasses(wrapper: HTMLElement): void {
  wrapper.querySelector(".cm-scroller")?.classList.add("CodeMirror-scroll");
  const content = wrapper.querySelector(".cm-content");
  content?.classList.add("CodeMirror-lines", "CodeMirror-code");
  wrapper.querySelector(".cm-gutters")?.classList.add("CodeMirror-gutters");
}

function indentCommand(direction: 1 | -1, indentSize: number): Command {
  return (view) => {
    const range = view.state.selection.main;
    if (direction === 1 && range.empty) {
      view.dispatch({
        changes: { from: range.from, insert: "\t" },
        selection: { anchor: range.from + 1 },
      });
      return true;
    }
    const doc = view.state.doc;
    const first = doc.lineAt(range.from).number;
    const last = doc.lineAt(range.to).number;
    const changes: Array<{ from: number; to: number; insert: string }> = [];
    for (let number = first; number <= last; number += 1) {
      const line = doc.line(number);
      if (direction === 1) {
        changes.push({ from: line.from, to: line.from, insert: "\t" });
      } else {
        let remove = 0;
        if (line.text.startsWith("\t")) remove = 1;
        else {
          while (remove < indentSize && line.text[remove] === " ") remove += 1;
        }
        if (remove > 0) changes.push({ from: line.from, to: line.from + remove, insert: "" });
      }
    }
    if (changes.length === 0) return true;
    const changeSet = view.state.changes(changes);
    const selection = view.state.selection.map(changeSet, 1);
    view.dispatch({ changes: changeSet, selection });
    return true;
  };
}

export class CodeEditorController {
  private active: ActiveCode | null = null;

  constructor(private readonly host: CodeEditorHost) {}

  activeBlockId(): string | null { return this.active?.blockId ?? null; }

  contains(node: EventTarget | null): boolean {
    if (!this.active || !(node instanceof Node)) return false;
    return this.active.view.dom.contains(node);
  }

  connected(): boolean { return Boolean(this.active?.wrapper.isConnected); }

  isFocused(): boolean { return Boolean(this.active?.view.hasFocus); }

  selection(): SourceSelection | null {
    const active = this.active;
    if (!active || !active.view.hasFocus) return null;
    const block = active.meta;
    const source = active.lastSource;
    const range = active.view.state.selection.main;
    const anchor = docToSource(block, source, active.view, range.anchor);
    const head = docToSource(block, source, active.view, range.head);
    return { blockId: active.blockId, anchor, head };
  }

  beforeRender(selection: SourceSelection | null, doc: DocumentModel | undefined, force: boolean): void {
    const active = this.active;
    if (!active) return;
    const block = selection
      ? doc?.blocks.find((item) => item.id === selection.blockId)
      : undefined;
    if (
      force || !block || block.id !== active.blockId ||
      block.type !== "code" || block.source !== active.lastSource ||
      !active.wrapper.isConnected
    ) {
      this.destroy();
    }
  }

  shouldSkip(blockId: string): boolean {
    return this.active?.blockId === blockId;
  }

  afterRender(selection: SourceSelection | null, doc: DocumentModel, config: CodeEditorConfig): void {
    const active = this.active;
    if (active && selection?.blockId === active.blockId) {
      syncCompatClasses(active.wrapper);
      return;
    }
    if (active) this.destroy();
    if (!selection) return;
    const block = doc.blocks.find((item) => item.id === selection.blockId);
    if (!block || block.type !== "code" || fenceHeaderParts(block.source)) return;
    const element = this.host.blockElement(block.id);
    if (!element || element.tagName !== "PRE") return;
    const meta = readMeta(block);
    if (!meta) return;
    this.mount(block, element, meta, config);
  }

  private mount(block: BlockNode, element: HTMLElement, meta: CodeMeta, config: CodeEditorConfig): void {
    const old = element.querySelector<HTMLElement>(":scope > .CodeMirror");
    if (!old) return;
    const wrapper = document.createElement("div");
    wrapper.className = "CodeMirror cm-s-inner cm-s-null-scroll CodeMirror-wrap CodeMirror-focused";
    wrapper.setAttribute("contenteditable", "false");
    old.replaceWith(wrapper);
    const parsed = parseFenceNumberOptions(String(block.attrs.info ?? ""));
    const lineNumbers = Boolean(config.lineNumbers) || parsed.lineNumbers ||
      element.classList.contains("md-fences-with-lineno") ||
      isDiagramBlock(block) || isMathFenceBlock(block);
    const firstLine = parsed.startFrom;
    const self = this;
    const decorationPlugin = ViewPlugin.fromClass(class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view.state, meta);
      }
      update(update: ViewUpdate): void {
        if (update.docChanged) {
          this.decorations = buildDecorations(update.state, meta);
        }
      }
    }, { decorations: (plugin) => plugin.decorations });
    const extensions = [
      drawSelection(),
      keymap.of(defaultKeymap),
      highlightActiveLine(),
      EditorView.lineWrapping,
      EditorState.readOnly.of(Boolean(config.readOnly)),
      EditorView.editable.of(!config.readOnly),
      EditorView.contentAttributes.of({
        class: "CodeMirror-lines CodeMirror-code",
        spellcheck: "false",
      }),
      decorationPlugin,
      EditorView.updateListener.of((update) => {
        self.onUpdate(meta, wrapper, update);
      }),
      Prec.highest(keymap.of([
        { key: "ArrowUp", run: (view) => self.boundaryUp(view, meta.blockId) },
        { key: "ArrowDown", run: (view) => self.boundaryDown(view, meta.blockId) },
        { key: "ArrowLeft", run: (view) => {
          const range = view.state.selection.main;
          if (range.empty && range.head === 0) {
            return self.host.leave(meta.blockId, "up");
          }
          return false;
        } },
        { key: "ArrowRight", run: (view) => {
          const range = view.state.selection.main;
          if (range.empty && range.head === view.state.doc.length) {
            return self.host.leave(meta.blockId, "down");
          }
          return false;
        } },
        { key: "Backspace", run: (view) => {
          const range = view.state.selection.main;
          if (range.empty && range.head === 0) {
            return self.host.backspaceAtStart(meta.blockId);
          }
          return false;
        } },
        { key: "Delete", run: (view) => {
          if (view.state.doc.length > 0) return false;
          return self.host.deleteEmpty(meta.blockId);
        } },
        { key: "PageUp", run: (view) => {
          const range = view.state.selection.main;
          if (view.state.doc.lineAt(range.head).number === 1) {
            return self.host.leave(meta.blockId, "up");
          }
          return false;
        } },
        { key: "PageDown", run: (view) => {
          const range = view.state.selection.main;
          if (view.state.doc.lineAt(range.head).number === view.state.doc.lines) {
            return self.host.leave(meta.blockId, "down");
          }
          return false;
        } },
        { key: "Tab", run: indentCommand(1, config.indentSize ?? 4) },
        { key: "Shift-Tab", run: indentCommand(-1, config.indentSize ?? 4) },
        { key: "Mod-z", run: () => { self.host.undo(); return true; } },
        { key: "Mod-Shift-z", run: () => { self.host.redo(); return true; } },
        { key: "Mod-y", run: () => { self.host.redo(); return true; } },
      ])),
    ];
    if (lineNumbers) {
      extensions.push(
        gutter({
          class: "CodeMirror-gutter CodeMirror-linenumbers",
          lineMarker: (view, line) =>
            new NumberMarker(String(firstLine + view.state.doc.lineAt(line.from).number - 1)),
          initialSpacer: () => new SpacerMarker(),
          lineMarkerChange: () => true,
        }),
      );
    }
    const state = EditorState.create({ doc: meta.value, extensions });
    const view = new EditorView({ state, parent: wrapper });
    const active: ActiveCode = {
      blockId: meta.blockId,
      element,
      wrapper,
      view,
      meta,
      lastSource: block.source,
      syncing: false,
    };
    this.active = active; syncCompatClasses(wrapper);
  }

  private boundaryUp(view: EditorView, blockId: string): boolean {
    const range = view.state.selection.main;
    if (!range.empty) return false;
    if (view.state.doc.lineAt(range.head).number !== 1) return false;
    return this.host.leave(blockId, "up");
  }

  private boundaryDown(view: EditorView, blockId: string): boolean {
    const range = view.state.selection.main;
    if (!range.empty) return false;
    if (view.state.doc.lineAt(range.head).number !== view.state.doc.lines) {
      return false;
    }
    return this.host.leave(blockId, "down");
  }

  private onUpdate(meta: CodeMeta, wrapper: HTMLElement, update: ViewUpdate): void {
    const active = this.active;
    if (!active || active.meta !== meta) return;
    syncCompatClasses(wrapper);
    if (update.docChanged) {
      const value = update.state.doc.toString();
      if (meta.closed && meta.emptyClosed && value !== "") {
        meta.emptyClosed = false;
      }
      const source = reconstructSource(meta, value);
      active.lastSource = source;
      const range = update.state.selection.main;
      const anchor = docToSource(meta, source, active.view, range.anchor);
      const head = docToSource(meta, source, active.view, range.head);
      if (!active.syncing) {
        this.host.changed(meta.blockId, source, anchor, head);
      }
      return;
    }
    if (update.selectionSet && !active.syncing) {
      const range = update.state.selection.main;
      const anchor = docToSource(meta, active.lastSource, active.view, range.anchor);
      const head = docToSource(meta, active.lastSource, active.view, range.head);
      this.host.selected(meta.blockId, anchor, head);
    }
  }

  focusAndSelect(anchor: number, head: number): boolean {
    const active = this.active;
    if (!active) return false;
    const start = sourceToDoc(active.view, active.meta, active.lastSource, anchor);
    const end = sourceToDoc(active.view, active.meta, active.lastSource, head);
    active.syncing = true;
    try {
      active.view.dispatch({
        selection: { anchor: start, head: end },
        scrollIntoView: true,
      });
    } finally {
      active.syncing = false;
    }
    active.view.focus();
    return true;
  }

  refresh(): void { this.active?.view.requestMeasure(); }

  destroy(): void {
    const active = this.active;
    if (!active) return;
    this.active = null;
    active.view.destroy();
    if (active.wrapper.isConnected) active.wrapper.remove();
  }
}
