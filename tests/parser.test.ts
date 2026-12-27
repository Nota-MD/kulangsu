import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/parse/block-parser.ts";
import { serializeDocument } from "../src/model/document.ts";

function types(markdown: string): string[] {
  return parseDocument(markdown).blocks.map((block) => block.type);
}

function roundTrip(markdown: string): string {
  return serializeDocument(parseDocument(markdown));
}

test("empty markdown becomes one empty paragraph", () => {
  const doc = parseDocument("");
  assert.equal(doc.blocks.length, 1);
  assert.equal(doc.blocks[0]!.type, "paragraph");
  assert.equal(doc.blocks[0]!.source, "");
});

test("document round-trips exact source", () => {
  const cases = [
    "plain text",
    "line one\nline two",
    "line one\n\nline two",
    "# Heading",
    "## Heading\n\nbody",
    "> quote\n> still quote",
    "- item\n- [x] done\n  - nested",
    "1. one\n2) two",
    "---",
    "***",
    "```js\nconst x = 1;\n```",
    "```\nunclosed",
    "~~~ts\nlet x = 1;\n~~~",
    "$$\nx^2\n$$",
    "$x + y$",
    "---\ntitle: test\n---\nbody",
    "<div>\nhtml\n</div>",
    "a\n\n\nb\n",
    "text\r\nwith crlf",
  ];
  for (const markdown of cases) {
    assert.equal(roundTrip(markdown), markdown, markdown);
  }
});

test("classifies block types", () => {
  const doc = parseDocument(
    [
      "---",
      "title: demo",
      "---",
      "# H1",
      "para",
      "next line",
      "> quoted",
      "- item",
      "- [x] task",
      "1. ordered",
      "```ts",
      "code",
      "```",
      "```math",
      "x",
      "```",
      "$$",
      "y",
      "$$",
      "---",
      "<div>",
      "",
      "after",
    ].join("\n"),
  );
  assert.deepEqual(
    doc.blocks.map((block) => block.type),
    [
      "frontMatter",
      "heading",
      "paragraph",
      "quote",
      "listItem",
      "listItem",
      "listItem",
      "code",
      "code",
      "math",
      "hr",
      "html",
      "blank",
      "paragraph",
    ],
  );
  assert.equal(doc.blocks[1]!.attrs.level, 1);
  assert.equal(doc.blocks[5]!.attrs.task, true);
  assert.equal(doc.blocks[6]!.attrs.ordered, true);
  assert.equal(doc.blocks[7]!.attrs.lang, "ts");
});

test("fence with info string stays a code fence with language metadata", () => {
  assert.deepEqual(types("```javascript\nx\n```"), ["code"]);
  assert.deepEqual(types("```math\nx\n```"), ["code"]);
  assert.deepEqual(types("```latex\nx\n```"), ["code"]);
  assert.equal(parseDocument("```math\nx\n```").blocks[0]!.attrs.lang, "math");
  assert.equal(parseDocument("```js\nx\n```").blocks[0]!.attrs.info, "js");
});

test("unclosed math fence falls back to inline paragraph", () => {
  assert.deepEqual(types("$$\nx"), ["paragraph"]);
});
