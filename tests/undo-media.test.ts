import assert from "node:assert/strict";
import test from "node:test";
import { EditHistory } from "../src/editor/undo.ts";
import {
  imageDestinationTarget,
  imageSourceTarget,
  linkSourceTarget,
  planPickedImage,
} from "../src/editor/media-actions.ts";
import { lexInline } from "../src/parse/inline-lexer.ts";

test("undo and redo restore snapshots", () => {
  const history = new EditHistory();
  const a = { markdown: "a", selection: null };
  const c = { markdown: "c", selection: null };
  history.record(a, "input", 1000);
  assert.deepEqual(history.undo(c), a);
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), true);
  assert.deepEqual(history.redo(a), c);
});

test("rapid input events group into one undo step", () => {
  const history = new EditHistory();
  history.record({ markdown: "a", selection: null }, "input", 1000);
  history.record({ markdown: "ab", selection: null }, "input", 1200);
  history.record({ markdown: "abc", selection: null }, "input", 1300);
  assert.deepEqual(history.undo({ markdown: "abc", selection: null }), {
    markdown: "a",
    selection: null,
  });
});

test("commands never group with input", () => {
  const history = new EditHistory();
  history.record({ markdown: "a", selection: null }, "input", 1000);
  history.record({ markdown: "a+", selection: null }, "command", 1100);
  assert.deepEqual(history.undo({ markdown: "x", selection: null }), {
    markdown: "a+",
    selection: null,
  });
  assert.deepEqual(history.undo({ markdown: "a+", selection: null }), {
    markdown: "a",
    selection: null,
  });
});

test("redo stack clears after new edit", () => {
  const history = new EditHistory();
  history.record({ markdown: "a", selection: null }, "input", 1);
  history.undo({ markdown: "b", selection: null });
  history.record({ markdown: "c", selection: null }, "input", 2);
  assert.equal(history.canRedo(), false);
});

test("clear resets history", () => {
  const history = new EditHistory();
  history.record({ markdown: "a", selection: null }, "input", 1);
  history.clear();
  assert.equal(history.canUndo(), false);
  assert.equal(history.canRedo(), false);
});

function imageTarget(source: string) {
  const token = lexInline(source).find((item) => item.type === "image")!;
  assert.ok(token);
  return { blockId: "b1", blockSource: source, token };
}

test("image destination target points inside empty destination", () => {
  const target = imageTarget("![]()");
  assert.deepEqual(imageDestinationTarget(target), {
    blockId: "b1",
    anchor: 4,
    head: 4,
  });
});

test("image source target selects alt range", () => {
  const target = imageTarget("before ![alt](img.png) after");
  const selection = imageSourceTarget(target);
  assert.equal(target.blockSource.slice(selection.anchor, selection.head), "alt");
});

test("link source target reveals label start", () => {
  const token = lexInline("[label](u)")[0]!;
  const selection = linkSourceTarget({
    blockId: "b1",
    blockSource: "[label](u)",
    token,
  });
  assert.equal(selection.anchor, 1);
});

test("planPickedImage replaces token and selects alt", () => {
  const source = "x ![]() y";
  const target = imageTarget(source);
  const plan = planPickedImage(target, { src: "photos/cat.png" })!;
  assert.equal(plan.newSource, "x ![cat](photos/cat.png) y");
  assert.equal(
    plan.newSource.slice(plan.anchor, plan.head),
    "cat",
  );
});

test("planPickedImage prefers explicit alt and preserves existing alt", () => {
  const target = imageTarget("![old]()");
  const explicit = planPickedImage(target, { src: "a/b.png", alt: "new" })!;
  assert.equal(explicit.newSource, "![new](a/b.png)");
  const kept = planPickedImage(imageTarget("![old](x)"), { src: "b.png" })!;
  assert.equal(kept.newSource, "![old](b.png)");
});

test("planPickedImage rejects blank source", () => {
  const target = imageTarget("![]()");
  assert.equal(planPickedImage(target, { src: "   " }), null);
});
