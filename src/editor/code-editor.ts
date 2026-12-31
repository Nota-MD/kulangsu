import { EditorState, Prec } from "@codemirror/state";
import { defaultKeymap } from "@codemirror/commands";
import {
  EditorView, ViewPlugin, drawSelection, gutter, highlightActiveLine, keymap,
  type Command, type DecorationSet, type ViewUpdate,
} from "@codemirror/view";
import { fenceHeaderParts } from "../model/markers.ts";
import { isDiagramBlock, isMathFenceBlock } from "../model/block-types.ts";
import type { BlockNode, DocumentModel, SourceSelection } from "../model/types.ts";
import { parseFenceNumberOptions } from "../render/code-highlight.ts";
import { codeInputExtensions } from "./code-editor-input.ts";
import { codeCaretExtension } from "./code-caret.ts";
import {
  NumberMarker, SpacerMarker, buildDecorations, docToSource, readMeta,
  reconstructSource, sourceToDoc, syncCompatClasses, type CodeMeta,
} from "./code-editor-shared.ts";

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
  exitTail(blockId: string): boolean;
  undo(): void;
  redo(): void;
  select(blockId: string, offset: number): void;
  changed(
    blockId: string,
    source: string,
    anchor: number,
    head: number,
  ): void;
  selected(blockId: string, anchor: number, head: number): void;
}

interface CodeView {
  blockId: string;
  element: HTMLElement;
  wrapper: HTMLElement;
  view: EditorView;
  meta: CodeMeta;
  lastSource: string;
  syncing: boolean;
  configKey: string;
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


function viewConfigKey(block: BlockNode, config: CodeEditorConfig): string {
  return JSON.stringify([
    block.source,
    block.attrs.lang ?? "",
    block.attrs.info ?? "",
    config.lineNumbers ?? false,
    config.lineWrap ?? false,
    config.readOnly ?? false,
  ]);
}

export class CodeEditorController {
  private active: CodeView | null = null;
  private readonly previews = new Map<string, CodeView>();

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
    const meta = active.meta;
    const source = active.lastSource;
    const range = active.view.state.selection.main;
    const anchor = docToSource(meta, source, active.view, range.anchor);
    const head = docToSource(meta, source, active.view, range.head);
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
      this.destroyActive();
    }
  }

  shouldSkip(blockId: string): boolean {
    return this.active?.blockId === blockId;
  }

  afterRender(selection: SourceSelection | null, doc: DocumentModel, config: CodeEditorConfig): void {
    const active = this.active;
    if (active && selection?.blockId === active.blockId) {
      syncCompatClasses(active.wrapper);
    } else {
      if (active) this.destroyActive();
      if (selection) {
        const block = doc.blocks.find((item) => item.id === selection.blockId);
        if (block && block.type === "code" && !fenceHeaderParts(block.source)) {
          const element = this.host.blockElement(block.id);
          if (element && element.tagName === "PRE") {
            const meta = readMeta(block);
            if (meta) this.mount(block, element, meta, config, true);
          }
        }
      }
    }
    this.syncPreviews(doc, selection, config);
  }

  private isCodeBlock(block: BlockNode): boolean {
    return block.type === "code" && !fenceHeaderParts(block.source) &&
      !isDiagramBlock(block) && !isMathFenceBlock(block);
  }

  private syncPreviews(
    doc: DocumentModel,
    selection: SourceSelection | null,
    config: CodeEditorConfig,
  ): void {
    const wanted = new Map<string, BlockNode>();
    for (const block of doc.blocks) {
      if (!this.isCodeBlock(block) || selection?.blockId === block.id) continue;
      wanted.set(block.id, block);
    }
    for (const [blockId, view] of Array.from(this.previews.entries())) {
      const block = wanted.get(blockId);
      if (
        !block || view.element !== this.host.blockElement(blockId) ||
        !view.wrapper.isConnected ||
        view.lastSource !== block.source ||
        view.configKey !== viewConfigKey(block, config)
      ) {
        this.destroyPreview(blockId);
      }
    }
    for (const [blockId, block] of wanted) {
      if (this.previews.has(blockId)) continue;
      const element = this.host.blockElement(blockId);
      if (!element || element.tagName !== "PRE") continue;
      const meta = readMeta(block);
      if (!meta) continue;
      const view = this.mount(block, element, meta, config, false);
      if (view) {
        view.configKey = viewConfigKey(block, config);
        this.previews.set(blockId, view);
      }
    }
  }

  private lineNumbersFor(block: BlockNode, element: HTMLElement, config: CodeEditorConfig): boolean {
    const parsed = parseFenceNumberOptions(String(block.attrs.info ?? ""));
    return Boolean(config.lineNumbers) || parsed.lineNumbers ||
      element.classList.contains("md-fences-with-lineno") ||
      isDiagramBlock(block) || isMathFenceBlock(block);
  }

  private mount(
    block: BlockNode,
    element: HTMLElement,
    meta: CodeMeta,
    config: CodeEditorConfig,
    active: boolean,
  ): CodeView | null {
    const old = element.querySelector<HTMLElement>(":scope > .CodeMirror");
    if (!old) return null;
    const wrapper = document.createElement("div");
    wrapper.className = `CodeMirror cm-s-inner cm-s-null-scroll CodeMirror-wrap${active ? " CodeMirror-focused" : ""}`;
    wrapper.setAttribute("contenteditable", "false");
    old.replaceWith(wrapper);
    const parsed = parseFenceNumberOptions(String(block.attrs.info ?? ""));
    const lineNumbers = this.lineNumbersFor(block, element, config);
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
    const editable = active && !config.readOnly;
    const stayInside = isMathFenceBlock(block); const extensions = [
      EditorView.lineWrapping,
      EditorState.readOnly.of(!editable),
      EditorView.editable.of(editable),
      EditorView.contentAttributes.of({
        class: "CodeMirror-lines CodeMirror-code",
        spellcheck: "false",
      }),
      decorationPlugin,
    ];
    if (active) {
      const indentText = "\t";
      extensions.push(
        drawSelection(),
        codeCaretExtension(),
        codeInputExtensions({
          language: meta.lang,
          indentText,
          tabSize: config.indentSize ?? 4,
          exitTail: () => self.host.exitTail(meta.blockId),
        }),
        keymap.of(defaultKeymap),
        highlightActiveLine(),
        EditorView.updateListener.of((update) => {
          self.onUpdate(meta, wrapper, update);
        }),
        Prec.highest(keymap.of([
          { key: "ArrowUp", run: (view) => self.boundaryUp(view, meta.blockId, stayInside) },
          { key: "ArrowDown", run: (view) => self.boundaryDown(view, meta.blockId, stayInside) },
          { key: "ArrowLeft", run: (view) => {
            const range = view.state.selection.main;
            if (range.empty && range.head === 0) {
              if (stayInside) return true;
              return self.host.leave(meta.blockId, "up");
            }
            return false;
          } },
          { key: "ArrowRight", run: (view) => {
            const range = view.state.selection.main;
            if (range.empty && range.head === view.state.doc.length) {
              if (stayInside) return true;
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
      );
    }
    if (lineNumbers) {
      const codeLines = meta.value === "" ? 1 : meta.value.split("\n").length;
      const digits = String(firstLine + codeLines - 1).length;
      const spacerWidth = `${Math.max(2, digits + 1)}ch`;
      extensions.push(
        gutter({
          class: "CodeMirror-gutter CodeMirror-linenumbers",
          lineMarker: (view, line) =>
            new NumberMarker(String(firstLine + view.state.doc.lineAt(line.from).number - 1)),
          initialSpacer: () => new SpacerMarker(spacerWidth),
          lineMarkerChange: () => true,
        }),
      );
    }
    const state = EditorState.create({ doc: meta.value, extensions });
    const view = new EditorView({ state, parent: wrapper });
    syncCompatClasses(wrapper);
    if (!active) {
      wrapper.addEventListener("mousedown", (event) => {
        if (event.button !== 0) return;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        event.preventDefault();
        event.stopPropagation();
        this.host.select(block.id, docToSource(meta, block.source, view, pos ?? 0));
      });
    }
    const mounted: CodeView = {
      blockId: meta.blockId,
      element,
      wrapper,
      view,
      meta,
      lastSource: block.source,
      syncing: false,
      configKey: "",
    };
    if (active) this.active = mounted;
    return mounted;
  }

  private boundaryUp(view: EditorView, blockId: string, stayInside = false): boolean {
    const range = view.state.selection.main;
    if (!range.empty) return false;
    if (view.state.doc.lineAt(range.head).number !== 1) return false;
    if (stayInside) return true;
    return this.host.leave(blockId, "up");
  }

  private boundaryDown(view: EditorView, blockId: string, stayInside = false): boolean {
    const range = view.state.selection.main;
    if (!range.empty) return false;
    if (view.state.doc.lineAt(range.head).number !== view.state.doc.lines) {
      return false;
    }
    if (stayInside) return true;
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

  refresh(): void {
    this.active?.view.requestMeasure();
    for (const view of this.previews.values()) view.view.requestMeasure();
  }

  private destroyActive(): void {
    const active = this.active;
    if (!active) return;
    this.active = null;
    active.view.destroy();
    if (active.wrapper.isConnected) active.wrapper.remove();
  }

  private destroyPreview(blockId: string): void {
    const view = this.previews.get(blockId);
    if (!view) return;
    this.previews.delete(blockId);
    view.view.destroy();
    if (view.wrapper.isConnected) view.wrapper.remove();
  }

  destroy(): void {
    this.destroyActive();
    for (const blockId of Array.from(this.previews.keys())) {
      this.destroyPreview(blockId);
    }
  }
}
