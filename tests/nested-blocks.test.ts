import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/parse/block-parser.ts";
import { serializeDocument } from "../src/model/document.ts";
import {
  autoIndentCode, codeBlockSelection, codeContent, fenceContentRange,
  indentCodeLines,
} from "../src/editor/code-commands.ts";
import {
  backspaceAtBoundary, splitBlockOnEnter,
} from "../src/editor/block-commands.ts";
import { parseTableBlockForAttrs } from "../src/parse/table.ts";

const nestedMarkdown = [
  "> ```ts",
  "> const a = 1;",
  "> ```",
  "",
  "- item",
  "  ```js",
  "  run();",
  "  ```",
  "",
  "> $$",
  "> x + 1",
  "> $$",
].join("\n");

test("fenced code and math parse inside blockquotes and list items", () => {
  const doc = parseDocument(nestedMarkdown);
  assert.equal(serializeDocument(doc), nestedMarkdown);
  assert.deepEqual(doc.blocks.map((block) => block.type), [
    "code", "blank", "listItem", "code", "blank", "math",
  ]);
  const quoted = doc.blocks[0]!;
  assert.equal(quoted.source, "> ```ts\n> const a = 1;\n> ```");
  assert.equal(quoted.attrs.quoteDepth, 1);
  assert.equal(quoted.attrs.lang, "ts");
  const item = doc.blocks[2]!;
  const child = doc.blocks[3]!;
  assert.equal(child.source, "  ```js\n  run();\n  ```");
  assert.equal(child.attrs.listIndent, 2);
  assert.equal(child.attrs.listHostId, item.id);
  assert.equal(child.attrs.lang, "js");
  assert.equal(doc.blocks[5]!.attrs.quoteDepth, 1);
});

test("prefixed code operations preserve quote and list prefixes", () => {
  const doc = parseDocument(nestedMarkdown);
  const quoted = doc.blocks[0]!;
  assert.equal(
    codeContent(quoted.source, quoted.attrs),
    "const a = 1;",
  );
  const range = fenceContentRange(quoted.source, quoted.attrs)!;
  assert.equal(quoted.source.slice(range.start, range.end), "> const a = 1;");
  const selection = codeBlockSelection(quoted.id, quoted.source, quoted.attrs)!;
  assert.equal(selection.anchor, range.start);
  assert.equal(selection.head, range.end);

  const indented = indentCodeLines(
    doc, quoted.id, selection.anchor, selection.head, 1, 4,
  )!;
  assert.equal(
    indented.doc.blocks[0]!.source,
    "> ```ts\n> \tconst a = 1;\n> ```",
  );
  const outdented = indentCodeLines(
    indented.doc, quoted.id, indented.selection.anchor,
    indented.selection.head, -1, 4,
  )!;
  assert.equal(outdented.doc.blocks[0]!.source, quoted.source);

  const autoDoc = parseDocument(
    "> ```js\n> function f() {\n> return 1;\n> }\n> ```",
  );
  const autoBlock = autoDoc.blocks[0]!;
  const auto = autoIndentCode(
    autoDoc, autoBlock.id, 0, autoBlock.source.length, 4,
  )!;
  assert.equal(
    auto.doc.blocks[0]!.source,
    "> ```js\n> function f() {\n> \treturn 1;\n> }\n> ```",
  );

  const splitDoc = parseDocument("> ```ts\n> const a = 1;\n> ```");
  const splitBlock = splitDoc.blocks[0]!;
  const offset = splitBlock.source.indexOf("= 1;") + 2;
  const split = splitBlockOnEnter(splitDoc, splitBlock.id, offset);
  assert.equal(
    split.doc.blocks[0]!.source,
    "> ```ts\n> const a = \n> 1;\n> ```",
  );
  const listDoc = parseDocument("- item\n  ```js\n  run();\n  ```");
  const listBlock = listDoc.blocks[1]!;
  const listOffset = listBlock.source.indexOf("run") + 2;
  const listSplit = splitBlockOnEnter(listDoc, listBlock.id, listOffset);
  assert.equal(
    listSplit.doc.blocks[1]!.source,
    "  ```js\n  ru\n  n();\n  ```",
  );
  const braceDoc = parseDocument("- item\n  ```js\n  if (x) {\n  }\n  ```");
  const braceBlock = braceDoc.blocks[1]!;
  const braceOffset = braceBlock.source.indexOf("{\n") + 1;
  const braceSplit = splitBlockOnEnter(braceDoc, braceBlock.id, braceOffset);
  assert.equal(
    braceSplit.doc.blocks[1]!.source,
    "  ```js\n  if (x) {\n  \t\n  }\n  ```",
  );
});

test("quotes and list items hold headings, paragraphs, quotes and tables", () => {
  const markdown = [
    "- first",
    "",
    "  second paragraph",
    "  continued",
    "",
    "  > quote one",
    "  > quote two",
    "",
    "  # List heading",
    "",
    "- next",
    "",
    "> | a | b |",
    "> | --- | --- |",
    "> | 1 | 2 |",
    "",
    "> # Quoted heading",
    "",
    "| c | d |",
    "| --- | --- |",
    "| 3 | 4 |",
  ].join("\n");
  const doc = parseDocument(markdown);
  assert.equal(serializeDocument(doc), markdown);
  const item = doc.blocks[0]!;
  assert.equal(item.source, "- first");
  assert.equal(doc.blocks[1]!.type, "blank");
  const paragraph = doc.blocks[2]!;
  assert.equal(paragraph.type, "paragraph");
  assert.equal(paragraph.source, "  second paragraph\n  continued");
  assert.equal(paragraph.attrs.listHostId, item.id);
  assert.equal(paragraph.attrs.listIndent, 2);
  const quoted = doc.blocks.find(
    (block) => block.type === "quote" && block.source === "  > quote one",
  )!;
  assert.equal(quoted.attrs.listHostId, item.id);
  const listHeading = doc.blocks.find(
    (block) => block.type === "heading" && block.source.includes("List heading"),
  )!;
  assert.equal(listHeading.attrs.level, 1);
  assert.equal(listHeading.attrs.listHostId, item.id);
  const quotedTable = doc.blocks.find(
    (block) => block.type === "table" && block.source.startsWith("> | a |"),
  )!;
  assert.equal(quotedTable.attrs.quoteDepth, 1);
  assert.equal(parseTableBlockForAttrs(quotedTable.source, quotedTable.attrs)?.columns, 2);
  const quotedHeading = doc.blocks.find(
    (block) => block.type === "heading" && block.source.includes("Quoted heading"),
  )!;
  assert.equal(quotedHeading.attrs.quoteDepth, 1);
});

test("prefixed tables map parsed cells back to raw offsets", () => {
  const source = "  | a | b |\n  | --- | --- |\n  | 1 | 2 |";
  const model = parseTableBlockForAttrs(source, { listIndent: 2 })!;
  assert.equal(model.columns, 2);
  assert.equal(source.slice(model.header.cells[0]!.start, model.header.cells[0]!.end), "a");
  assert.equal(source.slice(model.body[0]!.cells[1]!.start, model.body[0]!.cells[1]!.end), "2");
  assert.equal(
    source.slice(model.delimiter.lineStart, model.delimiter.lineEnd),
    "  | --- | --- |",
  );
});

test("nested paragraphs, headings and quotes split and exit without losing container", () => {
  const markdown = [
    "- item",
    "",
    "  second paragraph",
    "  continued",
    "",
    "  > quote line",
    "",
    "  # List heading",
  ].join("\n");
  const doc = parseDocument(markdown);
  const paragraph = doc.blocks.find(
    (block) => block.type === "paragraph" && block.source.includes("second"),
  )!;
  const itemId = paragraph.attrs.listHostId;
  const at = paragraph.source.indexOf(" paragraph");
  const split = splitBlockOnEnter(doc, paragraph.id, at);
  const blocks = split.doc.blocks;
  const splitIndex = blocks.findIndex((block) => block.id === paragraph.id);
  assert.equal(blocks[splitIndex]!.source, "  second");
  assert.equal(blocks[splitIndex + 1]!.type, "blank");
  assert.equal(blocks[splitIndex + 2]!.type, "paragraph");
  assert.equal(
    blocks[splitIndex + 2]!.source,
    "   paragraph\n  continued",
  );
  assert.equal(blocks[splitIndex + 2]!.attrs.listHostId, itemId);
  assert.equal(blocks[splitIndex + 1]!.attrs.listHostId, itemId);

  const escapeDoc = parseDocument("- item\n\n  second paragraph");
  const child = escapeDoc.blocks.find((block) => block.type === "paragraph")!;
  const escaped = backspaceAtBoundary(escapeDoc, child.id, 2);
  assert.equal(escaped?.doc.blocks[2]!.type, "paragraph");
  assert.equal(escaped?.doc.blocks[2]!.source, "second paragraph");
  assert.equal(escaped?.doc.blocks[2]!.attrs.listHostId, undefined);

  const headingDoc = parseDocument("- item\n\n  # List heading");
  const heading = headingDoc.blocks.find((block) => block.type === "heading")!;
  const headingOffset = heading.source.indexOf("heading");
  const headingSplit = splitBlockOnEnter(headingDoc, heading.id, headingOffset);
  const headingParagraph = headingSplit.doc.blocks.find(
    (block) => block.type === "paragraph",
  )!;
  assert.equal(headingParagraph.source, "  heading");
  assert.equal(headingParagraph.attrs.listHostId, heading.attrs.listHostId);
  const headingEscaped = backspaceAtBoundary(
    headingDoc, heading.id, heading.source.indexOf("#"),
  );
  assert.equal(headingEscaped?.doc.blocks[2]!.type, "paragraph");
  assert.equal(headingEscaped?.doc.blocks[2]!.source, "  List heading");

  const quoteDoc = parseDocument("- item\n\n  > quote line");
  const quote = quoteDoc.blocks.find((block) => block.type === "quote")!;
  const quoteEscaped = backspaceAtBoundary(quoteDoc, quote.id, 0);
  assert.equal(quoteEscaped?.doc.blocks[2]!.type, "paragraph");
  assert.equal(quoteEscaped?.doc.blocks[2]!.source, "  quote line");
  assert.equal(quoteEscaped?.doc.blocks[2]!.attrs.listHostId, quote.attrs.listHostId);
  const emptyQuoteDoc = parseDocument("- item\n\n  > ");
  const emptyQuote = emptyQuoteDoc.blocks.find((block) => block.type === "quote")!;
  const exited = splitBlockOnEnter(emptyQuoteDoc, emptyQuote.id, emptyQuote.source.length);
  assert.equal(exited.doc.blocks[2]!.type, "paragraph");
  assert.equal(exited.doc.blocks[2]!.source, "  ");
});

test("quoted list items host nested fenced code blocks", () => {
  const markdown = [
    "> - item",
    ">   ```ts",
    ">   const x = 1;",
    ">   ```",
  ].join("\n");
  const doc = parseDocument(markdown);
  assert.equal(serializeDocument(doc), markdown);
  assert.equal(doc.blocks[0]!.type, "listItem");
  assert.equal(doc.blocks[0]!.attrs.quoteDepth, 1);
  const code = doc.blocks[1]!;
  assert.equal(code.type, "code");
  assert.equal(code.attrs.quoteDepth, 1);
  assert.equal(code.attrs.listIndent, 2);
  assert.equal(code.attrs.listHostId, doc.blocks[0]!.id);
  assert.equal(codeContent(code.source, code.attrs), "const x = 1;");
});
