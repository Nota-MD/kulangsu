import assert from "node:assert/strict";
import test from "node:test";
import { resetBlockIds, serializeDocument } from "../src/model/document.ts";
import {
  backspaceAtBoundary,
  codeFenceInsertion,
  indentListItem,
  insertSoftBreak,
  replaceBlockSource,
  splitBlockOnEnter,
  toggleTask,
  verticalNavigation,
} from "../src/editor/block-commands.ts";
import { parseDocument } from "../src/parse/block-parser.ts";
import { deleteForward } from "../src/editor/delete-commands.ts";
import { mathHorizontalBoundary } from "../src/editor/navigation-commands.ts";

function docFrom(markdown: string, seed = 1) {
  resetBlockIds(seed);
  return parseDocument(markdown);
}

function selectionCaret(doc: ReturnType<typeof parseDocument>, index: number, caret: number) {
  return { blockId: doc.blocks[index]!.id, anchor: caret, head: caret };
}

test("replaceBlockSource keeps type and clamps caret", () => {
  const doc = docFrom("hello");
  const id = doc.blocks[0]!.id;
  const outcome = replaceBlockSource(doc, id, "hello world", 99);
  assert.equal(outcome.doc.blocks.length, 1);
  assert.equal(outcome.doc.blocks[0]!.source, "hello world");
  assert.deepEqual(outcome.selection, { blockId: id, anchor: 11, head: 11 });
});

test("replaceBlockSource reparses block type for single-line edits", () => {
  const doc = docFrom("plain");
  const id = doc.blocks[0]!.id;
  const heading = replaceBlockSource(doc, id, "# title", 7);
  assert.equal(heading.doc.blocks[0]!.type, "heading");
  assert.equal(heading.doc.blocks[0]!.attrs.level, 1);
  assert.equal(heading.selection.blockId, id);
  const list = replaceBlockSource(doc, id, "- item", 6);
  assert.equal(list.doc.blocks[0]!.type, "listItem");
});

test("replaceBlockSource splits pasted multiline source", () => {
  const doc = docFrom("intro");
  const id = doc.blocks[0]!.id;
  const outcome = replaceBlockSource(doc, id, "a\n\nb", 4);
  assert.equal(serializeDocument(outcome.doc), "a\n\nb");
  assert.deepEqual(
    outcome.doc.blocks.map((block) => block.type),
    ["paragraph", "blank", "paragraph"],
  );
  const selected = outcome.doc.blocks.find(
    (block) => block.id === outcome.selection.blockId,
  );
  assert.ok(selected);
  assert.equal(selected.source, "b");
  assert.equal(outcome.selection.anchor, 1);
});

test("replaceBlockSource preserves raw block type", () => {
  const doc = docFrom("```js\nlet a = 1;\n```");
  const id = doc.blocks[0]!.id;
  const outcome = replaceBlockSource(
    doc,
    id,
    "```js\nlet a = 1;\nlet b = 2;\n```",
    27,
    { keepType: true },
  );
  assert.equal(outcome.doc.blocks.length, 1);
  assert.equal(outcome.doc.blocks[0]!.type, "code");
  assert.equal(outcome.selection.anchor, 27);
});

test("enter splits heading into heading and paragraph", () => {
  resetBlockIds(1);
  const doc = parseDocument("# title");
  const outcome = splitBlockOnEnter(doc, doc.blocks[0]!.id, 3);
  assert.deepEqual(
    outcome.doc.blocks.map((block) => [block.type, block.source]),
    [
      ["heading", "# t"],
      ["paragraph", "itle"],
    ],
  );
  assert.equal(outcome.selection.anchor, 0);
  assert.equal(outcome.selection.blockId, outcome.doc.blocks[1]!.id);
});

test("enter at heading marker start converts to paragraph", () => {
  resetBlockIds(1);
  const doc = parseDocument("## head");
  const outcome = splitBlockOnEnter(doc, doc.blocks[0]!.id, 0);
  assert.equal(outcome.doc.blocks.length, 1);
  assert.equal(outcome.doc.blocks[0]!.type, "paragraph");
  assert.equal(outcome.doc.blocks[0]!.source, "head");
});

test("enter in paragraph inserts blank separator block", () => {
  resetBlockIds(1);
  const doc = parseDocument("hello");
  const outcome = splitBlockOnEnter(doc, doc.blocks[0]!.id, 5);
  assert.equal(serializeDocument(outcome.doc), "hello\n\n");
  assert.deepEqual(
    outcome.doc.blocks.map((block) => block.type),
    ["paragraph", "blank", "paragraph"],
  );
  assert.equal(outcome.doc.blocks[2]!.source, "");
  assert.equal(outcome.selection.blockId, outcome.doc.blocks[2]!.id);
});

test("enter creates next list item and increments ordered markers", () => {
  resetBlockIds(1);
  const unordered = parseDocument("- item");
  const next = splitBlockOnEnter(unordered, unordered.blocks[0]!.id, 6);
  assert.equal(serializeDocument(next.doc), "- item\n- ");
  assert.equal(next.doc.blocks[1]!.type, "listItem");
  assert.equal(next.selection.anchor, 2);

  resetBlockIds(1);
  const ordered = parseDocument("3. item");
  const numbered = splitBlockOnEnter(ordered, ordered.blocks[0]!.id, 7);
  assert.equal(serializeDocument(numbered.doc), "3. item\n4. ");

  resetBlockIds(1);
  const task = parseDocument("- [x] done");
  const taskNext = splitBlockOnEnter(task, task.blocks[0]!.id, 10);
  assert.equal(serializeDocument(taskNext.doc), "- [x] done\n- [ ] ");
  assert.equal(taskNext.selection.anchor, 6);
});

test("enter on a soft line break consumes it instead of adding an empty line", () => {
  resetBlockIds(1);
  const listDoc = parseDocument("- first\n- second\nthird");
  const item = listDoc.blocks[1]!;
  const listSplit = splitBlockOnEnter(
    listDoc,
    item.id,
    item.source.indexOf("\n"),
  );
  assert.equal(serializeDocument(listSplit.doc), "- first\n- second\n- third");
  assert.equal(listSplit.doc.blocks[2]!.type, "listItem");
  assert.equal(listSplit.selection.anchor, 2);

  resetBlockIds(1);
  const startDoc = parseDocument("- second\nthird");
  const startItem = startDoc.blocks[0]!;
  const startSplit = splitBlockOnEnter(
    startDoc,
    startItem.id,
    startItem.source.indexOf("\n") + 1,
  );
  assert.equal(serializeDocument(startSplit.doc), "- second\n- third");
  assert.equal(startSplit.selection.anchor, 2);

  resetBlockIds(1);
  const paraDoc = parseDocument("line1\nline2");
  const paraSplit = splitBlockOnEnter(paraDoc, paraDoc.blocks[0]!.id, 5);
  assert.equal(serializeDocument(paraSplit.doc), "line1\n\nline2");
});

test("enter on empty list item exits list", () => {
  resetBlockIds(1);
  const doc = parseDocument("- ");
  const outcome = splitBlockOnEnter(doc, doc.blocks[0]!.id, 2);
  assert.equal(outcome.doc.blocks.length, 1);
  assert.equal(outcome.doc.blocks[0]!.type, "paragraph");
  assert.equal(outcome.doc.blocks[0]!.source, "");
});

test("enter splits quote keeping prefix", () => {
  resetBlockIds(1);
  const doc = parseDocument("> quote");
  const outcome = splitBlockOnEnter(doc, doc.blocks[0]!.id, 4);
  assert.deepEqual(
    outcome.doc.blocks.map((block) => [block.type, block.source]),
    [
      ["quote", "> qu"],
      ["quote", "> ote"],
    ],
  );
  assert.equal(outcome.selection.anchor, 2);
});

test("enter in code block inserts newline inside block", () => {
  resetBlockIds(1);
  const doc = parseDocument("```\nabc\n```");
  const id = doc.blocks[0]!.id;
  const offset = 5;
  const outcome = splitBlockOnEnter(doc, id, offset);
  assert.equal(outcome.doc.blocks.length, 1);
  assert.equal(outcome.doc.blocks[0]!.source, "```\na\nbc\n```");
  assert.equal(outcome.selection.anchor, offset + 1);
});

test("backspace at heading start removes marker", () => {
  resetBlockIds(1);
  const doc = parseDocument("### heading");
  const outcome = backspaceAtBoundary(doc, doc.blocks[0]!.id, 4);
  assert.equal(outcome?.doc.blocks[0]!.type, "paragraph");
  assert.equal(outcome?.doc.blocks[0]!.source, "heading");
  assert.equal(outcome?.selection.anchor, 0);
});

test("backspace inside heading content is not handled", () => {
  const doc = parseDocument("## head");
  assert.equal(backspaceAtBoundary(doc, doc.blocks[0]!.id, 4), null);
});

test("backspace at list content start exits or outdents list", () => {
  resetBlockIds(1);
  const flat = parseDocument("- item");
  const exited = backspaceAtBoundary(flat, flat.blocks[0]!.id, 2);
  assert.equal(exited?.doc.blocks[0]!.type, "paragraph");
  assert.equal(exited?.doc.blocks[0]!.source, "item");

  resetBlockIds(1);
  const nested = parseDocument("  - item");
  const outdented = backspaceAtBoundary(nested, nested.blocks[0]!.id, 4);
  assert.equal(outdented?.doc.blocks[0]!.source, "- item");
  assert.equal(outdented?.selection.anchor, 2);
});

test("backspace at paragraph start removes separator and merges paragraph", () => {
  resetBlockIds(1);
  const doc = parseDocument("first\n\nsecond");
  const outcome = backspaceAtBoundary(doc, doc.blocks[2]!.id, 0);
  assert.equal(serializeDocument(outcome!.doc), "first\nsecond");
  assert.equal(outcome?.doc.blocks.length, 1);
  assert.equal(outcome?.doc.blocks[0]!.source, "first\nsecond");
  assert.equal(outcome?.selection.blockId, outcome?.doc.blocks[0]!.id);
  assert.equal(outcome?.selection.anchor, 6);
});

test("backspace after non-paragraph removes only the blank separator", () => {
  resetBlockIds(1);
  const doc = parseDocument("# heading\n\nbody");
  const outcome = backspaceAtBoundary(doc, doc.blocks[2]!.id, 0);
  assert.equal(serializeDocument(outcome!.doc), "# heading\nbody");
  assert.deepEqual(
    outcome?.doc.blocks.map((block) => [block.type, block.source]),
    [
      ["heading", "# heading"],
      ["paragraph", "body"],
    ],
  );
  assert.equal(outcome?.selection.blockId, doc.blocks[2]!.id);
  assert.equal(outcome?.selection.anchor, 0);
});

test("backspace at start of paragraph after single blank removes blank", () => {
  resetBlockIds(1);
  const doc = parseDocument("first\n\n");
  const outcome = backspaceAtBoundary(doc, doc.blocks[2]!.id, 0);
  assert.equal(outcome?.doc.blocks.length, 2);
  assert.equal(serializeDocument(outcome!.doc), "first\n");
});

test("backspace on first block start is unhandled", () => {
  const doc = parseDocument("first");
  assert.equal(backspaceAtBoundary(doc, doc.blocks[0]!.id, 0), null);
});

test("indentListItem shifts indent and updates selection", () => {
  resetBlockIds(1);
  const doc = parseDocument("- item");
  const id = doc.blocks[0]!.id;
  const indented = indentListItem(doc, id, 1);
  assert.equal(indented?.doc.blocks[0]!.source, "  - item");
  assert.equal(indented?.selection.anchor, 4);
  const outdented = indentListItem(indented!.doc, id, -1);
  assert.equal(outdented?.doc.blocks[0]!.source, "- item");
  assert.equal(indentListItem(indented!.doc, id, -5)?.doc.blocks[0]!.source, "- item");
});

test("indentListItem ignores non-list blocks", () => {
  const doc = parseDocument("plain");
  assert.equal(indentListItem(doc, doc.blocks[0]!.id, 1), null);
});

test("insertSoftBreak inserts newline inside block and replaces selection", () => {
  const doc = parseDocument("hello");
  const id = doc.blocks[0]!.id;
  const ins = insertSoftBreak(doc, id, 5, 5);
  assert.equal(ins.doc.blocks.length, 1);
  assert.equal(ins.doc.blocks[0]!.source, "hello\n");
  assert.deepEqual(ins.selection, { blockId: id, anchor: 6, head: 6 });
  const replaced = insertSoftBreak(doc, id, 1, 4);
  assert.equal(replaced.doc.blocks[0]!.source, "h\no");
  assert.equal(replaced.selection.anchor, 2);
});

test("codeFenceInsertion adds newline before a closing fence line", () => {
  assert.equal(codeFenceInsertion("```\n```", 4, "x"), "x\n");
  assert.equal(codeFenceInsertion("```\nabc\n```", 8, "x"), "x\n");
  assert.equal(codeFenceInsertion("```\nabc\n```", 4, "x"), "x");
  assert.equal(codeFenceInsertion("```\n\n```", 4, "x"), "x");
  assert.equal(codeFenceInsertion("$$\n$$", 3, "x"), "x\n");
  assert.equal(codeFenceInsertion("```\nx", 3, "x"), "x");
  assert.equal(codeFenceInsertion("```\n```", 4, "x\n"), "x\n");
});

test("verticalNavigation moves across blocks and keeps columns", () => {
  const doc = parseDocument("one\n\ntwo");
  const first = doc.blocks[0]!.id;
  const blank = doc.blocks[1]!.id;
  const second = doc.blocks[2]!.id;
  assert.deepEqual(verticalNavigation(doc, first, 3, 1), {
    blockId: second,
    anchor: 3,
    head: 3,
  });
  assert.deepEqual(verticalNavigation(doc, blank, 0, 1), {
    blockId: second,
    anchor: 0,
    head: 0,
  });
  assert.deepEqual(verticalNavigation(doc, second, 2, -1), {
    blockId: first,
    anchor: 2,
    head: 2,
  });
  assert.equal(verticalNavigation(doc, first, 2, -1)?.blockId, first);

  const lists = parseDocument("- item\n- two");
  assert.deepEqual(
    verticalNavigation(lists, lists.blocks[0]!.id, 6, 1),
    { blockId: lists.blocks[1]!.id, anchor: 5, head: 5 },
  );
  assert.deepEqual(
    verticalNavigation(lists, lists.blocks[1]!.id, 2, -1),
    { blockId: lists.blocks[0]!.id, anchor: 2, head: 2 },
  );
});

test("verticalNavigation honors soft lines and code fences", () => {
  const soft = parseDocument("hello\nworld");
  const id = soft.blocks[0]!.id;
  assert.equal(verticalNavigation(soft, id, 2, 1), null);
  assert.equal(verticalNavigation(soft, id, 8, -1), null);

  const fenced = parseDocument("```\na\nb\n```\nafter");
  assert.equal(fenced.blocks.length, 2);
  const code = fenced.blocks[0]!;
  const after = fenced.blocks[1]!;
  assert.equal(verticalNavigation(fenced, code.id, 4, 1), null);
  assert.deepEqual(verticalNavigation(fenced, after.id, 0, -1), {
    blockId: code.id,
    anchor: 6,
    head: 6,
  });
  assert.deepEqual(verticalNavigation(fenced, code.id, 6, 1), {
    blockId: after.id,
    anchor: 0,
    head: 0,
  });
});

test("mathHorizontalBoundary keeps arrows inside math fence content", () => {
  const doc = docFrom("$$\nx+y\n$$");
  const block = doc.blocks[0]!;
  assert.equal(mathHorizontalBoundary(block, 3, "ArrowLeft"), 3);
  assert.equal(mathHorizontalBoundary(block, 4, "ArrowLeft"), null);
  assert.equal(mathHorizontalBoundary(block, 5, "ArrowRight"), null);
  assert.equal(mathHorizontalBoundary(block, 6, "ArrowRight"), 6);
});

test("toggleTask flips checkbox source and attrs", () => {
  const doc = parseDocument("- [ ] open\n- [x] done");
  const first = doc.blocks[0]!;
  const checked = toggleTask(doc, first.id, {
    blockId: first.id,
    anchor: 2,
    head: 2,
  })!;
  assert.equal(checked.doc.blocks[0]!.source, "- [x] open");
  assert.equal(checked.doc.blocks[0]!.attrs.checked, true);
  assert.deepEqual(checked.selection, { blockId: first.id, anchor: 2, head: 2 });
  const unchecked = toggleTask(checked.doc, checked.doc.blocks[1]!.id, {
    blockId: checked.doc.blocks[1]!.id,
    anchor: 0,
    head: 0,
  })!;
  assert.equal(unchecked.doc.blocks[1]!.source, "- [ ] done");
  assert.equal(unchecked.doc.blocks[1]!.attrs.checked, false);
  assert.equal(toggleTask(doc, parseDocument("- plain").blocks[0]!.id, {
    blockId: "x",
    anchor: 0,
    head: 0,
  }), null);
});

test("selectionCaret helper returns current block selection", () => {
  const doc = docFrom("one\n\ntwo");
  assert.deepEqual(selectionCaret(doc, 2, 1), {
    blockId: doc.blocks[2]!.id,
    anchor: 1,
    head: 1,
  });
});

test("deleteForward removes plain characters and token content", () => {
  const doc = parseDocument("abcd");
  const plain = deleteForward(doc, doc.blocks[0]!.id, 2)!;
  assert.equal(serializeDocument(plain.doc), "abd");
  assert.equal(plain.selection.anchor, 2);

  const styled = parseDocument("a **b** c");
  const styledId = styled.blocks[0]!.id;
  const beforeSpace = deleteForward(styled, styledId, 1)!;
  assert.equal(serializeDocument(beforeSpace.doc), "a**b** c");
  const atToken = deleteForward(styled, styledId, 2)!;
  assert.equal(serializeDocument(atToken.doc), "a **** c");
  assert.equal(atToken.selection.anchor, 4);

  const image = parseDocument("x ![](img) y");
  const removed = deleteForward(image, image.blocks[0]!.id, 2)!;
  assert.equal(serializeDocument(removed.doc), "x  y");
  assert.equal(removed.selection.anchor, 2);
});

test("deleteForward merges across block boundaries", () => {
  const doc = parseDocument("first\n\nsecond");
  const merged = deleteForward(doc, doc.blocks[0]!.id, 5)!;
  assert.equal(serializeDocument(merged.doc), "first\nsecond");
  assert.equal(merged.doc.blocks.length, 1);
  assert.equal(merged.selection.anchor, 5);

  const list = parseDocument("- a\nb");
  const joined = deleteForward(list, list.blocks[0]!.id, 3)!;
  assert.equal(serializeDocument(joined.doc), "- ab");
  assert.equal(joined.doc.blocks[0]!.type, "listItem");
  assert.equal(joined.selection.anchor, 3);
  assert.equal(deleteForward(parseDocument("only"), parseDocument("only").blocks[0]!.id, 4), null);
});
