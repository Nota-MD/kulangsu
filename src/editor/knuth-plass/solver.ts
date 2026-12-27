import { KP_EJECT_PENALTY } from "./items.ts";
export {
  buildKpItems,
  KP_EJECT_PENALTY,
  KP_FORBIDDEN_PENALTY,
} from "./items.ts";
import {
  badnessOf,
  KP_DECENT_FIT,
  KP_INF_BAD,
  KP_INF_PENALTY,
  KP_TIGHT_FIT,
  KP_VERY_LOOSE_FIT,
  shrinkFitness,
  stretchFitness,
} from "./badness.ts";
export { KP_INF_BAD, KP_INF_PENALTY } from "./badness.ts";
import { buildBreakpoints } from "./breakpoints.ts";
import { reconstructLines, type RawLine } from "./reconstruct.ts";
import type {
  KpAlignment,
  KpFitness,
  KpItem,
  KpPlan,
  KpSolveOptions,
} from "./types.ts";

const EPSILON = 0.001;
const MAX_DEMERITS = 100_000_000;
const DEFAULT_MAX_ITEMS = 6_000;
const DEFAULT_MAX_CANDIDATES = 160_000;
const DEFAULT_MAX_ACTIVE = 512;

interface State {
  readonly pos: number;
  readonly line: number;
  readonly fitness: KpFitness;
  readonly demerits: number;
  readonly prev: State | null;
  readonly lineResult: RawLine | null;
  readonly carry: number;
  readonly prevFlagged: boolean;
}

interface RescueCandidate {
  readonly state: State;
  readonly naturalWidth: number;
  readonly width: number;
  readonly fitness: KpFitness;
}

function preferredPreset(options: KpSolveOptions) {
  const tolerance = options.tolerance ?? KP_INF_BAD;
  return {
    tolerance,
    pretolerance: options.pretolerance ?? -1,
    fallbackTolerance: options.fallbackTolerance ?? tolerance,
    emergencyStretch: Math.max(0, options.emergencyStretch ?? 0),
    hyphenate: options.hyphenate !== false,
    linePenalty: options.linePenalty ?? 10,
    adjacentFitnessDemerits: options.adjacentFitnessDemerits ?? 10_000,
    doubleHyphenDemerits: options.doubleHyphenDemerits ?? 10_000,
    finalHyphenDemerits: options.finalHyphenDemerits ?? 5_000,
    shortFinalLineDemerits: options.shortFinalLineDemerits ?? 100_000,
    looseness: Math.trunc(options.looseness ?? 0),
    allowOverfull: options.allowOverfull !== false,
    lineWidths: options.lineWidths,
    maxItems: options.maxItems ?? DEFAULT_MAX_ITEMS,
    maxCandidates: options.maxCandidates ?? DEFAULT_MAX_CANDIDATES,
    maxActive: options.maxActive ?? DEFAULT_MAX_ACTIVE,
  };
}

function chooseFinal(
  candidates: ReadonlyMap<number, State>,
  looseness: number,
  finalPass: boolean,
): State | null {
  let best: State | null = null;
  for (const candidate of candidates.values()) {
    if (!best || candidate.demerits < best.demerits) best = candidate;
  }
  if (!best) return null;
  if (looseness === 0) return best;
  const bestLine = best.line;
  let chosen = best;
  let actual = 0;
  let fewest = best.demerits;
  for (const candidate of candidates.values()) {
    const difference = candidate.line - bestLine;
    if (
      (difference < actual && looseness <= difference) ||
      (difference > actual && looseness >= difference)
    ) {
      chosen = candidate;
      actual = difference;
      fewest = candidate.demerits;
    } else if (difference === actual && candidate.demerits < fewest) {
      chosen = candidate;
      fewest = candidate.demerits;
    }
  }
  if (actual !== looseness && !finalPass) return null;
  return chosen;
}

function solvePass(
  items: readonly KpItem[],
  contentWidth: number,
  indent: number,
  alignment: KpAlignment,
  breakpoints: ReturnType<typeof buildBreakpoints>,
  pass: ReturnType<typeof preferredPreset>,
  tolerance: number,
  extraStretch: number,
  finalPass: boolean,
): State | null {
  const count = items.length;
  const widthPrefix = new Float64Array(count + 1);
  const stretchPrefix = [
    new Float64Array(count + 1),
    new Float64Array(count + 1),
    new Float64Array(count + 1),
    new Float64Array(count + 1),
  ];
  const shrinkPrefix = [
    new Float64Array(count + 1),
    new Float64Array(count + 1),
    new Float64Array(count + 1),
    new Float64Array(count + 1),
  ];
  for (let index = 0; index < count; index += 1) {
    const item = items[index]!;
    let width = 0;
    let stretch = 0;
    let shrink = 0;
    let stretchOrder = 0;
    let shrinkOrder = 0;
    if (item.kind === "box" || item.kind === "glue") {
      width = item.width;
      stretch = item.stretch;
      shrink = item.shrink;
      if (item.kind === "glue") {
        stretchOrder = item.stretchOrder ?? 0;
        shrinkOrder = item.shrinkOrder ?? 0;
      }
    }
    const effectiveShrinkOrder = shrink > 0 && shrinkOrder !== 0
      ? 0
      : shrinkOrder;
    widthPrefix[index + 1] = widthPrefix[index]! + width;
    for (let order = 0; order < 4; order += 1) {
      stretchPrefix[order]![index + 1] = stretchPrefix[order]![index]! +
        (stretchOrder === order ? stretch : 0);
      shrinkPrefix[order]![index + 1] = shrinkPrefix[order]![index]! +
        (effectiveShrinkOrder === order ? shrink : 0);
    }
  }

  const hasLineWidths = Boolean(pass.lineWidths && pass.lineWidths.length > 0);
  const widthForLine = (line: number): number => {
    if (hasLineWidths) {
      const widths = pass.lineWidths!;
      return widths[Math.min(line, widths.length - 1)]!;
    }
    return contentWidth - (line === 0 ? indent : 0);
  };
  const useLineKey = hasLineWidths || pass.looseness !== 0;
  const stateKey = (
    position: number,
    fitness: number,
    line: number,
  ): string => useLineKey
    ? `${position}:${fitness}:${line}`
    : `${position}:${fitness}`;

  const active = new Map<string, State>();
  active.set(stateKey(0, KP_DECENT_FIT, 0), {
    pos: 0,
    line: 0,
    fitness: KP_DECENT_FIT,
    demerits: 0,
    prev: null,
    lineResult: null,
    carry: 0,
    prevFlagged: false,
  });
  let candidates = 0;

  for (const breakpoint of breakpoints) {
    const breakIndex = breakpoint.index;
    const final = breakpoint.kind === "end";
    const forced = breakpoint.kind === "penalty" &&
      breakpoint.penalty <= KP_EJECT_PENALTY;
    const forcedLike = forced || final;
    const next = new Map<string, State>();
    const finalByLine = new Map<number, State>();
    let anyFeasible = false;
    let geometryOverCount = 0;
    let thresholdFailures = 0;
    const rescueRef: { value: RescueCandidate | null } = { value: null };

    const store = (created: State): void => {
      if (final) {
        const existing = finalByLine.get(created.line);
        if (!existing || created.demerits < existing.demerits) {
          finalByLine.set(created.line, created);
        }
        return;
      }
      const key = stateKey(created.pos, created.fitness, created.line);
      const existing = next.get(key);
      if (!existing || created.demerits < existing.demerits) {
        next.set(key, created);
      }
    };

    const considerRescue = (
      state: State,
      naturalWidth: number,
      width: number,
      fitness: KpFitness,
    ): void => {
      const current = rescueRef.value;
      if (!current) {
        rescueRef.value = { state, naturalWidth, width, fitness };
        return;
      }
      const score = Math.max(0, naturalWidth - width);
      const oldScore = Math.max(0, current.naturalWidth - current.width);
      if (
        score < oldScore - EPSILON ||
        (Math.abs(score - oldScore) <= EPSILON &&
          state.demerits < current.state.demerits)
      ) {
        rescueRef.value = { state, naturalWidth, width, fitness };
      }
    };

    for (const state of active.values()) {
      if (state.pos >= breakIndex) continue;
      candidates += 1;
      if (candidates > pass.maxCandidates) return null;
      const lineWidth = widthForLine(state.line);
      if (lineWidth <= 0) continue;
      const prior = items[breakIndex - 1];
      const hanging = !final && prior?.kind === "box"
        ? prior.hangRight ?? 0
        : 0;
      const naturalWidth = widthPrefix[breakIndex]! - widthPrefix[state.pos]! +
        (breakpoint.kind === "discretionary" ? breakpoint.preWidth : 0) +
        state.carry - hanging;
      const delta = lineWidth - naturalWidth;

      let ratio = 0;
      let badness = 0;
      let capacity = 0;
      let chosenOrder = 0;
      let adjustMode: "none" | "stretch" | "shrink" = "none";
      let fitness: KpFitness = KP_DECENT_FIT;
      let geometryOver = false;

      if (delta > EPSILON) {
        if (final) {
          ratio = 0;
          badness = 0;
          fitness = KP_DECENT_FIT;
        } else if (alignment === "ragged") {
          ratio = 0;
          badness = Math.min(
            KP_INF_BAD,
            100 * Math.pow(delta / lineWidth, 2),
          );
          fitness = stretchFitness(badness);
        } else {
          let stretchOrder = -1;
          for (let order = 1; order < 4; order += 1) {
            const total = stretchPrefix[order]![breakIndex]! -
              stretchPrefix[order]![state.pos]!;
            if (total > EPSILON) {
              stretchOrder = order;
              capacity = total;
              break;
            }
          }
          if (stretchOrder > 0) {
            ratio = 1;
            badness = 0;
            fitness = KP_DECENT_FIT;
            adjustMode = "stretch";
            chosenOrder = stretchOrder;
          } else {
            const normal = stretchPrefix[0]![breakIndex]! -
              stretchPrefix[0]![state.pos]!;
            capacity = normal + extraStretch;
            if (capacity > EPSILON) {
              badness = badnessOf(delta, capacity);
              fitness = stretchFitness(badness);
              ratio = delta / capacity;
              adjustMode = "stretch";
              chosenOrder = 0;
            } else {
              badness = KP_INF_BAD;
              fitness = KP_VERY_LOOSE_FIT;
            }
          }
        }
      } else if (delta < -EPSILON) {
        if (alignment === "ragged") {
          geometryOver = true;
          badness = KP_INF_BAD + 1;
          fitness = KP_TIGHT_FIT;
        } else {
          let shrinkOrder = -1;
          for (let order = 0; order < 4; order += 1) {
            const total = shrinkPrefix[order]![breakIndex]! -
              shrinkPrefix[order]![state.pos]!;
            if (total > EPSILON) {
              shrinkOrder = order;
              capacity = total;
              break;
            }
          }
          const shortage = -delta;
          if (shrinkOrder < 0 || shortage > capacity + EPSILON) {
            geometryOver = true;
            badness = KP_INF_BAD + 1;
            fitness = shrinkFitness(badness);
            ratio = shrinkOrder >= 0
              ? delta / capacity
              : -(shortage / Math.max(lineWidth, EPSILON));
          } else {
            ratio = delta / capacity;
            badness = badnessOf(shortage, capacity);
            fitness = shrinkFitness(badness);
            adjustMode = "shrink";
            chosenOrder = shrinkOrder;
          }
        }
      } else {
        ratio = 0;
        badness = 0;
        fitness = KP_DECENT_FIT;
      }

      if (geometryOver) {
        geometryOverCount += 1;
        considerRescue(state, naturalWidth, lineWidth, fitness);
        continue;
      }
      if (badness > tolerance) {
        thresholdFailures += 1;
        considerRescue(state, naturalWidth, lineWidth, fitness);
        continue;
      }

      const penalty = final ? 0 : breakpoint.penalty;
      const base = pass.linePenalty + badness;
      let demerits = Math.abs(base) >= 10_000 ? MAX_DEMERITS : base * base;
      if (penalty > 0) {
        demerits += penalty * penalty;
      } else if (penalty < 0 && penalty > -KP_INF_PENALTY) {
        demerits -= penalty * penalty;
      }
      const flagged = !final &&
        (breakpoint.kind === "discretionary" || breakpoint.flagged);
      if (flagged && state.prevFlagged) {
        demerits += pass.doubleHyphenDemerits;
      }
      if (final && state.prevFlagged) {
        demerits += pass.finalHyphenDemerits;
      }
      if (Math.abs(fitness - state.fitness) > 1) {
        demerits += pass.adjacentFitnessDemerits;
      }
      if (
        final && pass.shortFinalLineDemerits > 0 && state.line > 0 &&
        naturalWidth < lineWidth * 0.18
      ) {
        demerits += pass.shortFinalLineDemerits;
      }
      const total = state.demerits + demerits;
      const lineResult: RawLine = {
        start: state.pos,
        end: breakIndex,
        breakItem: final ? -1 : breakIndex,
        breakKind: breakpoint.kind,
        penalty,
        width: lineWidth,
        naturalWidth,
        ratio,
        final,
        explicitBreak: breakpoint.explicit || forced,
        adjustMode,
        chosenOrder,
        capacity,
        delta,
        overfull: false,
      };
      const created: State = {
        pos: final ? count : breakIndex + 1,
        line: state.line + 1,
        fitness,
        demerits: total,
        prev: state,
        lineResult,
        carry: breakpoint.kind === "discretionary"
          ? breakpoint.postWidth
          : 0,
        prevFlagged: flagged,
      };
      anyFeasible = true;
      store(created);
    }

    const rescue = rescueRef.value;
    if (
      !anyFeasible && rescue && finalPass && pass.allowOverfull &&
      (forcedLike || (thresholdFailures === 0 && geometryOverCount > 0))
    ) {
      const baseline = rescue.state;
      const naturalWidth = rescue.naturalWidth;
      const lineWidth = rescue.width;
      const overfull = naturalWidth > lineWidth + EPSILON;
      const ratio = overfull
        ? -(naturalWidth - lineWidth) / Math.max(lineWidth, EPSILON)
        : 0;
      const penalty = final ? 0 : breakpoint.penalty;
      const flagged = !final &&
        (breakpoint.kind === "discretionary" || breakpoint.flagged);
      const lineResult: RawLine = {
        start: baseline.pos,
        end: breakIndex,
        breakItem: final ? -1 : breakIndex,
        breakKind: breakpoint.kind,
        penalty,
        width: lineWidth,
        naturalWidth,
        ratio,
        final,
        explicitBreak: breakpoint.explicit || forced,
        adjustMode: "none",
        chosenOrder: 0,
        capacity: 0,
        delta: lineWidth - naturalWidth,
        overfull,
      };
      const created: State = {
        pos: final ? count : breakIndex + 1,
        line: baseline.line + 1,
        fitness: rescue.fitness,
        demerits: baseline.demerits,
        prev: baseline,
        lineResult,
        carry: breakpoint.kind === "discretionary"
          ? breakpoint.postWidth
          : 0,
        prevFlagged: flagged,
      };
      anyFeasible = true;
      store(created);
    }

    if (final) {
      if (finalByLine.size === 0) return null;
      return chooseFinal(finalByLine, pass.looseness, finalPass);
    }
    if (forced) {
      if (next.size === 0) return null;
      active.clear();
      for (const [key, value] of next) active.set(key, value);
      continue;
    }

    for (const [key, state] of active) {
      if (state.pos > breakIndex) continue;
      const width = widthForLine(state.line);
      const natural = widthPrefix[breakIndex]! - widthPrefix[state.pos]! +
        state.carry;
      if (alignment === "ragged") {
        if (natural > width + EPSILON) active.delete(key);
      } else {
        const shrink = shrinkPrefix[0]![breakIndex]! -
          shrinkPrefix[0]![state.pos]!;
        if (natural - shrink > width + EPSILON) active.delete(key);
      }
    }
    if (active.size > pass.maxActive) {
      const kept = [...active.entries()]
        .sort((left, right) => left[1].demerits - right[1].demerits)
        .slice(0, pass.maxActive);
      active.clear();
      for (const [key, value] of kept) active.set(key, value);
    }
    for (const [key, value] of next) {
      const existing = active.get(key);
      if (!existing || value.demerits < existing.demerits) {
        active.set(key, value);
      }
    }
    if (active.size === 0) return null;
  }
  return null;
}

export function solveKp(
  items: readonly KpItem[],
  contentWidth: number,
  firstIndent = 0,
  alignment: KpAlignment = "justify",
  options: KpSolveOptions = {},
): KpPlan | null {
  if (!Number.isFinite(contentWidth) || contentWidth <= 0) return null;
  const pass = preferredPreset(options);
  if (items.length > pass.maxItems) return null;
  if (items.length === 0) {
    return {
      items: [],
      lines: [],
      alignment,
      contentWidth,
      firstIndent: Math.max(0, firstIndent),
    };
  }
  const indent = Math.max(0, firstIndent);
  if (indent >= contentWidth && !(pass.lineWidths && pass.lineWidths.length > 0)) {
    return null;
  }

  const attempt = (
    allowHyphenation: boolean,
    tolerance: number,
    extraStretch: number,
    finalPass: boolean,
  ): State | null => solvePass(
    items,
    contentWidth,
    indent,
    alignment,
    buildBreakpoints(items, allowHyphenation),
    pass,
    tolerance,
    extraStretch,
    finalPass,
  );

  let best: State | null = null;
  if (pass.pretolerance >= 0) {
    best = attempt(false, pass.pretolerance, 0, false);
  }
  if (!best) {
    best = attempt(
      pass.hyphenate,
      pass.tolerance,
      0,
      pass.emergencyStretch <= 0,
    );
  }
  if (!best && pass.emergencyStretch > 0) {
    best = attempt(
      pass.hyphenate,
      pass.tolerance,
      pass.emergencyStretch,
      true,
    );
  }
  if (!best && pass.fallbackTolerance > pass.tolerance) {
    best = attempt(
      pass.hyphenate,
      pass.fallbackTolerance,
      pass.emergencyStretch,
      true,
    );
  }
  if (!best) return null;

  return {
    items,
    lines: reconstructLines(best, items, alignment),
    alignment,
    contentWidth,
    firstIndent: indent,
  };
}
