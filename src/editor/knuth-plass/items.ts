import { hyphenationCuts } from "./hyphenate.ts";
import { measureKpText } from "./measure.ts";
import {
  canBreakBetween,
  cjkPunctuationRole,
  isExplicitHyphen,
} from "./rules.ts";
import type { KpItem, KpItemOptions, KpUnit } from "./types.ts";

const DEFAULT_HYPHEN_PENALTY = 50;
const DEFAULT_EXPLICIT_HYPHEN_PENALTY = 50;
export const KP_FORBIDDEN_PENALTY = 10_000;
export const KP_EJECT_PENALTY = -10_000;

function zeroGlue(
  at: number,
  fontSize: number,
  afterBox: number,
): KpItem {
  return {
    kind: "glue",
    from: at,
    to: at,
    width: 0,
    stretch: fontSize * 0.12,
    shrink: fontSize * 0.04,
    penalty: 0,
    whiteSpace: false,
    cjk: true,
    fontSize,
    afterBox,
  };
}

function ruleText(unit: KpUnit): string {
  if (unit.atomic) return "a";
  return unit.text;
}

function runText(units: readonly KpUnit[]): string {
  return units.map((unit) => unit.text).join("");
}

function measureRun(units: readonly KpUnit[], text = runText(units)): number {
  const first = units[0];
  const measured = measureKpText(text, first?.font, first?.letterSpacing);
  if (measured !== null) return measured;
  return units.reduce((sum, unit) => sum + unit.width, 0);
}

function pushBox(
  items: KpItem[],
  units: readonly KpUnit[],
  overrides: Partial<{
    width: number;
    cjk: boolean;
    compress: "left" | "right";
    hangRight: number;
  }> = {},
): number {
  const first = units[0];
  const last = units.at(-1);
  if (!first || !last) return -1;
  items.push({
    kind: "box",
    from: first.from,
    to: last.to,
    width: overrides.width ?? measureRun(units),
    stretch: 0,
    shrink: 0,
    whiteSpace: false,
    cjk: overrides.cjk ?? false,
    fontSize: last.fontSize,
  });
  return items.length - 1;
}

function pushLatinChunk(
  items: KpItem[],
  units: readonly KpUnit[],
  hyphenPenalty: number,
): number {
  const text = runText(units);
  if (!text) return -1;
  const cuts = new Set(hyphenationCuts(text));
  let lastBox = -1;
  let segment: KpUnit[] = [];
  let offset = 0;
  for (const unit of units) {
    segment.push(unit);
    offset += unit.text.length;
    if (cuts.has(offset) && offset < text.length) {
      lastBox = pushBox(items, segment);
      const width = measureKpText("-", unit.font, unit.letterSpacing) ??
        unit.fontSize * 0.35;
      items.push({
        kind: "discretionary",
        from: unit.to,
        to: unit.to,
        width,
        postWidth: 0,
        penalty: hyphenPenalty,
        preText: "-",
        postText: "",
        flagged: true,
        hyphenation: true,
        fontSize: unit.fontSize,
      });
      segment = [];
    }
  }
  if (segment.length > 0) lastBox = pushBox(items, segment);
  return lastBox;
}

export function buildKpItems(
  units: readonly KpUnit[],
  options: KpItemOptions = {},
): KpItem[] {
  const hyphenPenalty = options.hyphenPenalty ?? DEFAULT_HYPHEN_PENALTY;
  const explicitHyphenPenalty = options.explicitHyphenPenalty ??
    DEFAULT_EXPLICIT_HYPHEN_PENALTY;
  const items: KpItem[] = [];
  let index = 0;
  let previousNonSpace: KpUnit | null = null;
  let lastBox = -1;

  while (index < units.length) {
    const unit = units[index]!;

    if (unit.forcedBreak) {
      items.push({
        kind: "penalty",
        from: unit.from,
        to: unit.to,
        penalty: KP_EJECT_PENALTY,
        flagged: false,
        explicit: true,
        fontSize: unit.fontSize,
      });
      previousNonSpace = null;
      lastBox = -1;
      index += 1;
      continue;
    }

    if (unit.atomic) {
      items.push({
        kind: "box",
        from: unit.from,
        to: unit.to,
        width: unit.width,
        stretch: 0,
        shrink: 0,
        whiteSpace: false,
        cjk: false,
        fontSize: unit.fontSize,
        atomic: true,
        element: unit.element,
      });
      lastBox = items.length - 1;
      previousNonSpace = unit;
      index += 1;
      const next = units[index];
      if (next && next.cjk && canBreakBetween(ruleText(unit), ruleText(next))) {
        items.push(zeroGlue(unit.to, unit.fontSize, lastBox));
      }
      continue;
    }

    if (unit.whiteSpace) {
      const from = unit.from;
      let to = unit.to;
      let width = 0;
      while (index < units.length && units[index]?.whiteSpace) {
        const space = units[index]!;
        width += space.width;
        to = space.to;
        index += 1;
      }
      const next = units[index] ?? null;
      const legal =
        previousNonSpace !== null &&
        next !== null &&
        canBreakBetween(ruleText(previousNonSpace), ruleText(next));
      items.push({
        kind: "glue",
        from,
        to,
        width,
        stretch: width * 0.5,
        shrink: width / 3,
        penalty: legal ? 0 : KP_FORBIDDEN_PENALTY,
        whiteSpace: true,
        cjk: false,
        fontSize: unit.fontSize,
      });
      continue;
    }

    if (unit.cjk) {
      const punctuation = cjkPunctuationRole(unit.text);
      items.push({
        kind: "box",
        from: unit.from,
        to: unit.to,
        width: unit.width,
        stretch: 0,
        shrink: punctuation ? unit.fontSize * punctuation.shrinkRatio : 0,
        whiteSpace: false,
        cjk: true,
        fontSize: unit.fontSize,
        ...(punctuation
          ? {
              compress: punctuation.compress,
              hangRight: unit.fontSize * punctuation.hangRatio,
            }
          : {}),
      });
      lastBox = items.length - 1;
      previousNonSpace = unit;
      index += 1;
      const next = units[index];
      if (next && !next.whiteSpace && canBreakBetween(unit.text, ruleText(next))) {
        items.push(zeroGlue(unit.to, unit.fontSize, lastBox));
      }
      continue;
    }

    const first = unit;
    const styleKey = first.styleKey;
    const wordUnits: KpUnit[] = [first];
    index += 1;
    while (index < units.length) {
      const next = units[index]!;
      if (
        next.forcedBreak || next.atomic || next.whiteSpace || next.cjk ||
        next.styleKey !== styleKey
      ) {
        break;
      }
      wordUnits.push(next);
      index += 1;
    }
    let segment: KpUnit[] = [];
    for (const wordUnit of wordUnits) {
      segment.push(wordUnit);
      if (isExplicitHyphen(wordUnit.text)) {
        lastBox = pushBox(items, segment);
        if (lastBox >= 0) {
          items.push({
            kind: "discretionary",
            from: wordUnit.to,
            to: wordUnit.to,
            width: 0,
            postWidth: 0,
            penalty: explicitHyphenPenalty,
            preText: "",
            postText: "",
            flagged: false,
            hyphenation: false,
            fontSize: wordUnit.fontSize,
          });
        }
        segment = [];
      }
    }
    if (segment.length > 0) {
      lastBox = pushLatinChunk(items, segment, hyphenPenalty);
    }
    const lastUnit = wordUnits.at(-1) ?? first;
    previousNonSpace = lastUnit;
    const next = units[index];
    if (next && next.cjk && canBreakBetween(lastUnit.text, next.text)) {
      items.push(zeroGlue(lastUnit.to, lastUnit.fontSize, lastBox));
    }
  }
  return items;
}

