import test from "node:test";
import assert from "node:assert/strict";
import { parseDocument } from "../src/parse/block-parser.ts";
import { serializeDocument } from "../src/model/document.ts";
import { splitBlockOnEnter } from "../src/editor/block-commands.ts";
import {
  completeHtmlTagInput,
  continueLineAfterEnter,
} from "../src/editor/code-editor-input.ts";

test("smart enter indents after opening brackets and splits closing brackets", () => {
  assert.deepEqual(continueLineAfterEnter("function f() {", "", "\t"), {
    remove: 0,
    insert: "\n\t",
    cursor: 2,
  });
  assert.deepEqual(continueLineAfterEnter("  if (x) {", "}", "\t"), {
    remove: 0,
    insert: "\n  \t\n  ",
    cursor: 4,
  });
  assert.deepEqual(continueLineAfterEnter("plain", "", "\t"), {
    remove: 0,
    insert: "\n",
    cursor: 1,
  });
  assert.deepEqual(continueLineAfterEnter("    ", "", "    "), {
    remove: 4,
    insert: "\n    ",
    cursor: 5,
  });
});

test("html tag completion follows Typora rules", () => {
  const span = completeHtmlTagInput("<span", 5, ">");
  assert.deepEqual(span, {
    from: 5,
    to: 5,
    insert: "></span>",
    selection: 6,
  });
  const div = completeHtmlTagInput("  <div", 6, ">", "\t");
  assert.deepEqual(div, {
    from: 6,
    to: 6,
    insert: ">\n  \t\n  </div>",
    selection: 11,
  });
  assert.deepEqual(completeHtmlTagInput("<img", 4, "/"), {
    from: 4,
    to: 4,
    insert: "/>",
    selection: 6,
  });
  assert.equal(completeHtmlTagInput("<img", 4, ">"), null);
  assert.equal(completeHtmlTagInput("<div", 4, ">", "\t")?.insert.includes("</div>"), true);
  assert.equal(
    completeHtmlTagInput("<div", 4, ">", "\t")?.insert,
    ">\n\t\n</div>",
  );
});

test("enter after a heading keeps an adjacent code block", () => {
  for (const markdown of ["# 你好\n```\n```", "# a\nafter"]) {
    const doc = parseDocument(markdown);
    const heading = doc.blocks[0]!;
    const outcome = splitBlockOnEnter(doc, heading.id, heading.source.length);
    const output = serializeDocument(outcome.doc);
    const types = outcome.doc.blocks.map((block) => block.type);
    assert.equal(types.includes(heading.type), true);
    if (markdown.includes("```")) {
      assert.equal(output, "# 你好\n\n```\n```");
      assert.deepEqual(types, ["heading", "paragraph", "code"]);
    } else {
      assert.equal(output, "# a\n\nafter");
      assert.deepEqual(types.slice(0, 3), ["heading", "paragraph", "paragraph"]);
    }
  }
});

test("enter inside adjacent list items inserts instead of overwriting", () => {
  const doc = parseDocument("- a\n- b");
  const first = doc.blocks[0]!;
  const outcome = splitBlockOnEnter(doc, first.id, first.source.length);
  assert.equal(serializeDocument(outcome.doc), "- a\n- \n- b");
});

test("enter after a quote before a code block keeps the code block", () => {
  const doc = parseDocument("> q\n```\nx\n```");
  const quote = doc.blocks[0]!;
  const outcome = splitBlockOnEnter(doc, quote.id, quote.source.length);
  assert.equal(serializeDocument(outcome.doc), "> q\n> \n```\nx\n```");
});
