import assert from "node:assert/strict";
import test from "node:test";

import {
  badnessOf,
  KP_DECENT_FIT,
  KP_LOOSE_FIT,
  KP_TIGHT_FIT,
  KP_VERY_LOOSE_FIT,
  shrinkFitness,
  stretchFitness,
} from "../src/editor/knuth-plass/badness.ts";
import { hyphenationCuts } from "../src/editor/knuth-plass/hyphenate.ts";
import {
  buildKpItems,
  KP_EJECT_PENALTY,
  KP_FORBIDDEN_PENALTY,
  solveKp,
} from "../src/editor/knuth-plass/solver.ts";
import {
  canBreakBetween,
  isBreakableSpace,
  isCjkGrapheme,
} from "../src/editor/knuth-plass/rules.ts";
import type { KpItem, KpUnit } from "../src/editor/knuth-plass/types.ts";

function units(
  text: string,
  width = 10,
  fontSize = 10,
  spaceWidth = 5,
): KpUnit[] {
  const result: KpUnit[] = [];
  let offset = 0;
  for (const character of Array.from(text)) {
    const whiteSpace = isBreakableSpace(character);
    result.push({
      text: character,
      from: offset,
      to: offset + character.length,
      width: whiteSpace ? spaceWidth : width,
      fontSize,
      cjk: isCjkGrapheme(character),
      whiteSpace,
      styleKey: "test",
    });
    offset += character.length;
  }
  return result;
}

function box(width: number): KpItem {
  return {
    kind: "box",
    from: 0,
    to: 0,
    width,
    stretch: 0,
    shrink: 0,
    whiteSpace: false,
    cjk: false,
    fontSize: 10,
  };
}

function glue(
  width: number,
  stretch: number,
  shrink: number,
  penalty = 0,
): Extract<KpItem, { kind: "glue" }> {
  return {
    kind: "glue",
    from: 0,
    to: 0,
    width,
    stretch,
    shrink,
    penalty,
    whiteSpace: true,
    cjk: false,
    fontSize: 10,
  };
}

test("CJK line-start and line-end rules block kinsoku breaks", () => {
  assert.equal(canBreakBetween("\u4e2d", "\u6587"), true);
  assert.equal(canBreakBetween("\u4e2d", "\u3002"), false);
  assert.equal(canBreakBetween("\u201c", "\u4e2d"), false);
  assert.equal(canBreakBetween("\u4e2d", "\u00a0"), false);
});

test("buildKpItems groups Latin words, spaces, CJK and explicit hyphens", () => {
  const latin = buildKpItems(units("aa bb"));
  assert.equal(latin.length, 3);
  assert.equal(latin[0]?.kind, "box");
  assert.equal(latin[1]?.kind, "glue");
  assert.equal(latin[2]?.kind, "box");
  if (latin[0]?.kind !== "box") throw new Error("box");
  if (latin[1]?.kind !== "glue") throw new Error("glue");
  assert.equal(latin[0].width, 20);
  assert.equal(latin[1].width, 5);
  assert.equal(latin[1].penalty, 0);

  const cjk = buildKpItems(units("\u4e2d\u6587"));
  assert.equal(cjk.length, 3);
  assert.equal(cjk[1]?.kind, "glue");
  if (cjk[1]?.kind !== "glue") throw new Error("glue");
  assert.equal(cjk[1].width, 0);
  assert.equal(cjk[1].penalty, 0);

  const hyphen = buildKpItems(units("a-b"));
  const disc = hyphen.find((item) => item.kind === "discretionary");
  assert.ok(disc);
  if (disc?.kind !== "discretionary") throw new Error("disc");
  assert.equal(disc.preText, "");
  assert.equal(disc.width, 0);
  assert.equal(disc.hyphenation, false);
});

test("Liang cuts become discretionary hyphen breakpoints", () => {
  const cuts = hyphenationCuts("typesetting");
  assert.ok(cuts.includes(4) && cuts.includes(7));
  const items = buildKpItems(units("typesetting"));
  const discretionary = items.filter((item) => item.kind === "discretionary");
  assert.equal(discretionary.length, 2);
  const plan = solveKp(items, 75, 0, "ragged");
  assert.ok(plan);
  assert.equal(plan.lines.length, 2);
  const first = plan.lines[0]!;
  assert.equal(plan.items[first.breakItem]?.kind, "discretionary");
  assert.equal(
    solveKp(items, 75, 0, "ragged", {
      hyphenate: false,
      allowOverfull: false,
    }),
    null,
  );
});

test("forbidden and soft penalties control available breakpoints", () => {
  const blocked = buildKpItems(units("a ?"));
  const blockedGlue = blocked.find((item) => item.kind === "glue");
  assert.ok(blockedGlue?.kind === "glue");
  assert.equal(blockedGlue.penalty, KP_FORBIDDEN_PENALTY);

  const items: KpItem[] = [
    box(10),
    glue(20, 10, 6.67),
    box(10),
    glue(10, 5, 3.33),
    box(10),
    glue(20, 10, 6.67),
    box(10),
    glue(10, 5, 3.33),
    box(10),
  ];
  const neutral = solveKp(items, 60, 0, "justify");
  assert.ok(neutral);
  assert.equal(neutral.lines[0]?.end, 5);

  const penalized = items.map((item, index) =>
    index === 5 && item.kind === "glue" ? { ...item, penalty: 1_000 } : item,
  );
  const discouraged = solveKp(penalized, 60, 0, "justify");
  assert.ok(discouraged);
  assert.equal(discouraged.lines[0]?.end, 3);

  const encouraged = items.map((item, index) =>
    index === 3 && item.kind === "glue" ? { ...item, penalty: -1_000 } : item,
  );
  const negative = solveKp(encouraged, 60, 0, "justify");
  assert.ok(negative);
  assert.equal(negative.lines[0]?.end, 3);

  const forbidden = items.map((item, index) =>
    index === 5 && item.kind === "glue"
      ? { ...item, penalty: KP_FORBIDDEN_PENALTY }
      : item,
  );
  const blockedPlan = solveKp(forbidden, 60, 0, "justify");
  assert.ok(blockedPlan);
  assert.equal(blockedPlan.lines[0]?.end, 3);
});

test("TeX82 tolerance and fallback passes reject and recover", () => {
  const items = buildKpItems(units("aa bb cc"));
  assert.equal(
    solveKp(items, 50, 0, "justify", {
      pretolerance: -1,
      tolerance: 100,
      fallbackTolerance: 100,
      allowOverfull: false,
    }),
    null,
  );
  const rescued = solveKp(items, 50, 0, "justify", {
    pretolerance: -1,
    tolerance: 100,
    fallbackTolerance: 100,
  });
  assert.ok(rescued);
  assert.equal(rescued.lines[0]?.overfull, true);
  const strict = solveKp(items, 50, 0, "justify", {
    pretolerance: -1,
    tolerance: 800,
    fallbackTolerance: 800,
  });
  assert.ok(strict);
  assert.equal(strict.lines.length, 2);
  const relaxed = solveKp(items, 50, 0, "justify");
  assert.ok(relaxed);
  assert.equal(relaxed.lines.length, 2);
});

test("glue orders, forced penalties and line widths follow the TeX model", () => {
  const ordered: KpItem[] = [
    box(10),
    { ...glue(0, 10, 0), stretchOrder: 1 },
    box(10),
    glue(0, 0, 0),
    box(10),
  ];
  const plan = solveKp(ordered, 25, 0, "justify");
  assert.ok(plan);
  assert.equal(plan.lines.length, 2);
  assert.equal(plan.lines[0]?.ratio, 1);
  assert.equal(plan.lines[0]?.adjustments.get(1), 5);

  const forced = solveKp(
    [
      box(10),
      {
        kind: "penalty",
        from: 0,
        to: 0,
        penalty: KP_EJECT_PENALTY,
        flagged: false,
        explicit: true,
        fontSize: 10,
      },
      box(10),
    ],
    100,
    0,
    "justify",
  );
  assert.ok(forced);
  assert.equal(forced.lines.length, 2);
  assert.equal(forced.lines[0]?.breakKind, "penalty");
  assert.equal(forced.lines[0]?.explicitBreak, true);

  const widths = solveKp(itemsFromWords(["aa", "bb", "cc", "dd"]), 80, 0, "ragged", {
    lineWidths: [35, 80],
  });
  assert.ok(widths);
  assert.equal(widths.lines[0]?.width, 35);
  assert.equal(widths.lines[1]?.width, 80);
});

function itemsFromWords(words: string[]): KpItem[] {
  return buildKpItems(units(words.join(" ")));
}

test("kinsoku punctuation remains with the preceding character", () => {
  const items = buildKpItems(units("\u4e2d\u3002\u6587"));
  const breakable = items
    .map((item, index) => ({ item, index }))
    .filter(
      ({ item }) =>
        item.kind === "glue" && item.penalty < KP_FORBIDDEN_PENALTY,
    );
  assert.equal(breakable.length, 1);
  assert.equal(breakable[0]?.index, 2);
  const plan = solveKp(items, 22, 0, "ragged");
  assert.ok(plan);
  assert.ok(plan.lines.length >= 2);
  assert.equal(plan.items[plan.lines[1]!.start]?.from, 2);
});

test("CJK punctuation can compress and hang into the margin", () => {
  const closing = buildKpItems(units("\u4e2d\u3002a"));
  const closingBox = closing.find(
    (item) => item.kind === "box" && item.from === 1,
  );
  assert.ok(closingBox?.kind === "box");
  assert.equal(closingBox.compress, "left");
  assert.equal(closingBox.shrink, 2.5);
  assert.equal(closingBox.hangRight, 5);

  const opening = buildKpItems(units("\uff08a"));
  const openingBox = opening.find((item) => item.kind === "box");
  assert.ok(openingBox?.kind === "box");
  assert.equal(openingBox.compress, "right");

  const hanging = solveKp(
    buildKpItems(units("\u4e2d\u3002 \u4e2d\u6587")),
    15,
    0,
    "ragged",
  );
  assert.ok(hanging);
  assert.equal(hanging.lines[0]?.naturalWidth, 15);

  const compressed = solveKp(
    buildKpItems(units("\uff08\u4e2d\u6587 a b")),
    28,
    0,
    "justify",
  );
  assert.ok(compressed);
  assert.ok((compressed.lines[0]?.adjustments.get(0) ?? 0) < 0);
});

test("justification distributes slack and leaves the final line ragged", () => {
  const items = buildKpItems(units("aa bb cc dd"));
  const plan = solveKp(items, 46, 0, "justify");
  assert.ok(plan);
  assert.equal(plan.lines.length, 2);
  const first = plan.lines[0]!;
  const second = plan.lines[1]!;
  assert.equal(first.final, false);
  assert.equal(second.final, true);
  assert.ok(first.adjustments.size > 0);
  let total = first.naturalWidth;
  for (const adjustment of first.adjustments.values()) total += adjustment;
  assert.ok(Math.abs(total - first.width) < 0.01);
  assert.equal(second.adjustments.size, 0);
});

test("ragged lines respect width and overwide words fail", () => {
  const items = buildKpItems(units("aa bb cc dd"));
  const plan = solveKp(items, 46, 0, "ragged");
  assert.ok(plan);
  for (const line of plan.lines) {
    assert.ok(line.naturalWidth <= line.width + 0.01);
  }
  const overwide = buildKpItems(units("aaaaaaaa", 10));
  assert.equal(
    solveKp(overwide, 30, 0, "ragged", { allowOverfull: false }),
    null,
  );
  const rescued = solveKp(overwide, 30, 0, "ragged");
  assert.ok(rescued);
  assert.equal(rescued.lines.length, 1);
  assert.equal(rescued.lines[0]?.overfull, true);
  const empty = solveKp([], 200, 0, "ragged");
  assert.ok(empty);
  assert.equal(empty.lines.length, 0);
});

test("first line indent and discretionary widths are honoured", () => {
  const items = buildKpItems(units("aa bb cc"));
  const plan = solveKp(items, 50, 12, "ragged");
  assert.ok(plan);
  assert.equal(plan.lines[0]?.width, 38);
  assert.equal(plan.firstIndent, 12);
});

test("TeX82 badness rounding and fitness classes match the reference", () => {
  assert.equal(badnessOf(0, 10), 0);
  assert.equal(badnessOf(10, 0), 10_000);
  assert.equal(badnessOf(1, 1), 100);
  assert.equal(badnessOf(2, 1), 800);
  assert.equal(badnessOf(3, 1), 2_698);
  assert.equal(badnessOf(10, 20), 12);
  assert.equal(badnessOf(100, 3), 10_000);
  assert.equal(stretchFitness(12), KP_DECENT_FIT);
  assert.equal(stretchFitness(13), KP_LOOSE_FIT);
  assert.equal(stretchFitness(99), KP_LOOSE_FIT);
  assert.equal(stretchFitness(100), KP_VERY_LOOSE_FIT);
  assert.equal(shrinkFitness(12), KP_DECENT_FIT);
  assert.equal(shrinkFitness(13), KP_TIGHT_FIT);
});

test("looseness selects the requested line count before final fallback", () => {
  const items = buildKpItems(units("aa bb cc dd ee ff gg hh"));
  const normal = solveKp(items, 90, 0, "justify");
  assert.ok(normal);
  assert.equal(normal.lines.length, 2);
  const looser = solveKp(items, 90, 0, "justify", { looseness: 1 });
  assert.ok(looser);
  assert.equal(looser.lines.length, 3);
  const loosest = solveKp(items, 90, 0, "justify", { looseness: 2 });
  assert.ok(loosest);
  assert.equal(loosest.lines.length, 4);
  const twoPass = solveKp(items, 90, 0, "justify", {
    looseness: 1,
    pretolerance: 10_000,
  });
  assert.ok(twoPass);
  assert.equal(twoPass.lines.length, 3);
});

test("hyphen and explicit-hyphen penalties are configurable", () => {
  const hyphenated = buildKpItems(units("typesetting"), {
    hyphenPenalty: 777,
  });
  const hyphenDiscs = hyphenated.filter((item) =>
    item.kind === "discretionary"
  );
  assert.equal(hyphenDiscs.length, 2);
  assert.ok(hyphenDiscs.every((item) =>
    item.kind === "discretionary" && item.penalty === 777
  ));
  const explicit = buildKpItems(units("a-b"), {
    explicitHyphenPenalty: 321,
  });
  const explicitDisc = explicit.find((item) =>
    item.kind === "discretionary"
  );
  assert.ok(explicitDisc?.kind === "discretionary");
  assert.equal(explicitDisc.penalty, 321);
});
