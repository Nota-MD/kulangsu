import type { BlockNode } from "../model/types.ts";
import { parseTableBlockForAttrs, type TableRowSpan } from "../parse/table.ts";
import { lexInline } from "../parse/inline-lexer.ts";
import { renderInline, type InlineRenderOptions } from "./inline-render.ts";
import type { RenderContext } from "./block-renderer.ts";
import type { ImageRoot } from "./root-url.ts";

function hiddenMeta(doc: Document, text: string): HTMLSpanElement {
  const span = doc.createElement("span");
  span.className = "ne-meta ne-table-meta";
  span.textContent = text;
  return span;
}

function renderRow(
  doc: Document,
  source: string,
  row: TableRowSpan,
  columns: number,
  align: Array<"left" | "center" | "right" | null>,
  tag: "th" | "td",
  expanded: Set<number>,
  definitions?: RenderContext["definitions"],
  rootUrl?: string,
  imageRoots?: ImageRoot[],
  rowHeaders = false,
  imageContext?: RenderContext,
): HTMLTableRowElement {
  const tr = doc.createElement("tr");
  let cursor = row.lineStart;
  for (let column = 0; column < columns; column += 1) {
    const cellTag = rowHeaders && column === 0 ? "th" : tag;
    const cell = doc.createElement(cellTag);
    if (rowHeaders && column === 0) cell.setAttribute("scope", "row");
    const alignment = align[column];
    if (alignment) cell.style.textAlign = alignment;
    const span = row.cells[column];
    if (span) {
      if (span.start > cursor) {
        cell.append(hiddenMeta(doc, source.slice(cursor, span.start)));
      }
      if (span.end > span.start) {
        const tokens = lexInline(source, span.start, span.end, definitions);
        const inlineOptions: InlineRenderOptions = { expanded, tableCell: true };
        if (rootUrl) inlineOptions.rootUrl = rootUrl;
        if (imageRoots?.length) inlineOptions.imageRoots = imageRoots;
        if (imageContext?.imageDocumentDir) inlineOptions.imageDocumentDir = imageContext.imageDocumentDir;
        if (imageContext?.imageRootUrl) inlineOptions.imageRootUrl = imageContext.imageRootUrl;
        if (imageContext?.imageCacheBust !== undefined) inlineOptions.imageCacheBust = imageContext.imageCacheBust;
        if (imageContext?.imageLoadStore) inlineOptions.imageLoadStore = imageContext.imageLoadStore;
        if (imageContext?.imageResolver) inlineOptions.imageResolver = imageContext.imageResolver;
        if (imageContext?.blockId) inlineOptions.imageBlockId = imageContext.blockId;
        cell.append(renderInline(doc, source, tokens, inlineOptions));
      }
      cursor = span.end;
    }
    if (column === columns - 1) {
      const newline = row.lineEnd < source.length ? "\n" : "";
      const suffix = `${source.slice(cursor, row.lineEnd)}${newline}`;
      if (suffix) cell.append(hiddenMeta(doc, suffix));
      cursor = row.lineEnd + newline.length;
    }
    tr.append(cell);
  }
  return tr;
}

const SVG_NS = "http://www.w3.org/2000/svg";

function tableIcon(doc: Document, name: string): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg") as SVGSVGElement;
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("class", `ne-table-icon ne-table-icon-${name}`);
  const shape = (tag: string, attrs: Record<string, string>): void => {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    svg.append(node);
  };
  const stroke = { fill: "none", stroke: "currentColor", "stroke-width": "1.4", "stroke-linecap": "round" };
  if (name === "align-left") {
    shape("path", { ...stroke, d: "M2 3.5h12M2 8h8M2 12.5h10" });
  } else if (name === "align-center") {
    shape("path", { ...stroke, d: "M2 3.5h12M4 8h8M3 12.5h10" });
  } else if (name === "align-right") {
    shape("path", { ...stroke, d: "M2 3.5h12M6 8h8M4 12.5h10" });
  } else if (name === "delete") {
    shape("path", { ...stroke, d: "M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8h5.8l.6-8M6.7 7v3.5M9.3 7v3.5" });
  } else if (name === "resize") {
    shape("path", { ...stroke, d: "M2.5 2.5h11v11h-11zM2.5 6.5h11M2.5 10.5h11M6.5 2.5v11M10.5 2.5v11" });
  } else {
    shape("circle", { cx: "8", cy: "3.5", r: "1.2", fill: "currentColor" });
    shape("circle", { cx: "8", cy: "8", r: "1.2", fill: "currentColor" });
    shape("circle", { cx: "8", cy: "12.5", r: "1.2", fill: "currentColor" });
  }
  return svg;
}

function toolbarButton(
  doc: Document,
  className: string,
  action: string,
  label: string,
  iconName: string | null,
): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = `btn btn-default ne-table-button ${className}`;
  button.setAttribute("data-table-action", action);
  button.setAttribute("aria-label", label);
  button.setAttribute("title", label);
  if (iconName) button.append(tableIcon(doc, iconName));
  return button;
}

function menuItem(
  doc: Document,
  action: string,
  label: string,
  shortcut = "",
): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "ne-table-button ne-table-menu-item";
  button.setAttribute("data-table-action", action);
  button.setAttribute("role", "menuitem");
  const text = doc.createElement("span");
  text.className = "ne-table-menu-label";
  text.setAttribute("data-label", label);
  const hint = doc.createElement("span");
  hint.className = "ne-table-menu-shortcut";
  if (shortcut) hint.setAttribute("data-shortcut", shortcut);
  button.append(text, hint);
  return button;
}

function menuDivider(doc: Document): HTMLElement {
  const divider = doc.createElement("div");
  divider.className = "ne-table-menu-divider";
  divider.setAttribute("role", "separator");
  return divider;
}

function currentTableColumn(
  model: NonNullable<ReturnType<typeof import("../parse/table.ts").parseTableBlockForAttrs>>,
  offset: number | undefined,
): number {
  if (offset === undefined || offset < 0) return 0;
  const rows = [model.header, ...model.body];
  for (const row of rows) {
    if (offset < row.lineStart || offset > row.lineEnd + 1) continue;
    for (let index = 0; index < row.cells.length; index += 1) {
      const cell = row.cells[index]!;
      if (offset <= cell.end) return Math.min(index, model.columns - 1);
    }
    return Math.max(0, Math.min(row.cells.length - 1, model.columns - 1));
  }
  return 0;
}

function renderResizePopover(
  doc: Document,
  model: NonNullable<ReturnType<typeof import("../parse/table.ts").parseTableBlockForAttrs>>,
): HTMLElement {
  const popover = doc.createElement("div");
  popover.className = "popover bottom md-table-resize-popover ne-table-resize-popover";
  popover.setAttribute("contenteditable", "false");
  const gridTable = doc.createElement("table");
  gridTable.className = "md-grid-board ne-table-grid-board";
  gridTable.setAttribute("role", "grid");
  const body = doc.createElement("tbody");
  for (let row = 1; row <= 6; row += 1) {
    const tr = doc.createElement("tr");
    for (let column = 1; column <= 6; column += 1) {
      const td = doc.createElement("td");
      const cell = doc.createElement("button");
      cell.type = "button";
      cell.className = "ne-table-grid-cell";
      cell.setAttribute("data-table-action", "resize-set");
      cell.setAttribute("data-table-rows", String(row));
      cell.setAttribute("data-table-cols", String(column));
      cell.setAttribute("aria-label", `${row} rows, ${column} columns`);
      if (row <= model.body.length + 1 && column <= model.columns) {
        cell.classList.add("ne-table-grid-ext");
      }
      td.append(cell);
      tr.append(td);
    }
    body.append(tr);
  }
  gridTable.append(body);
  const controls = doc.createElement("div");
  controls.className = "popover-title ne-table-resize-controls";
  const width = doc.createElement("input");
  width.className = "ne-table-grid-width";
  width.type = "text";
  width.inputMode = "numeric";
  width.setAttribute("size", "2");
  width.setAttribute("aria-label", "Columns");
  width.value = String(model.columns);
  const times = doc.createElement("span");
  times.className = "ne-table-resize-times";
  const height = doc.createElement("input");
  height.className = "ne-table-grid-height";
  height.type = "text";
  height.inputMode = "numeric";
  height.setAttribute("size", "2");
  height.setAttribute("aria-label", "Rows");
  height.value = String(model.body.length + 1);
  const apply = toolbarButton(doc, "ne-table-resize-apply", "resize-apply", "OK", null);
  apply.setAttribute("data-label", "OK");
  controls.append(width, times, height, apply);
  popover.append(gridTable, controls);
  return popover;
}

function renderTableToolbar(
  doc: Document,
  model: NonNullable<ReturnType<typeof import("../parse/table.ts").parseTableBlockForAttrs>>,
  anchor?: number,
): HTMLElement {
  const toolbar = doc.createElement("div");
  toolbar.className = "ty-table-edit md-table-edit md-tooltip-remove ne-table-toolbar";
  toolbar.setAttribute("contenteditable", "false");
  toolbar.setAttribute("role", "toolbar");
  const resizeWrap = doc.createElement("span");
  resizeWrap.className = "md-th-button btn-group-xs md-resize-table-th";
  resizeWrap.append(toolbarButton(doc, "md-resize-table", "resize", "Resize Table", "resize"));
  toolbar.append(resizeWrap);
  const alignGroup = doc.createElement("span");
  alignGroup.className = "btn-group btn-group-xs md-align-gp";
  const active = model.align[currentTableColumn(model, anchor)] ?? null;
  for (const value of ["left", "center", "right"] as const) {
    const button = toolbarButton(
      doc,
      `md-align-${value}`,
      `align-${value}`,
      `Align ${value.charAt(0).toUpperCase()}${value.slice(1)}`,
      `align-${value}`,
    );
    if (active === value) {
      button.classList.add("active");
      button.setAttribute("aria-pressed", "true");
    } else {
      button.setAttribute("aria-pressed", "false");
    }
    alignGroup.append(button);
  }
  toolbar.append(alignGroup);
  const deleteWrap = doc.createElement("span");
  deleteWrap.className = "md-th-button right-th-button btn-group-xs ne-table-toolbar-end";
  deleteWrap.append(toolbarButton(doc, "md-delete-table", "delete-table", "Delete Table", "delete"));
  toolbar.append(deleteWrap);
  const moreWrap = doc.createElement("span");
  moreWrap.className = "md-th-button right-th-button";
  const more = toolbarButton(doc, "md-table-more", "more", "More Actions", null);
  const label = doc.createElement("span");
  label.className = "md-table-more-label";
  label.setAttribute("data-label", "More Actions");
  more.prepend(label);
  more.append(tableIcon(doc, "dots"));
  moreWrap.append(more);
  toolbar.append(moreWrap);
  const menu = doc.createElement("div");
  menu.className = "ne-table-menu";
  menu.setAttribute("role", "menu");
  menu.append(
    menuItem(doc, "add-row-above", "Add Row Above"),
    menuItem(doc, "add-row", "Add Row Below", "Ctrl+Enter"),
    menuItem(doc, "add-column-left", "Add Column Before"),
    menuItem(doc, "add-column", "Add Column After"),
    menuDivider(doc),
    menuItem(doc, "row-up", "Move Row Up", "Alt+Up"),
    menuItem(doc, "row-down", "Move Row Down", "Alt+Down"),
    menuItem(doc, "column-left", "Move Column Left", "Alt+Left"),
    menuItem(doc, "column-right", "Move Column Right", "Alt+Right"),
    menuDivider(doc),
    menuItem(doc, "delete-row", "Delete Row", "Ctrl+Shift+Backspace"),
    menuItem(doc, "delete-column", "Delete Column"),
    menuDivider(doc),
    menuItem(doc, "copy-table", "Copy Table"),
    menuItem(doc, "format-table", "Prettify Source Code"),
    menuDivider(doc),
    menuItem(doc, "delete-table", "Delete Table"),
  );
  toolbar.append(menu, renderResizePopover(doc, model));
  return toolbar;
}

function renderTableToolbarUnparsed(doc: Document): HTMLElement {
  const toolbar = doc.createElement("div");
  toolbar.className = "ty-table-edit md-table-edit md-tooltip-remove ne-table-toolbar";
  toolbar.setAttribute("contenteditable", "false");
  toolbar.setAttribute("role", "toolbar");
  return toolbar;
}

export function renderTableContent(
  doc: Document,
  block: BlockNode,
  expanded: Set<number>,
  context?: RenderContext,
): DocumentFragment {
  const fragment = doc.createDocumentFragment();
  const model = parseTableBlockForAttrs(block.source, block.attrs);
  if (!model) {
    if (context?.focused) fragment.append(renderTableToolbarUnparsed(doc));
    fragment.append(doc.createTextNode(block.source));
    return fragment;
  }
  if (context?.focused) {
    fragment.append(renderTableToolbar(doc, model, context.anchor));
  }
  const table = doc.createElement("table");
  table.className = "ne-table-grid md-table-grid";
  const thead = doc.createElement("thead");
  const tbody = doc.createElement("tbody");
  thead.append(
    renderRow(
      doc,
      block.source,
      model.header,
      model.columns,
      model.align,
      "th",
      expanded,
      context?.definitions,
      context?.rootUrl,
      context?.imageRoots,
      false,
      context,
    ),
  );
  const delimiterRow = doc.createElement("tr");
  delimiterRow.className = "ne-meta ne-table-delimiter";
  delimiterRow.setAttribute("aria-hidden", "true");
  const delimiterCell = doc.createElement("td");
  delimiterCell.colSpan = model.columns;
  const delimiterText = block.source.slice(
    model.delimiter.lineStart,
    model.delimiter.lineEnd,
  );
  const delimiterNewline =
    model.delimiter.lineEnd < block.source.length ? "\n" : "";
  delimiterCell.append(hiddenMeta(doc, `${delimiterText}${delimiterNewline}`));
  delimiterRow.append(delimiterCell);
  tbody.append(delimiterRow);
  for (const row of model.body) {
    tbody.append(
      renderRow(
        doc,
        block.source,
        row,
        model.columns,
        model.align,
        "td",
        expanded,
        context?.definitions,
        context?.rootUrl,
        context?.imageRoots,
        Boolean(context?.rowHeaders),
        context,
      ),
    );
  }
  table.append(thead, tbody);
  const scroll = doc.createElement("div");
  scroll.className = "ne-table-scroll md-table-wrap";
  scroll.append(table);
  fragment.append(scroll);
  return fragment;
}
