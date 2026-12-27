import assert from "node:assert/strict";
import test from "node:test";

import { parseDocument } from "../src/parse/block-parser.ts";
import { diffBlockSteps, inlineDiff } from "../src/editor/review-diff.ts";

test("inlineDiff locates insertions at the start, middle and end", () => {
  const start = inlineDiff("中文", " 中文");
  assert.ok(start);
  const startInsert = start.find((part) => part.kind === "insert");
  assert.equal(startInsert?.kind, "insert");
  if (startInsert?.kind === "insert") {
    assert.equal(startInsert.at, 0);
    assert.equal(startInsert.text, " ");
  }
  const middle = inlineDiff("中文English", "中文 English");
  assert.ok(middle);
  assert.ok(middle.some((part) => part.kind === "insert" && part.text === " "));
  const end = inlineDiff("中文", "中文!");
  assert.ok(end);
  const endInsert = end.find((part) => part.kind === "insert");
  assert.equal(endInsert?.kind, "insert");
  if (endInsert?.kind === "insert") assert.equal(endInsert.at, 2);
});

test("diffBlockSteps pairs changed blocks and keeps unchanged blocks", () => {
  const oldBlocks = parseDocument("# Title\n\nold text\n\nsame").blocks;
  const newBlocks = parseDocument("# Title\n\nnew text\n\nsame").blocks;
  const steps = diffBlockSteps(oldBlocks, newBlocks);
  assert.ok(steps.some((step) => step.kind === "same"));
  assert.ok(steps.some((step) => step.kind === "change"));
  const changed = steps.find((step) => step.kind === "change");
  assert.ok(changed?.kind === "change");
  if (changed?.kind === "change") {
    assert.equal(changed.oldBlock.source, "old text");
    assert.equal(changed.newBlock.source, "new text");
  }
  const added = diffBlockSteps(
    parseDocument("a").blocks,
    parseDocument("a\n\n### Added").blocks,
  );
  assert.ok(added.some((step) => step.kind === "add"));
});
