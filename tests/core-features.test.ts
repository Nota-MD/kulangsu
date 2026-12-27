import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/parse/block-parser.ts";
import { serializeDocument } from "../src/model/document.ts";
import { lexInline } from "../src/parse/inline-lexer.ts";
import { collectLinkDefinitions } from "../src/parse/reference.ts";
import { setStrictMode } from "../src/parse/strict.ts";
import {
  autoIndentCode, codeContent, fenceContentRange, indentCodeLines,
} from "../src/editor/code-commands.ts";
import {
  addTableColumn, deleteTableColumn, moveTableCell,
  setTableColumnAlignment,
} from "../src/editor/table-commands.ts";
import {
  decreaseHeadingLevel, increaseHeadingLevel, setHeadingLevel,
  toggleFenceBlock, toggleListBlock, toggleQuoteBlock, toggleTableBlock,
} from "../src/editor/paragraph-commands.ts";
import {
  clearInlineFormat, toggleInlineMark, wrapInlineLink, wrapInlineSelection,
} from "../src/editor/format-commands.ts";
import {
  deleteWordCommand, selectLineCommand, selectStyleScopeCommand,
  selectWordCommand, wordRangeAt,
} from "../src/editor/selection-commands.ts";
import { smartPunctuationOutcome } from "../src/editor/smart-punctuation.ts";
import {
  parseFrontMatter, resolveImageSrc, rootUrlFromBlocks,
} from "../src/render/root-url.ts";
import { countMarkdown } from "../src/text/word-count.ts";
import { findMatches, replaceAllMatches } from "../src/text/search.ts";
import { EMOJI } from "../src/parse/emoji.ts";
import { nearestDragIndex } from "../src/editor/table-drag.ts";

test("link definition lines become linkDef blocks and still resolve references", () => {
  const markdown = "[site]: https://example.com \"Home\"\n\n[site]";
  const doc = parseDocument(markdown);
  assert.deepEqual(doc.blocks.map((block) => block.type), [
    "linkDef", "blank", "paragraph",
  ]);
  assert.equal(serializeDocument(doc), markdown);
  const definitions = collectLinkDefinitions(doc.blocks);
  assert.equal(definitions.get("site")?.href, "https://example.com");
  assert.equal(definitions.get("site")?.title, "Home");
  const tokens = lexInline("see [site]", 0, 10, definitions);
  const link = tokens.find((token) => token.type === "link")!;
  assert.equal(link.attrs.href, "https://example.com");
  assert.equal(link.attrs.title, "Home");
});

test("entities tokenize only valid semicolon forms and decode values", () => {
  const tokens = lexInline("a &amp; b &#65; c &copy; d &bogus; e &amp");
  const entities = tokens.filter((token) => token.type === "entity");
  assert.equal(entities.length, 3);
  assert.equal(entities[0]!.attrs.entity, "&");
  assert.equal(entities[1]!.attrs.entity, "A");
  assert.equal(entities[2]!.attrs.entity, "\u00a9");
  assert.equal(tokens.map((token) => token.raw).join(""), "a &amp; b &#65; c &copy; d &bogus; e &amp");
});

test("code content helpers select content between fences", () => {
  const source = "```ts\nconst a = 1;\nconst b = 2;\n```";
  const range = fenceContentRange(source)!;
  assert.equal(range.start, 6);
  assert.equal(codeContent(source), "const a = 1;\nconst b = 2;");

  const doc = parseDocument(source);
  const id = doc.blocks[0]!.id;
  const indented = indentCodeLines(doc, id, range.start, range.end, 1)!;
  assert.equal(
    indented.doc.blocks[0]!.source,
    "```ts\n\tconst a = 1;\n\tconst b = 2;\n```",
  );
  const outdented = indentCodeLines(indented.doc, id, range.start, range.end, -1)!;
  assert.equal(outdented.doc.blocks[0]!.source, source);
});

test("autoIndentCode reindents braces with tabs", () => {
  const source = "```js\nfunction f() {\nreturn 1;\n}\n```";
  const doc = parseDocument(source);
  const id = doc.blocks[0]!.id;
  const outcome = autoIndentCode(doc, id, 0, source.length)!;
  assert.equal(
    outcome.doc.blocks[0]!.source,
    "```js\nfunction f() {\n\treturn 1;\n}\n```",
  );
});

test("table navigation and column commands rebuild source", () => {
  const markdown = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  const doc = parseDocument(markdown);
  const id = doc.blocks[0]!.id;
  const moved = moveTableCell(doc, id, 1, 1)!;
  assert.equal(moved.selection.anchor, markdown.indexOf("b"));
  const wrapped = moveTableCell(doc, id, markdown.indexOf("2"), 1)!;
  assert.equal(wrapped.doc.blocks[0]!.source.split("\n").length, 4);

  const added = addTableColumn(doc, id, 0)!;
  assert.equal(added.doc.blocks[0]!.source.split("\n")[0], "| a |  | b |");
  const removed = deleteTableColumn(added.doc, id, added.selection.anchor)!;
  assert.equal(removed.doc.blocks[0]!.source, markdown);
  const aligned = setTableColumnAlignment(doc, id, 0, "center")!;
  assert.match(aligned.doc.blocks[0]!.source, /\| :---: \| --- \|/);
});

test("heading shortcuts follow Typora level semantics", () => {
  const doc = parseDocument("Title");
  const id = doc.blocks[0]!.id;
  const h6 = increaseHeadingLevel(doc, id, 2)!;
  assert.equal(h6.doc.blocks[0]!.type, "heading");
  assert.equal(h6.doc.blocks[0]!.attrs.level, 6);
  assert.equal(h6.doc.blocks[0]!.source, "###### Title");
  const h2 = setHeadingLevel(h6.doc, id, 2, 10)!;
  assert.equal(h2.doc.blocks[0]!.source, "## Title");
  const promoted = increaseHeadingLevel(h2.doc, id, 5)!;
  assert.equal(promoted.doc.blocks[0]!.source, "# Title");
  assert.equal(increaseHeadingLevel(promoted.doc, id, 2), null);
  const h4 = setHeadingLevel(promoted.doc, id, 4, 2)!;
  const demoted = decreaseHeadingLevel(h4.doc, id, 2)!;
  assert.equal(demoted.doc.blocks[0]!.source, "##### Title");
  const h6b = setHeadingLevel(doc, id, 6, 0)!;
  const paragraph = decreaseHeadingLevel(h6b.doc, id, 0)!;
  assert.equal(paragraph.doc.blocks[0]!.type, "paragraph");
  assert.equal(paragraph.doc.blocks[0]!.source, "Title");
});

test("block shortcut toggles create fences, quotes, lists and tables", () => {
  const doc = parseDocument("hello");
  const id = doc.blocks[0]!.id;
  const code = toggleFenceBlock(doc, id, 5, "code", "ts")!;
  assert.equal(code.doc.blocks[0]!.type, "code");
  assert.equal(code.doc.blocks[0]!.source, "```ts\nhello\n```");
  const back = toggleFenceBlock(code.doc, id, 6, "code")!;
  assert.equal(back.doc.blocks[0]!.type, "paragraph");
  assert.equal(back.doc.blocks[0]!.source, "hello");

  const math = toggleFenceBlock(doc, id, 5, "math")!;
  assert.equal(math.doc.blocks[0]!.type, "math");
  const quote = toggleQuoteBlock(doc, id, 5)!;
  assert.equal(quote.doc.blocks[0]!.type, "quote");
  assert.equal(quote.doc.blocks[0]!.source, "> hello");
  const list = toggleListBlock(doc, id, 0, false)!;
  assert.equal(list.doc.blocks[0]!.type, "listItem");
  assert.equal(list.doc.blocks[0]!.source, "- hello");
  const ordered = toggleListBlock(doc, id, 0, true)!;
  assert.equal(ordered.doc.blocks[0]!.source, "1. hello");
  const table = toggleTableBlock(doc, id, 0)!;
  assert.equal(table.doc.blocks[0]!.type, "table");
});

test("inline formatting commands wrap, link, clear and wrap selections", () => {
  const doc = parseDocument("hello world");
  const id = doc.blocks[0]!.id;
  const linked = wrapInlineLink(doc, id, 0, 5, false)!;
  assert.equal(linked.doc.blocks[0]!.source, "[hello]() world");
  assert.equal(linked.selection.anchor, 8);
  const image = wrapInlineLink(doc, id, 0, 5, true)!;
  assert.equal(image.doc.blocks[0]!.source, "![hello]() world");
  const wrapped = wrapInlineSelection(doc, id, 0, 5, "==", "==")!;
  assert.equal(wrapped.doc.blocks[0]!.source, "==hello== world");
  assert.equal(wrapped.selection.anchor, 2);
  assert.equal(wrapped.selection.head, 7);
  const strong = toggleInlineMark(doc, id, 0, 5, "**", "**")!;
  assert.equal(strong.doc.blocks[0]!.source, "**hello** world");
  const cleared = clearInlineFormat(strong.doc, id, 5, 5)!;
  assert.equal(cleared.doc.blocks[0]!.source, "hello world");
});

test("selection commands select and delete word, line and style scope", () => {
  assert.deepEqual(wordRangeAt("hello big world", 8), { start: 6, end: 9 });
  assert.deepEqual(wordRangeAt("hello", 5), { start: 0, end: 5 });
  assert.equal(wordRangeAt("   ", 1), null);
  const doc = parseDocument("one two\nthree");
  const id = doc.blocks[0]!.id;
  const selected = selectWordCommand(doc, id, 5)!;
  assert.equal(selected.selection.anchor, 4);
  assert.equal(selected.selection.head, 7);
  const line = selectLineCommand(doc, id, 1)!;
  assert.equal(line.selection.anchor, 0);
  assert.equal(line.selection.head, 7);
  const deleted = deleteWordCommand(doc, id, 4, 4)!;
  assert.equal(deleted.doc.blocks[0]!.source, "one \nthree");
  const styled = parseDocument("a **bold** b");
  const styledId = styled.blocks[0]!.id;
  const scope = selectStyleScopeCommand(styled, styledId, 5)!;
  assert.equal(scope.selection.anchor, 4);
  assert.equal(scope.selection.head, 8);
});

test("smart punctuation converts quotes, dashes and ellipses", () => {
  const opts = { quotes: true, dashes: true };
  const emptyDoc = parseDocument("");
  const emptyId = emptyDoc.blocks[0]!.id;
  const open = smartPunctuationOutcome(emptyDoc, emptyId, 0, "\"", opts)!;
  assert.equal(open.doc.blocks[0]!.source, "\u201c");
  const doc = parseDocument("It");
  const id = doc.blocks[0]!.id;
  const apostrophe = smartPunctuationOutcome(doc, id, 2, "'", opts)!;
  assert.equal(apostrophe.doc.blocks[0]!.source, "It\u2019");
  const dashDoc = parseDocument("a-");
  const dashId = dashDoc.blocks[0]!.id;
  const en = smartPunctuationOutcome(dashDoc, dashId, 2, "-", opts)!;
  assert.equal(en.doc.blocks[0]!.source, "a\u2013");
  const dotsDoc = parseDocument("..");
  const dotsId = dotsDoc.blocks[0]!.id;
  const dots = smartPunctuationOutcome(dotsDoc, dotsId, 2, ".", opts)!;
  assert.equal(dots.doc.blocks[0]!.source, "\u2026");
});

test("front matter parses block scalars and typora-root-url resolves images", () => {
  const markdown = [
    "---",
    "title: Example",
    "typora-root-url: /site",
    "append-head: |",
    "  <meta name=\"x\" content=\"y\">",
    "  <meta name=\"z\" content=\"${title}\">",
    "---",
    "",
    "![alt](/img/a.png)",
  ].join("\n");
  const doc = parseDocument(markdown);
  const vars = parseFrontMatter(doc.blocks);
  assert.equal(vars.title, "Example");
  assert.equal(vars["typora-root-url"], "/site");
  assert.equal(
    vars["append-head"],
    "<meta name=\"x\" content=\"y\">\n<meta name=\"z\" content=\"${title}\">",
  );
  assert.equal(rootUrlFromBlocks(doc.blocks), "/site");
  assert.equal(resolveImageSrc("/img/a.png", "/site"), "file:///site/img/a.png");
  assert.equal(
    resolveImageSrc("/img/a.png", "https://example.com/base"),
    "https://example.com/base/img/a.png",
  );
  assert.equal(resolveImageSrc("https://cdn.test/a.png", "/site"), "https://cdn.test/a.png");
});

test("strict mode toggles spaces after heading markers", () => {
  try {
    setStrictMode(true);
    assert.equal(parseDocument("###Header").blocks[0]!.type, "paragraph");
    setStrictMode(false);
    const doc = parseDocument("###Header");
    assert.equal(doc.blocks[0]!.type, "heading");
    assert.equal(doc.blocks[0]!.attrs.level, 3);
    assert.equal(doc.blocks[0]!.source, "###Header");
  } finally {
    setStrictMode(true);
  }
});

test("word count excludes markdown markers and counts CJK per character", () => {
  const cjk = "\u4e2d\u6587";
  const stats = countMarkdown(`# Title\n\n**bold** ${cjk} and \`code\`\n\n- one\n- two`);
  assert.equal(stats.words, 8);
  assert.equal(stats.lines, 6);
  assert.ok(stats.characters > stats.words);
  assert.ok(stats.charactersNoSpaces <= stats.characters);
  assert.equal(stats.readingTimeMinutes, 1);
  assert.equal(countMarkdown("").words, 0);
});

test("search and replace support literal, case, word and regex modes", () => {
  const text = "Foo foo food\nfoo";
  assert.equal(findMatches(text, "foo").length, 4);
  assert.equal(findMatches(text, "foo", { caseSensitive: true }).length, 3);
  assert.equal(findMatches(text, "foo", { wholeWord: true }).length, 3);
  assert.equal(findMatches(text, "[", { regex: true }).length, 0);
  const regex = findMatches("a1 b22", "\\d+", { regex: true });
  assert.deepEqual(regex.map((match) => match.text), ["1", "22"]);
  assert.equal(regex[1]!.line, 1);
  assert.equal(regex[1]!.column, 5);
  const replaced = replaceAllMatches(text, "foo", "bar", { wholeWord: true });
  assert.equal(replaced.count, 3);
  assert.equal(replaced.text, "bar bar food\nbar");
  const captured = replaceAllMatches("a1 b22", "(\\d+)", "[$1]", { regex: true });
  assert.equal(captured.text, "a[1] b[22]");
  const whole = replaceAllMatches("a1 b22", "\\d+", "<$0>", { regex: true });
  assert.equal(whole.text, "a<1> b<22>");
});

test("emoji shortcodes cover generated Unicode names and legacy aliases", () => {
  assert.equal(EMOJI.grinning_face, "\u{1F600}");
  assert.equal(EMOJI.smile, "\u{1F604}");
  assert.equal(EMOJI.thumbsup, "\u{1F44D}");
  assert.ok(Object.keys(EMOJI).length > 1500);
  const tokens = lexInline(":grinning_face: :smile:");
  assert.equal(tokens.filter((token) => token.type === "emoji").length, 2);
});

test("code comment", () => {
  const source = "```ts\n// x\nconst x = 1;\n```";
  const doc = parseDocument(source);
  assert.equal(doc.blocks[0]!.type, "code");
  assert.equal(doc.blocks[0]!.attrs.lang, "ts");
  assert.equal(serializeDocument(doc), source);
});

test("table drag target index selects the nearest axis midpoint", () => {
  const rects = [
    { left: 0, top: 0, width: 10, height: 10 },
    { left: 0, top: 10, width: 10, height: 10 },
    { left: 0, top: 20, width: 10, height: 10 },
  ];
  assert.equal(nearestDragIndex(rects, 0, 4, "y"), 0);
  assert.equal(nearestDragIndex(rects, 0, 16, "y"), 1);
  assert.equal(nearestDragIndex(rects, 0, 26, "y"), 2);
  assert.equal(nearestDragIndex(rects, 0, 2, "x"), 0);
});
