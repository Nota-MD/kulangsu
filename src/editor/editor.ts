import { cloneDocument, ensureDocument, findBlock, serializeDocument } from "../model/document.ts";
import type { EditorHandle, EditorOptions } from "./editor-types.ts";
export type { EditorHandle, EditorOptions } from "./editor-types.ts";
import { createImageLoadStore, type ImageLoadStore } from "../render/image-load.ts";
import type { DocumentModel, EditorHost, EditorSnapshot, ImageRoot, SourceSelection } from "../model/types.ts";
import { parseDocument } from "../parse/block-parser.ts";
import { blockTagMatches, buildRenderContexts, createBlockElement, outlineEntries, updateBlockElement, type RenderContext } from "../render/block-renderer.ts";
import { expandedStartsForBlock } from "../render/expand.ts";
import { releasePreviewPanelLayout, syncPreviewPanelLayout } from "../render/preview-layout.ts";
import { blockTreeKey, renderBlockTree } from "../render/block-tree.ts";
import { isRawBlockType, usesDerivedView } from "../model/block-types.ts";
import { codeFenceInsertion, replaceBlockSource, toggleTask } from "./block-commands.ts";
import type { CodeEditorController } from "./code-editor.ts";
import { createCodeEditor } from "./code-editor-bridge.ts";
import { CodeLanguageController } from "./code-language.ts";
import { InputController } from "./input-controller.ts";
import { finishEditorFocusOut, sentenceFocusRange } from "./focus-actions.ts";
import { runTableToolbarAction } from "./table-ui.ts";
import { createTableDragController } from "./table-drag.ts";
import { promotePendingHeadings } from "./pending-heading.ts";
import { currentBlockSelection, currentDocumentSelection, focusBlock, setDomSelection, sourceSelectionAtPoint } from "./dom-selection.ts";
import { selectedSourceText } from "./range-commands.ts";
import { clearSelectionHighlight, syncSelectionHighlight } from "./select-all.ts";
import { countMarkdown, type WordCountStats } from "../text/word-count.ts";
import { exportHtml as renderExportHtml, type HtmlExportOptions } from "../export/html-export.ts";
import { handleKeyDown, type KeyboardHost } from "./keyboard.ts";
import { EditHistory } from "./undo.ts";
import { copyCodeForSelection } from "./code-commands.ts";
import { EditorSettings, resolveEditorSettings } from "./editor-settings.ts";
import { documentProfileFromBlocks } from "../model/document-profile.ts";
import { activateEditorLink } from "./link-actions.ts";
import { bindEditorEvents } from "./event-wiring.ts";
import { dispatchEditorCommand } from "./command-dispatch.ts";
import { applyThemeCss, applyThemeUrl } from "../theme/theme.ts";
import { handleMediaMouseDown } from "./media-actions.ts";
import { handleBlockClick } from "./click-actions.ts";
import { finishRawBlock } from "./delete-commands.ts";
import { CompositionSettler } from "./composition-actions.ts";
import { centerCaret } from "./typewriter.ts";
import type { EditorSettingsOptions } from "./editor-settings.ts";
import { copySourceSelection, handleEditorClipboard, handleEditorDrop, handleEditorPaste, insertPastedText, type ClipboardDeps } from "./clipboard-actions.ts";
import { buildEditorClipboardDeps } from "./editor-clipboard.ts";
import { pickLocalImageMarkdown } from "./image-actions.ts";
import { effectiveImageHost, executeImageAction } from "./image-controller.ts";
import type { ImageMenuRequest } from "./image-menu.ts";
import { handleEditorImageContextMenu, handleEditorImageDoubleClick } from "./image-events.ts";
import { KpLayoutController } from "./knuth-plass/controller.ts";
import { ReviewController, type ReviewMode } from "./review.ts";
import { selectionAtMarkdownOffset, selectionToMarkdownOffset } from "./markdown-offset.ts";
const rootOwners = new WeakMap<HTMLElement, symbol>();
class EditorController implements EditorHandle {
  private readonly root: HTMLElement; private readonly host: EditorHost; private readonly onChange?: (markdown: string) => void;
  private readonly history = new EditHistory(); private readonly keyHost: KeyboardHost;
  private readonly blockElements = new Map<string, HTMLElement>(); private readonly renderedKeys = new Map<string, string>();
  private readonly cleanups: Array<() => void> = [];
  private doc: DocumentModel; private lastSelection: SourceSelection | null = null; private composing = false;
  private restoringSelection = false; private treeKey = ""; private selectionTimer = 0; private showLineNumbers = false; private dragSelecting = false; private dragPending = false;
  private settings: EditorSettings; private readonly applyDocumentSettings: boolean;
  private readonly codeLanguage: CodeLanguageController;
  private readonly input: InputController; private readonly owner = Symbol("editor"); private readonly compositionSettler: CompositionSettler; private readonly rootAttrs = new Map<string, string | null>();
  private readonly imageLoadStore: ImageLoadStore = createImageLoadStore();
  private readonly documentDir?: string; private readonly imageRootUrl?: string; private readonly imageRoots?: ImageRoot[];
  private readonly onImageContextMenu?: (menu: ImageMenuRequest) => void; private imageCacheBust?: number;
  private readonly codeEditor: CodeEditorController; private readonly kp: KpLayoutController; private readonly review: ReviewController;
  constructor(options: EditorOptions) {
    this.root = options.root; this.host = options.host ?? {}; for (const name of ["id", "contenteditable", "spellcheck", "data-focus-scope"]) this.rootAttrs.set(name, this.root.getAttribute(name));
    this.onChange = options.onChange;
    this.showLineNumbers = Boolean(options.showLineNumbers);
    this.documentDir = options.documentDir ?? this.host.documentDir;
    this.imageRootUrl = options.imageRootUrl ?? this.host.rootUrl;
    this.imageRoots = options.imageRoots ?? this.host.imageRoots;
    this.onImageContextMenu = options.onImageContextMenu;
    const initial = parseDocument(options.initialMarkdown ?? "");
    this.applyDocumentSettings = options.applyDocumentSettings !== false;
    this.settings = new EditorSettings(this.root, resolveEditorSettings(initial.blocks, options));
    this.root.classList.add("ne-editor");
    this.root.id = "write"; rootOwners.set(this.root, this.owner);
    this.compositionSettler = new CompositionSettler({ root: this.root, lastSelection: () => this.lastSelection, blockElements: () => this.blockElements, doc: () => this.doc, applySourceChange: (blockId, newSource, anchor, head, keepType) => { this.applySourceChange(blockId, newSource, anchor, head, keepType); }, setComposing: (value) => { this.composing = value; } });
    this.codeLanguage = new CodeLanguageController({
      doc: () => this.doc, lastSelection: () => this.lastSelection,
      applyOutcome: (o) => this.applyCommandOutcome(o),
      applyWithoutFocus: (o) => this.applyCommandOutcomeWithoutFocus(o), applySelection: (s) => this.applySelection(s), blockElement: (blockId) => this.blockElements.get(blockId) ?? null,
      rememberLanguage: (language) => this.settings.rememberCodeLanguage(language), popupEnabled: () => this.settings.codeLanguagePicker,
    });
    this.input = new InputController({
      root: this.root, composing: () => this.composing,
      doc: () => this.doc, lastSelection: () => this.lastSelection, currentSelection: () => this.currentSelection(),
      blockElements: () => this.blockElements, undo: () => { this.undo(); }, redo: () => { this.redo(); },
      recordInput: () => { this.history.record(this.snapshot(), "input"); }, replaceSelection: (text, caret) => this.replaceSelectionText(text, caret),
      applySourceChange: (blockId, newSource, anchor, head, keepType) => { this.applySourceChange(blockId, newSource, anchor, head, keepType); },
      handleLanguageInput: (event) => { this.codeLanguage.handleInput(event); },
    });
    this.keyHost = {
      root: this.root, isComposing: () => this.composing,
      doc: () => this.doc, lastSelection: () => this.lastSelection, currentSelection: () => this.currentSelection(),
      setLastSelection: (s) => { this.lastSelection = s; }, renderSelection: (s, expandAll) => { this.renderBlocks(s, false, expandAll); },
      applySelection: (selection) => this.applySelection(selection), applyOutcome: (outcome) => this.applyCommandOutcome(outcome),
      recordInput: () => { this.history.record(this.snapshot(), "input"); }, replaceSelection: (text, caret) => this.replaceSelectionText(text, caret),
      clearSelection: () => this.clearSelectionRange(), undo: () => { this.undo(); }, redo: () => { this.redo(); },
      codeIndentSize: () => this.settings.indentSize, defaultCodeLanguage: () => this.settings.defaultLanguageForNewCode(),
      autoCorrect: () => this.settings.autoCorrect, autoPair: () => this.settings.autoPair, htmlTagAutocomplete: () => this.settings.htmlTagAutocomplete,
      smartQuotes: () => this.settings.smartInputQuotes(), smartDashes: () => this.settings.smartInputDashes(),
      smartDoubleQuoteStyle: () => this.settings.smartDoubleQuoteStyle, smartSingleQuoteStyle: () => this.settings.smartSingleQuoteStyle,
      smartDashStyle: () => this.settings.smartDashStyle, copyAsMarkdown: () => { void copySourceSelection(this.root, this.doc); },
      pastePlainText: () => { void navigator.clipboard.readText().then((text) => { insertPastedText(text, this.clipboardDeps()); }).catch(() => undefined); },
    };
    this.codeEditor = createCodeEditor({
      codeEditor: () => this.codeEditor, doc: () => this.doc, lastSelection: () => this.lastSelection,
      setLastSelection: (s) => { this.lastSelection = s; }, record: (snapshot) => this.history.record(snapshot, "input"),
      setDoc: (doc) => { this.doc = doc; }, snapshot: () => this.snapshot(), emitChange: () => this.emitChange(),
      applyCommandOutcome: (outcome) => this.applyCommandOutcome(outcome), renderSelection: (target) => { this.renderBlocks(target, false); },
      applySelection: (selection) => this.applySelection(selection), blockElement: (id) => this.blockElements.get(id) ?? null,
      undo: () => { this.undo(); }, redo: () => { this.redo(); }, select: (blockId, offset) => { this.setSelection(blockId, offset, offset); },
    }); this.kp = new KpLayoutController({ root: this.root, enabled: () => this.settings.knuthPlass, composing: () => this.composing });
    this.review = new ReviewController({ root: this.root, sourceDoc: () => this.doc, documentDir: this.documentDir, imageRootUrl: this.imageRootUrl, imageRoots: this.imageRoots, smartRender: () => this.settings.smartRenderConfig() });
    this.root.setAttribute("contenteditable", "true");
    this.root.replaceChildren();
    if (options.themeCss) applyThemeCss(options.themeCss);
    if (options.themeUrl) void applyThemeUrl(options.themeUrl).catch(() => undefined);
    this.doc = ensureDocument(initial);
    const first = this.doc.blocks[0]!;
    this.lastSelection = { blockId: first.id, anchor: 0, head: 0 };
    this.renderBlocks(this.lastSelection, true);
    this.bindEvents();
    this.cleanups.push(createTableDragController({
      root: this.root, getDoc: () => this.doc, applyOutcome: (o) => this.applyCommandOutcome(o),
    }).destroy);
  }
  getMarkdown(): string { return serializeDocument(this.doc); }
  getDocument(): DocumentModel { return cloneDocument(this.doc); }
  setMarkdown(markdown: string): void { this.history.clear(); this.replaceMarkdown(markdown, false); }
  replaceDocument(markdown: string): boolean {
    this.history.record(this.snapshot(), "command");
    this.replaceMarkdown(markdown, true);
    return true;
  }
  showReview(proposedMarkdown: string, mode: ReviewMode = "diff"): void { this.review.show(proposedMarkdown, mode); }
  setReviewMode(mode: ReviewMode): void { this.review.setMode(mode); }
  closeReview(): void { this.review.close(); }
  private replaceMarkdown(markdown: string, preserveOffset: boolean): void {
    this.review.close();
    const previous = preserveOffset ? selectionToMarkdownOffset(this.doc, this.currentSelection() ?? this.lastSelection) : 0;
    clearSelectionHighlight(this.root);
    const parsed = parseDocument(markdown);
    if (this.applyDocumentSettings) this.settings.update(documentProfileFromBlocks(parsed.blocks).editor);
    this.doc = ensureDocument(parsed);
    const selection = preserveOffset ? selectionAtMarkdownOffset(this.doc, previous) : (() => { const first = this.doc.blocks[0]!; return { blockId: first.id, anchor: 0, head: 0 }; })();
    this.lastSelection = selection;
    this.renderBlocks(selection, true);
    this.applySelection(selection);
    this.emitChange();
  }
  setShowLineNumbers(enabled: boolean): void {
    if (this.showLineNumbers === enabled) return;
    this.showLineNumbers = enabled; this.renderBlocks(this.lastSelection, true);
  }
  setCodeLineWrap(enabled: boolean): void {
    this.settings.setLineWrap(enabled);
  }
  setCodeIndentSize(size: number): void {
    this.settings.setIndentSize(size);
  }
  updateSettings(options: Partial<EditorSettingsOptions>): void {
    const previousStrict = this.settings.strictMode;
    this.settings.update(options);
    if (options.strictMode !== undefined && options.strictMode !== previousStrict) {
      this.setMarkdown(this.getMarkdown());
      return;
    }
    this.renderBlocks(this.lastSelection, true);
  }
  copyCode(): Promise<boolean> {
    const selection = this.currentSelection() ?? this.lastSelection;
    return copyCodeForSelection(this.doc, selection);
  }
  exportHtml(options: Omit<HtmlExportOptions, "markdown" | "doc"> = {}): Promise<string> {
    return renderExportHtml({ ...this.settings.smartExportOptions(), ...options, markdown: this.getMarkdown() });
  }
  getOutline(): Array<{ blockId: string; level: number; text: string; slug: string }> {
    return outlineEntries(this.doc.blocks);
  }
  getWordCount(selectionOnly = false): WordCountStats {
    if (selectionOnly) {
      const range = currentDocumentSelection(this.root);
      const selected = range ? selectedSourceText(this.doc, range) : null;
      if (selected !== null) return countMarkdown(selected);
    }
    return countMarkdown(serializeDocument(this.doc));
  }
  async insertLocalImages(): Promise<boolean> {
    const markdown = await pickLocalImageMarkdown(this.host);
    if (!markdown) return false;
    this.history.record(this.snapshot(), "command");
    this.replaceSelectionText(markdown);
    this.emitChange();
    return true;
  }
  async runImageAction(action: string): Promise<boolean> {
    const selection = this.currentSelection() ?? this.lastSelection; if (!selection) return false;
    const result = await executeImageAction({ doc: this.doc, selection, host: effectiveImageHost(this.host, { documentDir: this.documentDir, imageRootUrl: this.imageRootUrl, imageRoots: this.imageRoots }) }, action);
    if (!result.handled) return false;
    if (result.outcome) this.applyCommandOutcome(result.outcome);
    else if (result.sourceChange) {
      const c = result.sourceChange; this.history.record(this.snapshot(), "command");
      this.applySourceChange(c.blockId, c.newSource, c.anchor, c.head);
    }
    return true;
  }
  refreshImages(): void {
    this.imageCacheBust = Date.now();
    this.imageLoadStore.reset();
    this.renderBlocks(this.lastSelection, true);
  }
  focus(): void {
    const selection = this.lastSelection ?? { blockId: this.doc.blocks[0]!.id, anchor: 0, head: 0 };
    this.applySelection(selection);
  }
  getSelection(): SourceSelection | null {
    return this.currentSelection() ?? this.lastSelection;
  }
  setSelection(blockId: string, anchor: number, head = anchor): boolean {
    if (!findBlock(this.doc, blockId)) return false;
    const selection = { blockId, anchor, head };
    this.renderBlocks(selection);
    this.applySelection(selection);
    return true;
  }
  undo(): boolean {
    const previous = this.history.undo(this.snapshot());
    if (!previous) return false;
    this.restoreSnapshot(previous);
    return true;
  }
  redo(): boolean {
    const next = this.history.redo(this.snapshot());
    if (!next) return false;
    this.restoreSnapshot(next);
    return true;
  }
  runCommand(name: string, payload?: unknown): boolean {
    if (name === "copyCode") {
      void this.copyCode();
      return true;
    }
    const selection = this.currentSelection() ?? this.lastSelection;
    if (!selection) return false;
    return dispatchEditorCommand(name, payload, {
      doc: this.doc, selection, undo: () => this.undo(), redo: () => this.redo(), focus: () => this.focus(),
      setMarkdown: (markdown) => this.setMarkdown(markdown), apply: (outcome) => this.applyCommandOutcome(outcome),
      select: (next) => { this.setSelection(next.blockId, next.anchor, next.head); },
    });
  }
  destroy(): void {
    clearSelectionHighlight(this.root); this.kp.destroy(); this.review.destroy();
    this.codeEditor.destroy();
    this.compositionSettler.cancel(); this.clearSelectionTimer();
    this.codeLanguage.destroy(); this.input.destroy();
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    if (rootOwners.get(this.root) === this.owner) { rootOwners.delete(this.root); this.root.replaceChildren(); this.root.classList.remove("ne-editor", "fences-no-line-wrapping", "ne-ignore-line-breaks", "ne-collapse-whitespace", "ne-focus-mode", "ne-first-line-indent"); this.root.style.removeProperty("--ne-code-indent"); for (const [name, value] of this.rootAttrs) { if (value === null) this.root.removeAttribute(name); else this.root.setAttribute(name, value); } }
    for (const element of this.blockElements.values()) releasePreviewPanelLayout(element);
    this.blockElements.clear();
    this.renderedKeys.clear();
  }
  private snapshot(): EditorSnapshot {
    return { markdown: serializeDocument(this.doc), selection: this.currentSelection() ?? this.lastSelection };
  }
  private restoreSnapshot(snapshot: EditorSnapshot): void {
    this.doc = ensureDocument(parseDocument(snapshot.markdown));
    const found = snapshot.selection ? findBlock(this.doc, snapshot.selection.blockId) : null;
    const selection: SourceSelection = found && snapshot.selection ? {
      blockId: snapshot.selection.blockId,
      anchor: Math.max(0, Math.min(found.source.length, snapshot.selection.anchor)),
      head: Math.max(0, Math.min(found.source.length, snapshot.selection.head)),
    } : { blockId: this.doc.blocks[0]!.id, anchor: 0, head: 0 };
    this.lastSelection = selection;
    this.renderBlocks(selection, false);
    this.applySelection(selection);
    this.input.refreshSuggestions();
    this.emitChange();
  }
  private emitChange(): void { this.onChange?.(serializeDocument(this.doc)); }
  private currentSelection(): SourceSelection | null { return this.codeEditor.selection() ?? currentBlockSelection(this.root); }
  private renderBlocks(selection: SourceSelection | null, force = false, expandAll = false): boolean {
    const wanted = new Set<string>(); const kpBlocks: HTMLElement[] = [];
    let changed = false;
    this.codeEditor.beforeRender(selection, this.doc, force);
    const contexts = buildRenderContexts(this.doc.blocks);
    for (const block of this.doc.blocks) {
      wanted.add(block.id);
      if (this.codeEditor.shouldSkip(block.id)) continue;
      let element = this.blockElements.get(block.id);
      if (!element || !blockTagMatches(element, block)) {
        const replacement = createBlockElement(block);
        if (element?.parentNode) element.replaceWith(replacement);
        this.blockElements.set(block.id, replacement);
        element = replacement;
        changed = true; kpBlocks.push(element);
      }
      const effectiveRootUrl = this.imageRootUrl ?? contexts.rootUrl;
      const effectiveRoots = this.imageRoots ?? contexts.imageRoots;
      const context: RenderContext = {
        definitions: contexts.definitions,
        headings: contexts.headings,
        alertKind: contexts.alertKinds.get(block.id) ?? null,
        rowHeaders: contexts.rowHeaders.get(block.id) ?? false,
        footnotes: contexts.footnotes,
        smartRender: this.settings.smartRenderConfig() ?? undefined,
        showLineNumbers: this.showLineNumbers,
        rootUrl: contexts.rootUrl,
        imageRoots: effectiveRoots,
        imageDocumentDir: this.documentDir,
        imageRootUrl: effectiveRootUrl,
        imageCacheBust: this.imageCacheBust,
        imageLoadStore: this.imageLoadStore,
        imageResolver: this.host.resolveImageUrl,
        blockId: block.id,
        focused: selection?.blockId === block.id, anchor: selection?.blockId === block.id ? selection.anchor : undefined,
        focusRange: this.settings.focusMode && this.settings.focusScope === "sentence" &&
          selection?.blockId === block.id ? sentenceFocusRange(block, selection.anchor) : undefined,
      };
      const expanded = expandedStartsForBlock(block, selection, context, expandAll);
      const active =
        selection?.blockId === block.id &&
        (usesDerivedView(block) || block.type === "code");
      const key = JSON.stringify([
        block.type, block.source, block.attrs,
        Array.from(expanded).sort((a, b) => a - b), active,
        context.alertKind, context.rowHeaders, contexts.definitionsKey, contexts.rootUrl,
        JSON.stringify(context.imageRoots ?? []), context.focused, context.focusRange,
        this.imageRootUrl ?? "", this.documentDir ?? "", this.imageCacheBust ?? 0,
        this.imageLoadStore.epoch,
        this.showLineNumbers, block.type === "table" ? (context.anchor ?? -1) : -1,
        block.type === "toc" || block.type === "heading"
          ? contexts.headingsKey
          : "",
      ]);
      if (force || this.renderedKeys.get(block.id) !== key) {
        updateBlockElement(element, block, expanded, active, context);
        this.renderedKeys.set(block.id, key);
        changed = true; kpBlocks.push(element);
      }
      syncPreviewPanelLayout(element);
    }
    for (const [id, element] of Array.from(this.blockElements.entries())) {
      if (!wanted.has(id)) {
        releasePreviewPanelLayout(element);
        element.remove();
        this.blockElements.delete(id);
        this.renderedKeys.delete(id);
        changed = true;
      }
    }
    const treeKey = blockTreeKey(this.doc.blocks);
    if (treeKey !== this.treeKey) {
      renderBlockTree(this.root, this.doc.blocks, this.blockElements);
      this.treeKey = treeKey;
      changed = true;
    }
    this.codeEditor.afterRender(selection, this.doc, {
      lineNumbers: this.showLineNumbers,
      lineWrap: !this.root.classList.contains("fences-no-line-wrapping"),
      indentSize: this.settings.indentSize,
      readOnly: this.root.getAttribute("contenteditable") === "false",
    });
    this.codeLanguage.updateSuggest(selection); this.kp.update(kpBlocks);
    return changed;
  }
  private handleKeyDownEvent(event: KeyboardEvent): void {
    if (this.composing || event.isComposing || this.review.isActive()) return;
    if (this.codeLanguage.handleKeyDownEvent(event)) return;
    if (event.defaultPrevented || this.codeEditor.contains(event.target)) return;
    handleKeyDown(event, this.keyHost);
  }
  private clearSelectionTimer(): void {
    if (this.selectionTimer) {
      window.clearTimeout(this.selectionTimer);
      this.selectionTimer = 0;
    }
  }
  private applySelection(selection: SourceSelection): void {
    this.clearSelectionTimer();
    this.lastSelection = selection;
    const element = this.blockElements.get(selection.blockId);
    if (!element) return;
    this.restoringSelection = true;
    if (this.codeEditor.activeBlockId() === selection.blockId) {
      this.codeEditor.focusAndSelect(selection.anchor, selection.head);
    } else {
      focusBlock(element);
      setDomSelection(element, selection.anchor, selection.head);
    }
    if (this.settings.typewriterMode) centerCaret();
    window.setTimeout(() => { this.restoringSelection = false; }, 0);
  }
  private applySourceChange(
    blockId: string,
    newSource: string,
    anchor: number,
    head: number,
    keepType = false,
  ): void {
    const outcome = replaceBlockSource(this.doc, blockId, newSource, anchor, {
      keepType, pendingHeading: true,
    });
    this.doc = outcome.doc;
    let selection = outcome.selection;
    if (selection.blockId === blockId && head !== anchor) {
      const clamp = (value: number) => Math.max(0, Math.min(newSource.length, value));
      selection = { blockId, anchor: clamp(anchor), head: clamp(head) };
    }
    this.lastSelection = selection;
    this.renderBlocks(selection, false);
    this.applySelection(selection);
    this.input.refreshSuggestions();
    this.emitChange();
  }
  private applyCommandOutcome(outcome: {
    doc: DocumentModel;
    selection: SourceSelection;
  }): void {
    this.history.record(this.snapshot(), "command");
    this.doc = outcome.doc;
    this.lastSelection = outcome.selection;
    this.renderBlocks(outcome.selection, false);
    this.applySelection(outcome.selection);
    this.input.refreshSuggestions();
    this.emitChange();
  }
  private applyCommandOutcomeWithoutFocus(outcome: {
    doc: DocumentModel;
    selection: SourceSelection;
  }): void {
    this.history.record(this.snapshot(), "command");
    this.doc = outcome.doc;
    this.lastSelection = outcome.selection;
    this.renderBlocks(outcome.selection, false);
    this.input.refreshSuggestions();
    this.emitChange();
  }
  private replaceSelectionText(text: string, caret = text.length): void {
    const selection = this.currentSelection() ?? this.lastSelection;
    if (!selection) return;
    const block = findBlock(this.doc, selection.blockId);
    if (!block) return;
    const from = Math.min(selection.anchor, selection.head);
    const to = Math.max(selection.anchor, selection.head);
    const inserted =
      block.type === "code" || block.type === "math"
        ? codeFenceInsertion(block.source, from, text)
        : text;
    const next = `${block.source.slice(0, from)}${inserted}${block.source.slice(to)}`;
    const offset = from + Math.min(caret, inserted.length);
    this.applySourceChange(
      block.id,
      next,
      offset,
      offset,
      isRawBlockType(block.type),
    );
  }
  private clearSelectionRange(): boolean {
    const selection = this.currentSelection() ?? this.lastSelection;
    if (!selection || selection.anchor === selection.head) return false;
    const block = findBlock(this.doc, selection.blockId);
    if (!block) return false;
    const from = Math.min(selection.anchor, selection.head);
    const to = Math.max(selection.anchor, selection.head);
    this.history.record(this.snapshot(), "input");
    const next = `${block.source.slice(0, from)}${block.source.slice(to)}`;
    this.applySourceChange(
      block.id,
      next,
      from,
      from,
      isRawBlockType(block.type),
    );
    return true;
  }
  private bindEvents(): void {
    this.cleanups.push(
      bindEditorEvents(this.root, {
        beforeInput: (event) => {
          if (this.review.isActive()) { event.preventDefault(); return; }
          if (!this.codeEditor.contains(event.target)) this.input.handleBeforeInput(event);
        },
        input: (event) => {
          if (!this.codeEditor.contains(event.target)) this.input.handleInput(event);
        },
        keyDown: (event) => this.handleKeyDownEvent(event),
        copy: (event) => {
          if (!this.codeEditor.contains(event.target)) handleEditorClipboard(event, false, this.clipboardDeps());
        },
        cut: (event) => {
          if (!this.codeEditor.contains(event.target)) handleEditorClipboard(event, true, this.clipboardDeps());
        },
        paste: (event) => {
          if (!this.composing && !this.codeEditor.contains(event.target)) handleEditorPaste(event, this.clipboardDeps());
        },
        compositionStart: (event) => {
          if (this.codeEditor.contains(event.target)) return;
          this.compositionSettler.begin(); this.composing = true; this.history.record(this.snapshot(), "input");
        },
        compositionUpdate: (event) => {
          if (!this.codeEditor.contains(event.target)) this.compositionSettler.update(event.data ?? "");
        },
        compositionEnd: (event) => {
          if (!this.codeEditor.contains(event.target)) this.compositionSettler.end(event.data ?? "");
        },
        selectionChange: () => this.handleSelectionChange(),
        mouseDown: (event) => { if (event.button === 0) { this.dragSelecting = true; this.dragPending = false; } handleMediaMouseDown(event); },
        click: (event) => this.handleClick(event),
        contextMenu: (event) => handleEditorImageContextMenu(event, { root: this.root, doc: this.doc, host: effectiveImageHost(this.host, { documentDir: this.documentDir, imageRootUrl: this.imageRootUrl, imageRoots: this.imageRoots }), select: (s) => this.setSelection(s.blockId, s.anchor, s.head), onImageContextMenu: this.onImageContextMenu, runAction: (action) => this.runImageAction(action) }),
        doubleClick: (event) => handleEditorImageDoubleClick(event, { doc: this.doc, select: (s) => this.setSelection(s.blockId, s.anchor, s.head) }),
        focusOut: (event) => {
          const activeBlock = this.blockElements.get(this.codeEditor.activeBlockId() ?? "");
          if (event.relatedTarget instanceof Node && activeBlock?.contains(event.relatedTarget)) return;
          finishEditorFocusOut(event, this.codeLanguage, this.root, { composing: () => this.composing, clearTimer: () => this.clearSelectionTimer(), render: () => this.renderBlocks(null, false) });
        },
        dragOver: (event) => { if ((this.host.saveImageFile || this.host.placeImage) && event.dataTransfer?.types.includes("Files")) event.preventDefault(); },
        drop: (event) => {
          if (this.composing) return;
          const point = sourceSelectionAtPoint(this.root, event.clientX, event.clientY); if (point) this.setSelection(point.blockId, point.anchor, point.head);
          handleEditorDrop(event, this.clipboardDeps());
        },
      }),
    );
    document.addEventListener("mouseup", this.endDrag); window.addEventListener("blur", this.endDrag);
    this.cleanups.push(() => { document.removeEventListener("mouseup", this.endDrag); window.removeEventListener("blur", this.endDrag); });
  }
  private readonly endDrag = (): void => { if (!this.dragSelecting) return; this.dragSelecting = false; if (this.dragPending) { this.dragPending = false; this.handleSelectionChange(); } };
  private clipboardDeps(): ClipboardDeps {
    return buildEditorClipboardDeps({
      doc: this.doc, root: this.root, host: this.host,
      documentDir: this.documentDir, imageRootUrl: this.imageRootUrl,
      imageRoots: this.imageRoots,
      recordCommand: () => { this.history.record(this.snapshot(), "command"); },
      applyOutcome: (outcome) => this.applyCommandOutcome(outcome),
      replaceSelection: (text) => this.replaceSelectionText(text),
      emitChange: () => this.emitChange(),
      insertImageText: (text) => { this.history.record(this.snapshot(), "command"); this.replaceSelectionText(text); this.emitChange(); },
    });
  }
  private handleSelectionChange(): void {
    if (syncSelectionHighlight(this.root)) {
      this.clearSelectionTimer();
      const blockSelection = currentBlockSelection(this.root);
      if (blockSelection && findBlock(this.doc, blockSelection.blockId)) {
        this.lastSelection = blockSelection;
      }
      return;
    }
    if (this.restoringSelection || this.composing || this.codeEditor.isFocused() || this.codeLanguage.isLanguageInputFocused()) return;
    const selection = currentBlockSelection(this.root);
    if (!selection || !findBlock(this.doc, selection.blockId)) return;
    this.lastSelection = selection;
    this.clearSelectionTimer();
    if (this.dragSelecting) { this.dragPending = true; return; }
    this.selectionTimer = window.setTimeout(() => {
      this.selectionTimer = 0;
      if (this.restoringSelection || this.composing) return;
      const latest = currentBlockSelection(this.root);
      if (!latest || !findBlock(this.doc, latest.blockId)) return;
      this.lastSelection = latest; if (promotePendingHeadings(this.doc, latest.blockId)) this.history.record(this.snapshot(), "command");
      if (!this.renderBlocks(latest, false)) return;
      const element = this.blockElements.get(latest.blockId);
      if (!element) return;
      this.restoringSelection = true;
      if (this.codeEditor.activeBlockId() === latest.blockId) {
        this.codeEditor.focusAndSelect(latest.anchor, latest.head);
      } else {
        focusBlock(element);
        setDomSelection(element, latest.anchor, latest.head);
      }
      if (this.settings.typewriterMode) centerCaret();
      window.setTimeout(() => { this.restoringSelection = false; }, 0);
    }, 10);
  }
  private handleClick(event: MouseEvent): void {
    handleBlockClick(event, {
      doc: this.doc,
      host: this.host,
      select: (s) => this.setSelection(s.blockId, s.anchor, s.head),
      toggleTask: (blockId) => this.toggleTask(blockId),
      activateLink: (href) => activateEditorLink(this.doc, this.host, this.blockElements, href, (blockId, anchor, head) => this.setSelection(blockId, anchor, head)),
      tableAction: (action) => { runTableToolbarAction(action, this.currentSelection() ?? this.lastSelection, (name, payload) => this.runCommand(name, payload), this.doc); },
      record: () => { this.history.record(this.snapshot(), "command"); },
      applySource: (plan) => { this.applySourceChange(plan.blockId, plan.newSource, plan.anchor, plan.head); },
      hasBlock: (blockId) => Boolean(findBlock(this.doc, blockId)),
      finishRawBlock: (blockId) => { const outcome = finishRawBlock(this.doc, blockId); if (outcome) this.applyCommandOutcome(outcome); },
    });
  }
  private toggleTask(blockId: string): void {
    const outcome = toggleTask(this.doc, blockId, this.currentSelection() ?? this.lastSelection ?? { blockId, anchor: 0, head: 0 });
    if (outcome) this.applyCommandOutcome(outcome);
  }
}
export function createEditor(options: EditorOptions): EditorHandle {
  return new EditorController(options);
}
