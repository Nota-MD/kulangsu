import { KP_INF_PENALTY } from "./badness.ts";
import { KP_EJECT_PENALTY } from "./items.ts";
import type { KpItem } from "./types.ts";

export interface Breakpoint {
  readonly index: number;
  readonly kind: "end" | "glue" | "penalty" | "discretionary";
  readonly penalty: number;
  readonly flagged: boolean;
  readonly explicit: boolean;
  readonly preWidth: number;
  readonly postWidth: number;
  readonly preText: string;
}

function legalPenalty(value: number): number | null {
  if (!Number.isFinite(value) || value >= KP_INF_PENALTY) return null;
  return value <= KP_EJECT_PENALTY ? KP_EJECT_PENALTY : value;
}

function isDisc(item: KpItem): item is Extract<KpItem, { kind: "discretionary" }> {
  return item.kind === "discretionary";
}

export function buildBreakpoints(
  items: readonly KpItem[],
  allowHyphenation: boolean,
): Breakpoint[] {
  const result: Breakpoint[] = [];
  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!;
    if (item.kind === "glue") {
      const penalty = legalPenalty(item.penalty);
      if (penalty === null) continue;
      result.push({
        index,
        kind: "glue",
        penalty,
        flagged: false,
        explicit: false,
        preWidth: 0,
        postWidth: 0,
        preText: "",
      });
    } else if (item.kind === "penalty") {
      const penalty = legalPenalty(item.penalty);
      if (penalty === null) continue;
      result.push({
        index,
        kind: "penalty",
        penalty,
        flagged: item.flagged,
        explicit: item.explicit,
        preWidth: 0,
        postWidth: 0,
        preText: "",
      });
    } else if (isDisc(item)) {
      if (item.hyphenation && !allowHyphenation) continue;
      const penalty = legalPenalty(item.penalty);
      if (penalty === null) continue;
      result.push({
        index,
        kind: "discretionary",
        penalty,
        flagged: item.flagged,
        explicit: false,
        preWidth: item.width,
        postWidth: item.postWidth,
        preText: item.preText,
      });
    }
  }
  result.push({
    index: items.length,
    kind: "end",
    penalty: 0,
    flagged: false,
    explicit: false,
    preWidth: 0,
    postWidth: 0,
    preText: "",
  });
  return result;
}
