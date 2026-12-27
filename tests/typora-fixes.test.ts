import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/parse/block-parser.ts";
import { lexInline } from "../src/parse/inline-lexer.ts";
import { scanInlineHtml } from "../src/parse/html.ts";
import { finishRawBlock, rawBlockBackspace } from "../src/editor/delete-commands.ts";
import { tableToolbarCommand } from "../src/editor/table-ui.ts";

test("rawBlockBackspace converts single-line code and empty math to paragraphs", () => {
  const code = parseDocument("```js\nabc\n```");
  const codeId = code.blocks[0]!.id;
  const converted = rawBlockBackspace(code, codeId, 6);
  assert.ok(converted?.outcome);
  assert.equal(converted.outcome.doc.blocks[0]!.type, "paragraph");
  assert.equal(converted.outcome.doc.blocks[0]!.source, "abc");
  assert.equal(converted.outcome.selection.anchor, 0);
  assert.equal(rawBlockBackspace(code, codeId, 5), null);

  const multi = parseDocument("```js\na\nb\n```");
  assert.equal(rawBlockBackspace(multi, multi.blocks[0]!.id, 6), null);

  const math = parseDocument("$$\n\n$$");
  const mathId = math.blocks[0]!.id;
  const removed = rawBlockBackspace(math, mathId, 3);
  assert.ok(removed?.outcome);
  assert.equal(removed.outcome.doc.blocks[0]!.type, "paragraph");
  assert.equal(removed.outcome.doc.blocks[0]!.source, "");

  const filled = parseDocument("$$\nx+1\n$$");
  const kept = rawBlockBackspace(filled, filled.blocks[0]!.id, 3);
  assert.deepEqual(kept, { outcome: null });
});

test("finishRawBlock jumps to the next non-blank block or appends a paragraph", () => {
  const doc = parseDocument("$$\nx\n$$\n\nafter");
  const mathId = doc.blocks[0]!.id;
  const next = finishRawBlock(doc, mathId)!;
  const target = next.doc.blocks.find((block) => block.id === next.selection.blockId)!;
  assert.equal(target.type, "paragraph");
  assert.equal(target.source, "after");
  assert.equal(next.selection.anchor, 0);

  const lone = parseDocument("$$\nx\n$$");
  const created = finishRawBlock(lone, lone.blocks[0]!.id)!;
  assert.equal(created.doc.blocks.length, 2);
  assert.equal(created.doc.blocks[1]!.source, "");
  assert.equal(created.selection.blockId, created.doc.blocks[1]!.id);
});

test("scanInlineHtml distinguishes paired inline tags, raw tags, comments and embeds", () => {
  const paired = scanInlineHtml("<mark>**bold**</mark> tail", 0, 200)!;
  assert.equal(paired.paired, true);
  assert.equal(paired.tagName, "mark");
  assert.equal(paired.openEnd, 6);
  assert.equal(paired.closeStart, 14);
  assert.equal(paired.end, 21);

  const raw = scanInlineHtml("<span>unclosed", 0, 200)!;
  assert.equal(raw.paired, undefined);
  assert.equal(raw.kind, "tag");
  assert.equal(raw.end, 6);

  const close = scanInlineHtml("</b>", 0, 4)!;
  assert.equal(close.kind, "tag");
  assert.equal(close.tagName, "b");

  const comment = scanInlineHtml("<!-- x -->", 0, 20)!;
  assert.equal(comment.kind, "comment");

  const embed = scanInlineHtml("<video controls></video>", 0, 40)!;
  assert.equal(embed.kind, "embed");
  assert.equal(embed.paired, true);
  assert.equal(embed.tagName, "video");
});

test("inline lexer parses inner markdown inside paired inline html", () => {
  const source = "a <mark>**hi**</mark> b";
  const tokens = lexInline(source);
  const html = tokens.find((token) => token.type === "html")!;
  assert.equal(html.attrs.htmlKind, "paired");
  assert.equal(html.attrs.tagName, "mark");
  assert.equal(html.children?.some((child) => child.type === "strong"), true);
  const raw = lexInline("x <span> y");
  assert.equal(raw.find((token) => token.type === "html")?.attrs.htmlKind, "tag");
});

test("table toolbar maps Typora actions and toggleable alignment", () => {
  assert.equal(tableToolbarCommand("add-row-above")?.name, "tableRowAbove");
  assert.equal(tableToolbarCommand("add-column-left")?.name, "tableColLeft");
  assert.equal(tableToolbarCommand("column-right")?.name, "moveTableColumn");
  assert.equal(tableToolbarCommand("copy-table")?.name, "tableCopy");
  assert.equal(tableToolbarCommand("format-table")?.name, "tableFormat");
  assert.equal(tableToolbarCommand("delete-table")?.name, "tableDel");
  const resized = tableToolbarCommand("resize-set:4:3");
  assert.deepEqual(resized, { name: "tableResize", payload: { rows: 3, columns: 3 } });
  assert.equal(tableToolbarCommand("more"), null);
});
