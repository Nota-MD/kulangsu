import type { DocumentModel, SourceSelection } from "../model/types.ts";
import { tableCellInfo } from "./table-commands.ts";

export interface TableCommand {
  name: string;
  payload?: unknown;
}

function resizePayload(action: string): TableCommand | null {
  const match = /^(?:resize-set|resize-values):(\d+):(\d+)$/.exec(action);
  if (!match) return null;
  const rows = Math.max(0, Math.min(500, Number(match[1]) - 1));
  const columns = Math.max(1, Math.min(50, Number(match[2])));
  return { name: "tableResize", payload: { rows, columns } };
}

export function tableToolbarCommand(action: string): TableCommand | null {
  const resized = resizePayload(action);
  if (resized) return resized;
  if (action === "align-left") return { name: "alignTableColumn", payload: "left" };
  if (action === "align-center") return { name: "alignTableColumn", payload: "center" };
  if (action === "align-right") return { name: "alignTableColumn", payload: "right" };
  if (action === "align-none") return { name: "alignTableColumn", payload: null };
  if (action === "add-row-above") return { name: "tableRowAbove" };
  if (action === "add-row") return { name: "insertTableRow" };
  if (action === "delete-row") return { name: "deleteTableRow" };
  if (action === "add-column-left") return { name: "tableColLeft" };
  if (action === "add-column") return { name: "insertTableColumn" };
  if (action === "delete-column") return { name: "deleteTableColumn" };
  if (action === "row-up") return { name: "moveTableRow", payload: -1 };
  if (action === "row-down") return { name: "moveTableRow", payload: 1 };
  if (action === "column-left") return { name: "moveTableColumn", payload: -1 };
  if (action === "column-right") return { name: "moveTableColumn", payload: 1 };
  if (action === "copy-table") return { name: "tableCopy" };
  if (action === "format-table") return { name: "tableFormat" };
  if (action === "delete-table") return { name: "tableDel" };
  return null;
}

export function runTableToolbarAction(
  action: string,
  selection: SourceSelection | null,
  run: (name: string, payload?: unknown) => boolean,
  doc?: DocumentModel,
): boolean {
  if (!selection) return false;
  const command = tableToolbarCommand(action);
  if (!command) return false;
  if (action.startsWith("align-") && action !== "align-none" && doc) {
    const value = action.slice(6);
    const info = tableCellInfo(doc, selection.blockId, selection.anchor);
    if (info && info.align === value) {
      return run(command.name, null);
    }
  }
  return run(command.name, command.payload);
}
