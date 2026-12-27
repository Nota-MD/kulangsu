import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/parse/block-parser.ts";
import { serializeDocument } from "../src/model/document.ts";
import { parseTableBlock, splitTableLine } from "../src/parse/table.ts";
import {
  createTableFromHeader,
  deleteTableRow,
  insertTableRow,
} from "../src/editor/table-commands.ts";

test("parseTableBlock reads header, alignment and body rows", () => {
  const source = "| a | b | c |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |\n| 4 | 5 |";
  const model = parseTableBlock(source)!;
  assert.ok(model);
  assert.equal(model.columns, 3);
  assert.deepEqual(model.align, ["left", "center", "right"]);
  assert.equal(model.header.cells.length, 3);
  assert.equal(model.body.length, 2);
  assert.equal(source.slice(model.header.cells[0]!.start, model.header.cells[0]!.end), "a");
  assert.equal(source.slice(model.body[1]!.cells[1]!.start, model.body[1]!.cells[1]!.end), "5");
});

test("parseTableBlock handles missing pipes, empty cells and escaped pipes", () => {
  const noPipes = parseTableBlock("a | b\n--- | ---\n1 | 2")!;
  assert.equal(noPipes.columns, 2);
  assert.equal(noPipes.body[0]!.cells.length, 2);

  const empty = parseTableBlock("| a |  |\n| - | - |\n|  | b |")!;
  assert.equal(empty.header.cells.length, 2);
  assert.equal(empty.header.cells[1]!.start, empty.header.cells[1]!.end);

  const escaped = parseTableBlock("| a \\| b | c |\n| - | - |\n| x | y |")!;
  assert.equal(escaped.columns, 2);
  assert.equal(
    "| a \\| b | c |".slice(
      escaped.header.cells[0]!.start,
      escaped.header.cells[0]!.end,
    ),
    "a \\| b",
  );
});

test("parseTableBlock requires matching columns and a pipe delimiter", () => {
  assert.equal(parseTableBlock("| a | b |\n| --- |\n| 1 | 2 |"), null);
  assert.equal(parseTableBlock("a\n---\nb"), null);
  assert.equal(parseTableBlock("a | b\n- | -\n1 | 2"), null);
});

test("splitTableLine ignores pipes inside code spans", () => {
  const source = "| `a|b` | c |";
  const cells = splitTableLine(source, 0, source.length);
  assert.equal(cells.length, 2);
  assert.equal(source.slice(cells[0]!.start, cells[0]!.end), "`a|b`");
  assert.equal(source.slice(cells[1]!.start, cells[1]!.end), "c");
});

test("block parser detects tables and preserves exact source", () => {
  const markdown = "| a | b |\n| - | -: |\n| 1 | 2 |\nplain row\n\nnext";
  const doc = parseDocument(markdown);
  assert.equal(doc.blocks[0]!.type, "table");
  assert.equal(doc.blocks[0]!.source, "| a | b |\n| - | -: |\n| 1 | 2 |\nplain row");
  assert.equal(serializeDocument(doc), markdown);
});

test("block parser detects setext headings and indented code", () => {
  const doc = parseDocument("Title\n===\n\n    code();\n\nSub\n---");
  assert.deepEqual(
    doc.blocks.map((block) => block.type),
    ["heading", "blank", "code", "blank", "heading"],
  );
  assert.equal(doc.blocks[0]!.attrs.level, 1);
  assert.equal(doc.blocks[4]!.attrs.level, 2);
  assert.equal(doc.blocks[2]!.source, "    code();");
});

test("table row commands insert and delete body rows", () => {
  const markdown = "| a | b |\n| - | - |\n| 1 | 2 |";
  const doc = parseDocument(markdown);
  const id = doc.blocks[0]!.id;
  const inserted = insertTableRow(doc, id, markdown.indexOf("1"));
  assert.ok(inserted);
  assert.equal(
    serializeDocument(inserted.doc),
    `${markdown}\n|  |  |`,
  );
  assert.equal(inserted.selection.anchor, markdown.length + 4);
  const addedDoc = inserted.doc;
  const deleted = deleteTableRow(
    addedDoc,
    addedDoc.blocks[0]!.id,
    inserted.selection.anchor,
  );
  assert.ok(deleted);
  assert.equal(serializeDocument(deleted.doc), markdown);
  assert.equal(
    deleteTableRow(parseDocument(markdown), id, 1),
    null,
  );
});

test("table header paragraph becomes a table on enter", () => {
  const doc = parseDocument("| a | b |");
  const outcome = createTableFromHeader(doc, doc.blocks[0]!.id, "| a | b |");
  assert.ok(outcome);
  assert.equal(
    serializeDocument(outcome.doc),
    "| a | b |\n| --- | --- |\n|  |  |",
  );
  assert.equal(outcome.doc.blocks[0]!.type, "table");
  assert.equal(createTableFromHeader(doc, doc.blocks[0]!.id, "plain"), null);
});
