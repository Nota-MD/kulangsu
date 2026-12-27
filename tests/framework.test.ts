import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/parse/block-parser.ts";
import { serializeDocument } from "../src/model/document.ts";
import {
  moveTableColumn, moveTableRow, resizeTable,
} from "../src/editor/table-commands.ts";
import { tableToolbarCommand } from "../src/editor/table-ui.ts";
import {
  imageActionContext, pickLocalImageMarkdown, runImageHostAction,
} from "../src/editor/image-actions.ts";
import {
  findDocumentMatches, findNextMatch, replaceAllOutcome,
  replaceNextOutcome, selectionForMatch,
} from "../src/editor/find-commands.ts";
import { transformSmartText } from "../src/text/smart-render.ts";
import { documentOutline } from "../src/text/outline.ts";
import { documentProfileFromMarkdown } from "../src/model/document-profile.ts";
import { renderSequenceSvg } from "../src/render/sequence-render.ts";
import { renderFlowSvg } from "../src/render/flow-render.ts";
import { EXPORT_PRESETS } from "../src/export/html-export.ts";

test("table resize and row/column move commands update source", () => {
  const markdown = "| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |";
  const doc = parseDocument(markdown);
  const id = doc.blocks[0]!.id;
  const resized = resizeTable(doc, id, 2, 1, 3)!;
  assert.equal(
    resized.doc.blocks[0]!.source,
    "| a | b |  |\n| --- | --- | --- |\n| 1 | 2 |  |",
  );
  const movedRow = moveTableRow(doc, id, markdown.indexOf("3"), -1)!;
  assert.equal(
    movedRow.doc.blocks[0]!.source,
    "| a | b |\n| --- | --- |\n| 3 | 4 |\n| 1 | 2 |",
  );
  assert.equal(moveTableRow(doc, id, markdown.indexOf("1"), -1), null);
  const movedCol = moveTableColumn(doc, id, markdown.indexOf("b"), -1)!;
  assert.equal(
    movedCol.doc.blocks[0]!.source,
    "| b | a |\n| --- | --- |\n| 2 | 1 |\n| 4 | 3 |",
  );
  assert.equal(moveTableColumn(doc, id, markdown.indexOf("a"), -1), null);
  assert.equal(tableToolbarCommand("align-center")?.name, "alignTableColumn");
  assert.equal(tableToolbarCommand("add-row")?.name, "insertTableRow");
  assert.equal(tableToolbarCommand("unknown"), null);
});

test("document profile parses asset policy and export print fields", () => {
  const profile = documentProfileFromMarkdown([
    "---",
    "kulangsu:",
    "  assets:",
    "    copy-to: ./assets",
    "    upload: true",
    "  export:",
    "    profile: pdf",
    "    print-css: '.page { color: red; }'",
    "    page-size: A4",
    "    page-margin: 15mm",
    "    smart-quotes-render: true",
    "---",
    "",
    "x",
  ].join("\n"));
  assert.equal(profile.assets.copyTo, "./assets");
  assert.equal(profile.assets.upload, true);
  assert.equal(profile.exportSettings.profile, "pdf");
  assert.equal(profile.exportSettings.printCss, ".page { color: red; }");
  assert.equal(profile.exportSettings.pageSize, "A4");
  assert.equal(profile.exportSettings.pageMargin, "15mm");
  assert.equal(profile.exportSettings.smartQuotesRender, true);
  const legacy = documentProfileFromMarkdown(
    "---\ntypora-copy-images-to: img\n---\n\nx",
  );
  assert.equal(legacy.assets.copyTo, "img");
});

test("image host actions build new source plans and pick multiple images", async () => {
  const doc = parseDocument("text ![alt](old.png) end");
  const id = doc.blocks[0]!.id;
  const selection = { blockId: id, anchor: 8, head: 8 };
  const context = imageActionContext(doc, selection, {})!;
  assert.equal(context.src, "old.png");
  assert.equal(context.alt, "alt");
  const uploaded = await runImageHostAction(
    "upload",
    doc,
    selection,
    { uploadImage: async () => ({ src: "https://cdn.test/new.png" }) },
  );
  assert.equal(uploaded?.newSource, "text ![alt](https://cdn.test/new.png) end");
  const deleted = await runImageHostAction(
    "delete",
    doc,
    selection,
    { deleteImage: async () => true },
  );
  assert.equal(deleted?.newSource, "text  end");
  assert.equal(
    await runImageHostAction("missing", doc, selection, {}),
    null,
  );
  const markdown = await pickLocalImageMarkdown({
    pickImages: async () => [
      { src: "a.png", alt: "one" },
      { src: "b.png", alt: "two" },
      { src: "   " },
    ],
  });
  assert.equal(markdown, "![one](a.png)\n\n![two](b.png)");
  assert.equal(await pickLocalImageMarkdown({}), null);
});

test("find and replace commands walk matches and replace all", () => {
  const markdown = "foo bar foo\n\nfoo end";
  const doc = parseDocument(markdown);
  const matches = findDocumentMatches(doc, "foo");
  assert.equal(matches.length, 3);
  assert.equal(matches[1]!.blockIndex, 0);
  assert.equal(matches[2]!.blockIndex, 2);
  const first = findNextMatch(doc, { blockId: doc.blocks[0]!.id, anchor: 0, head: 0 }, "foo")!;
  assert.equal(first.start, 0);
  const second = findNextMatch(doc, selectionForMatch(first), "foo")!;
  assert.equal(second.start, 8);
  const nextBlock = findNextMatch(doc, selectionForMatch(second), "foo")!;
  assert.equal(nextBlock.blockId, doc.blocks[2]!.id);
  const wrapped = findNextMatch(doc, selectionForMatch(nextBlock), "foo")!;
  assert.equal(wrapped.start, 0);
  const back = findNextMatch(doc, selectionForMatch(wrapped), "foo", {}, true)!;
  assert.equal(back.blockId, doc.blocks[2]!.id);

  const replaced = replaceNextOutcome(
    doc,
    { blockId: doc.blocks[0]!.id, anchor: 0, head: 3 },
    "foo",
    "baz",
  )!;
  assert.equal(
    serializeDocument(replaced.outcome.doc),
    "baz bar foo\n\nfoo end",
  );
  assert.equal(replaced.outcome.selection.anchor, 8);
  assert.equal(replaced.outcome.selection.head, 11);

  const all = replaceAllOutcome(doc, null, "foo", "x")!;
  assert.equal(all.count, 3);
  assert.equal(serializeDocument(all.outcome.doc), "x bar x\n\nx end");
  assert.equal(replaceAllOutcome(doc, null, "missing", "x"), null);
});

test("smart render transforms quotes and dashes outside skipped ranges", () => {
  const first = transformSmartText("\"It's a 'word'...", { quotes: true, dashes: true });
  assert.equal(
    first.text,
    "\u201cIt\u2019s a \u2018word\u2019\u2026",
  );
  const dashes = transformSmartText("a -- b --- c ...", { dashes: true });
  assert.equal(dashes.text, "a \u2013 b \u2014 c \u2026");
  assert.equal(transformSmartText("'x'", { quotes: false }).text, "'x'");
});

test("document outline exposes heading entries", () => {
  const outline = documentOutline("# One\n\n## Two\n\n### Two");
  assert.deepEqual(outline.map((entry) => [entry.level, entry.slug]), [
    [1, "one"],
    [2, "two"],
    [3, "two-1"],
  ]);
});

test("sequence frames and flowchart links render in SVG", () => {
  const sequence = renderSequenceSvg([
    "Alice->Bob: hello",
    "loop every minute",
    "Bob->Alice: reply",
    "alt ok",
    "Alice->Bob: yes",
    "else fail",
    "Bob->Alice: no",
    "end",
    "end",
  ].join("\n"));
  assert.equal(sequence.error, false);
  assert.ok(sequence.html.includes("loop every minute"));
  assert.ok(sequence.html.includes("alt ok"));
  assert.ok(sequence.html.includes("else fail"));
  assert.ok(sequence.html.includes("<rect"));
  const flow = renderFlowSvg([
    "st=>start: Start:>https://example.test/start",
    "e=>end: End",
    "st->e",
  ].join("\n"));
  assert.equal(flow.error, false);
  assert.ok(flow.html.includes('href="https://example.test/start"'));
  assert.ok(flow.html.includes("Start"));
  assert.equal(renderFlowSvg("").error, true);
});

test("export presets expose html, no-style, print and pdf variants", () => {
  assert.deepEqual(Object.keys(EXPORT_PRESETS), [
    "html", "html-no-styles", "print", "pdf",
  ]);
  assert.equal(EXPORT_PRESETS["html-no-styles"].includeStyles, false);
  assert.equal(EXPORT_PRESETS.pdf.exportProfile, "pdf");
});
