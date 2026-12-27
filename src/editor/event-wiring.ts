export interface EditorEventHandlers {
  beforeInput(event: InputEvent): void;
  input(event: Event): void;
  keyDown(event: KeyboardEvent): void;
  copy(event: ClipboardEvent): void;
  cut(event: ClipboardEvent): void;
  paste(event: ClipboardEvent): void;
  compositionStart(event: CompositionEvent): void;
  compositionUpdate(event: CompositionEvent): void;
  compositionEnd(event: CompositionEvent): void;
  selectionChange(): void;
  mouseDown(event: MouseEvent): void;
  click(event: MouseEvent): void;
  contextMenu(event: MouseEvent): void;
  doubleClick(event: MouseEvent): void;
  focusOut(event: FocusEvent): void;
  dragOver(event: DragEvent): void;
  drop(event: DragEvent): void;
}

export function bindEditorEvents(
  root: HTMLElement,
  handlers: EditorEventHandlers,
): () => void {
  const onBeforeInput = (event: Event) =>
    handlers.beforeInput(event as InputEvent);
  const onInput = (event: Event) => handlers.input(event);
  const onKeyDown = (event: Event) =>
    handlers.keyDown(event as KeyboardEvent);
  const onCopy = (event: Event) => handlers.copy(event as ClipboardEvent);
  const onCut = (event: Event) => handlers.cut(event as ClipboardEvent);
  const onPaste = (event: Event) => handlers.paste(event as ClipboardEvent);
  const onCompositionStart = (event: Event) =>
    handlers.compositionStart(event as CompositionEvent);
  const onCompositionUpdate = (event: Event) =>
    handlers.compositionUpdate(event as CompositionEvent);
  const onCompositionEnd = (event: Event) =>
    handlers.compositionEnd(event as CompositionEvent);
  const onSelectionChange = () => handlers.selectionChange();
  const onMouseDown = (event: Event) =>
    handlers.mouseDown(event as MouseEvent);
  const onClick = (event: Event) => handlers.click(event as MouseEvent);
  const onContextMenu = (event: Event) =>
    handlers.contextMenu(event as MouseEvent);
  const onDoubleClick = (event: Event) =>
    handlers.doubleClick(event as MouseEvent);
  const onFocusOut = (event: Event) =>
    handlers.focusOut(event as FocusEvent);
  const onDragOver = (event: Event) =>
    handlers.dragOver(event as DragEvent);
  const onDrop = (event: Event) => handlers.drop(event as DragEvent);

  root.addEventListener("beforeinput", onBeforeInput);
  root.addEventListener("input", onInput);
  root.addEventListener("keydown", onKeyDown);
  root.addEventListener("copy", onCopy);
  root.addEventListener("cut", onCut);
  root.addEventListener("paste", onPaste);
  root.addEventListener("compositionstart", onCompositionStart);
  root.addEventListener("compositionupdate", onCompositionUpdate);
  root.addEventListener("compositionend", onCompositionEnd);
  root.addEventListener("mousedown", onMouseDown);
  root.addEventListener("click", onClick);
  root.addEventListener("contextmenu", onContextMenu);
  root.addEventListener("dblclick", onDoubleClick);
  root.addEventListener("focusout", onFocusOut);
  root.addEventListener("dragover", onDragOver);
  root.addEventListener("drop", onDrop);
  document.addEventListener("selectionchange", onSelectionChange);

  return () => {
    root.removeEventListener("beforeinput", onBeforeInput);
    root.removeEventListener("input", onInput);
    root.removeEventListener("keydown", onKeyDown);
    root.removeEventListener("copy", onCopy);
    root.removeEventListener("cut", onCut);
    root.removeEventListener("paste", onPaste);
    root.removeEventListener("compositionstart", onCompositionStart);
    root.removeEventListener("compositionupdate", onCompositionUpdate);
    root.removeEventListener("compositionend", onCompositionEnd);
    root.removeEventListener("mousedown", onMouseDown);
    root.removeEventListener("click", onClick);
    root.removeEventListener("contextmenu", onContextMenu);
    root.removeEventListener("dblclick", onDoubleClick);
    root.removeEventListener("focusout", onFocusOut);
    root.removeEventListener("dragover", onDragOver);
    root.removeEventListener("drop", onDrop);
    document.removeEventListener("selectionchange", onSelectionChange);
  };
}
