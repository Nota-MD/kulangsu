import type { KpAlignment, KpItem, KpLine } from "./types.ts";

const EPSILON = 0.001;

export interface RawLine {
  readonly start: number;
  readonly end: number;
  readonly breakItem: number;
  readonly breakKind: "end" | "glue" | "penalty" | "discretionary";
  readonly penalty: number;
  readonly width: number;
  readonly naturalWidth: number;
  readonly ratio: number;
  readonly final: boolean;
  readonly explicitBreak: boolean;
  readonly adjustMode: "none" | "stretch" | "shrink";
  readonly chosenOrder: number;
  readonly capacity: number;
  readonly delta: number;
  readonly overfull: boolean;
}

export interface LineChain {
  readonly prev: LineChain | null;
  readonly lineResult: RawLine | null;
}

export function reconstructLines(
  best: LineChain,
  items: readonly KpItem[],
  alignment: KpAlignment,
): KpLine[] {
  const raw: RawLine[] = [];
  let cursor: LineChain | null = best;
  while (cursor) {
    if (cursor.lineResult) raw.push(cursor.lineResult);
    cursor = cursor.prev;
  }
  raw.reverse();
  return raw.map((line) => {
    const adjustments = new Map<number, number>();
    if (
      alignment === "justify" && line.adjustMode !== "none" &&
      Math.abs(line.delta) > EPSILON && line.capacity > EPSILON
    ) {
      for (let index = line.start; index < line.end; index += 1) {
        const item = items[index];
        if (!item) continue;
        let itemCapacity = 0;
        if (item.kind === "glue") {
          const order = line.adjustMode === "stretch"
            ? item.stretchOrder ?? 0
            : item.shrinkOrder ?? 0;
          const effectiveOrder = line.adjustMode === "shrink" &&
            item.shrink > 0 && order !== 0 ? 0 : order;
          if (effectiveOrder === line.chosenOrder) {
            itemCapacity = line.adjustMode === "stretch"
              ? item.stretch
              : item.shrink;
          }
        } else if (item.kind === "box" && line.adjustMode === "shrink") {
          if (line.chosenOrder === 0) itemCapacity = item.shrink;
        }
        if (itemCapacity > EPSILON) {
          adjustments.set(index, line.delta * (itemCapacity / line.capacity));
        }
      }
    }
    const breakItem = line.breakItem >= 0 ? items[line.breakItem] : undefined;
    return {
      start: line.start,
      end: line.end,
      breakItem: line.breakItem,
      width: line.width,
      naturalWidth: line.naturalWidth,
      ratio: line.ratio,
      final: line.final,
      adjustments,
      breakKind: line.breakKind,
      penalty: line.penalty,
      preText: breakItem && breakItem.kind === "discretionary"
        ? breakItem.preText
        : "",
      preWidth: breakItem && breakItem.kind === "discretionary"
        ? breakItem.width
        : 0,
      postWidth: breakItem && breakItem.kind === "discretionary"
        ? breakItem.postWidth
        : 0,
      explicitBreak: line.explicitBreak,
      overfull: line.overfull,
    };
  });
}
