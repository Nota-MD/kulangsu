import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/parse/block-parser.ts";
import { serializeDocument } from "../src/model/document.ts";
import {
  editAcrossRange,
  replaceDocumentRange,
  selectedSourceText,
} from "../src/editor/range-commands.ts";
import type { DocumentSelectionRange } from "../src/editor/dom-selection.ts";

function range(
  doc: ReturnType<typeof parseDocument>,
  a: number,
  aOffset: number,
  b: number,
  bOffset: number,
): DocumentSelectionRange {
  return {
    anchor: { blockId: doc.blocks[a]!.id, offset: aOffset },
    head: { blockId: doc.blocks[b]!.id, offset: bOffset },
  };
}

test("replaceDocumentRange deletes across blocks and normalizes backwards", () => {
  const doc = parseDocument("hello\n\nworld");
  const forward = replaceDocumentRange(doc, range(doc, 0, 2, 2, 3), "", 0)!;
  assert.equal(serializeDocument(forward.doc), "held");
  assert.equal(forward.doc.blocks.length, 1);
  assert.equal(forward.selection.anchor, 2);

  const backward = replaceDocumentRange(doc, range(doc, 2, 3, 0, 2), "", 0)!;
  assert.equal(serializeDocument(backward.doc), "held");
  assert.equal(backward.selection.anchor, 2);
});

test("replaceDocumentRange inserts text across blocks with caret", () => {
  const doc = parseDocument("hello\n\nworld");
  const replaced = replaceDocumentRange(
    doc,
    range(doc, 0, 2, 2, 3),
    "XY",
    "XY".length,
  )!;
  assert.equal(serializeDocument(replaced.doc), "heXYld");
  assert.equal(replaced.selection.anchor, 4);
});

test("replaceDocumentRange replaces within a single block", () => {
  const doc = parseDocument("abcd");
  const replaced = replaceDocumentRange(doc, range(doc, 0, 1, 0, 3), "X")!;
  assert.equal(serializeDocument(replaced.doc), "aXd");
  assert.equal(replaced.selection.anchor, 2);
});

test("cross-block delete preserves surrounding blocks", () => {
  const doc = parseDocument("# h\n\none\n\ntwo");
  const removed = replaceDocumentRange(doc, range(doc, 2, 1, 4, 1), "", 0)!;
  assert.equal(serializeDocument(removed.doc), "# h\n\nowo");
  assert.deepEqual(
    removed.doc.blocks.map((block) => block.type),
    ["heading", "blank", "paragraph"],
  );
  assert.equal(removed.selection.blockId, removed.doc.blocks[2]!.id);
  assert.equal(removed.selection.anchor, 1);
});

test("cross-block enter splits after clearing selection", () => {
  const doc = parseDocument("hello\n\nworld");
  const outcome = editAcrossRange(doc, range(doc, 0, 2, 2, 3), "Enter", false)!;
  assert.equal(serializeDocument(outcome.doc), "he\n\nld");
  assert.equal(outcome.selection.blockId, outcome.doc.blocks[2]!.id);
  assert.equal(outcome.selection.anchor, 0);
});

test("cross-block typing auto-pairs unless the source block is raw", () => {
  const doc = parseDocument("hello\n\nworld");
  const paired = editAcrossRange(doc, range(doc, 0, 2, 2, 3), "(", false)!;
  assert.equal(serializeDocument(paired.doc), "he()ld");
  assert.equal(paired.selection.anchor, 3);

  const list = parseDocument("- one\n- two");
  const cleared = editAcrossRange(list, range(list, 0, 2, 1, 5), "Backspace", false)!;
  assert.equal(serializeDocument(cleared.doc), "- ");
  assert.equal(cleared.doc.blocks[0]!.type, "listItem");

  const code = parseDocument("```\na\n```\nafter");
  const raw = editAcrossRange(code, range(code, 0, 6, 1, 0), "(", false)!;
  assert.equal(raw.doc.blocks[0]!.source.includes("("), true);
  assert.equal(raw.doc.blocks[0]!.source.includes(")"), false);
});

test("editAcrossRange ignores same-block ranges", () => {
  const doc = parseDocument("hello");
  assert.equal(editAcrossRange(doc, range(doc, 0, 1, 0, 3), "Enter", false), null);
});

test("selectedSourceText keeps markdown source across blocks", () => {
  const doc = parseDocument("hello **world**\n\n- item\n- two");
  assert.equal(
    selectedSourceText(doc, range(doc, 0, 0, 0, 5)),
    "hello",
  );
  assert.equal(
    selectedSourceText(doc, range(doc, 0, 6, 2, 2)),
    "**world**\n\n- ",
  );
  assert.equal(
    selectedSourceText(doc, range(doc, 2, 2, 3, 5)),
    "item\n- two",
  );
  assert.equal(selectedSourceText(doc, range(doc, 2, 2, 2, 2)), "");
  assert.equal(selectedSourceText(doc, range(doc, 2, 4, 2, 2)), "it");
});
