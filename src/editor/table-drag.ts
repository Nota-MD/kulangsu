import { findBlock } from "../model/document.ts";
import type { DocumentModel } from "../model/types.ts";
import { parseTableBlockForAttrs } from "../parse/table.ts";
import { moveTableColumn, moveTableRow } from "./table-commands.ts";
import type { CommandOutcome } from "./block-commands.ts";

export interface DragRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function nearestDragIndex(
  rects: DragRect[],
  x: number,
  y: number,
  axis: "x" | "y",
): number {
  let best = 0;
  let bestDistance = Infinity;
  rects.forEach((rect, index) => {
    const mid = axis === "x"
      ? rect.left + rect.width / 2
      : rect.top + rect.height / 2;
    const value = axis === "x" ? x : y;
    const distance = Math.abs(value - mid);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
}

export interface TableDragOptions {
  root: HTMLElement;
  getDoc(): DocumentModel;
  applyOutcome(outcome: CommandOutcome): void;
}

export interface TableDragController {
  destroy(): void;
}

export function createTableDragController(
  options: TableDragOptions,
): TableDragController {
  const root = options.root;
  let cancelActive: (() => void) | null = null;
  const clearHighlight = (table: Element): void => {
    for (const element of Array.from(
      table.querySelectorAll(".ne-table-drag-source, .ne-table-drag-target"),
    )) {
      element.classList.remove("ne-table-drag-source", "ne-table-drag-target");
    }
  };
  const onMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    const cell = target?.closest<HTMLTableCellElement>("td, th");
    const table = cell?.closest<HTMLTableElement>(".ne-table-grid");
    if (!cell || !table) return;
    const row = cell.parentElement;
    if (!row || row.classList.contains("ne-table-delimiter")) return;
    const blockId = table.closest<HTMLElement>(".ne-block")?.getAttribute("data-block-id") ?? "";
    if (!blockId) return;
    const rect = cell.getBoundingClientRect();
    const inHead = row.parentElement?.tagName.toLowerCase() === "thead";
    const rowDrag = !inHead && event.clientX - rect.left <= 5;
    const columnDrag = inHead && event.clientY - rect.top <= 5;
    const bodyRows = Array.from(
      table.querySelectorAll<HTMLTableRowElement>("tbody tr"),
    ).filter((tr) => !tr.classList.contains("ne-table-delimiter"));
    const headerCells = Array.from(
      table.querySelectorAll<HTMLTableCellElement>("thead th"),
    );
    if (rowDrag && bodyRows.length < 2) return;
    if (columnDrag && headerCells.length < 2) return;
    const sourceIndex = rowDrag
      ? bodyRows.indexOf(row as HTMLTableRowElement)
      : headerCells.indexOf(cell);
    if (!rowDrag && !columnDrag) return;
    if (sourceIndex < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    let dragging = false;
    let targetIndex = sourceIndex;
    const highlight = (): void => {
      clearHighlight(table);
      if (!dragging) return;
      if (rowDrag) {
        bodyRows[sourceIndex]?.querySelectorAll("td, th").forEach((el) => {
          el.classList.add("ne-table-drag-source");
        });
        bodyRows[targetIndex]?.querySelectorAll("td, th").forEach((el) => {
          el.classList.add("ne-table-drag-target");
        });
        return;
      }
      for (const tr of Array.from(table.querySelectorAll("tr"))) {
        const cells = Array.from(tr.querySelectorAll<HTMLTableCellElement>("th, td"));
        cells[sourceIndex]?.classList.add("ne-table-drag-source");
        cells[targetIndex]?.classList.add("ne-table-drag-target");
      }
    };
    const removeListeners = (): void => {
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mouseup", onUp, true);
      cancelActive = null;
    };
    const onMove = (move: MouseEvent): void => {
      if (
        !dragging &&
        Math.hypot(move.clientX - startX, move.clientY - startY) < 4
      ) {
        return;
      }
      dragging = true;
      move.preventDefault();
      if (rowDrag) {
        targetIndex = nearestDragIndex(
          bodyRows.map((tr) => tr.getBoundingClientRect()),
          move.clientX,
          move.clientY,
          "y",
        );
      } else {
        targetIndex = nearestDragIndex(
          headerCells.map((item) => item.getBoundingClientRect()),
          move.clientX,
          move.clientY,
          "x",
        );
      }
      highlight();
    };
    const onUp = (): void => {
      removeListeners();
      clearHighlight(table);
      if (!dragging || targetIndex === sourceIndex) return;
      const doc = options.getDoc();
      const block = findBlock(doc, blockId);
      if (!block || block.type !== "table") return;
      const model = parseTableBlockForAttrs(block.source, block.attrs);
      if (!model) return;
      const offset = rowDrag
        ? (model.body[sourceIndex]?.cells[0]?.start ?? 2)
        : (model.header.cells[sourceIndex]?.start ?? 2);
      const delta = targetIndex - sourceIndex;
      const outcome = rowDrag
        ? moveTableRow(doc, blockId, offset, delta)
        : moveTableColumn(doc, blockId, offset, delta);
      if (outcome) options.applyOutcome(outcome);
    };
    window.addEventListener("mousemove", onMove, true);
    window.addEventListener("mouseup", onUp, true);
    cancelActive = removeListeners;
  };
  root.addEventListener("mousedown", onMouseDown, true);
  return {
    destroy: () => {
      if (cancelActive) cancelActive();
      root.removeEventListener("mousedown", onMouseDown, true);
    },
  };
}
