import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function reset(page) {
  await page.evaluate(`(() => {
    window.__kulangsu.editor.updateSettings({
      codeLineWrap: true, codeIndentSize: 4, defaultCodeLanguage: "",
      smartQuotes: false, smartDashes: false, smartDoubleQuoteStyle: "curly",
      smartSingleQuoteStyle: "curly", smartDashStyle: "en-em",
      focusMode: false, typewriterMode: false, spellcheck: false,
      preserveLineBreaks: true, preserveWhitespace: true, strictMode: true,
      mathNumbering: "none", mathLineBreaks: false,
    });
    window.__kulangsu.theme.clear();
    window.__kulangsu.theme.clearUser();
    return true;
  })()`);
  await tick(30);
}

function copyBlockHtml(page, blockSelector = ".ne-block") {
  return page.evaluate(`(() => {
    const block = document.querySelector(${JSON.stringify(blockSelector)});
    const data = new DataTransfer();
    const event = new ClipboardEvent("copy", {
      clipboardData: data, bubbles: true, cancelable: true,
    });
    block.dispatchEvent(event);
    return {
      prevented: event.defaultPrevented,
      plain: data.getData("text/plain"),
      html: data.getData("text/html"),
    };
  })()`);
}

scenario("multi-line blocks, alerts, footnotes and extra commands work", async (page) => {
  await reset(page);
  const markdown = [
    "- first line",
    "  continued line",
    "",
    "Ref[^a].",
    "",
    "[^a]: first note",
    "    second note",
  ].join("\n");
  await page.setMarkdown(markdown);
  let current = await page.invariant("multi-line blocks");
  assert.equal(current.blocks[0].type, "listItem");
  assert.equal(current.blocks[0].source, "- first line\n  continued line");
  assert.equal(current.blocks[4].type, "footnoteDef");
  assert.equal(
    current.blocks[4].source,
    "[^a]: first note\n    second note",
  );
  const jumped = await page.evaluate(`(() => {
    const ref = document.querySelector(".ne-footnote-ref");
    ref.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    const doc = window.__kulangsu.editor.getDocument();
    const sel = window.__kulangsu.editor.getSelection();
    const block = doc.blocks.find((item) => item.id === sel.blockId);
    return { type: block?.type ?? "", anchor: sel.anchor };
  })()`);
  assert.equal(jumped.type, "footnoteDef");
  assert.ok(jumped.anchor > 0);

  await page.setMarkdown("Body text");
  await page.setSelection(0, 4);
  const alertCreated = await page.evaluate(
    `window.__kulangsu.editor.runCommand("alertWarning")`,
  );
  assert.equal(alertCreated, true);
  current = await page.invariant("alert created");
  assert.equal(current.markdown, "> [!WARNING]\n> Body text");
  const alertBody = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const body = editor.getDocument().blocks[1];
    editor.setSelection(body.id, 2);
    const switched = editor.runCommand("alertTip");
    const afterSwitch = editor.getMarkdown();
    const mapped = editor.getDocument().blocks[1];
    editor.setSelection(mapped.id, 2);
    const removed = editor.runCommand("alertTip");
    return { switched, afterSwitch, removed, afterRemove: editor.getMarkdown() };
  })()`);
  assert.equal(alertBody.switched, true);
  assert.equal(alertBody.afterSwitch, "> [!TIP]\n> Body text");
  assert.equal(alertBody.removed, true);
  assert.equal(alertBody.afterRemove, "> Body text");

  await page.setMarkdown("Press Ctrl here");
  await page.setSelection(0, 6, 10);
  assert.equal(await page.evaluate(`window.__kulangsu.editor.runCommand("kbd")`), true);
  current = await page.invariant("kbd wrapped");
  assert.equal(current.markdown, "Press <kbd>Ctrl</kbd> here");
  assert.equal(await page.evaluate(`window.__kulangsu.editor.runCommand("kbd")`), true);
  current = await page.invariant("kbd unwrapped");
  assert.equal(current.markdown, "Press Ctrl here");

  await page.setMarkdown("Hello");
  await page.setSelection(0, 5);
  assert.equal(await page.evaluate(`window.__kulangsu.editor.runCommand("footnote")`), true);
  current = await page.invariant("footnote inserted");
  assert.equal(current.markdown.includes("Hello[^1]"), true);
  assert.equal(current.markdown.includes("[^1]: "), true);

  await page.setMarkdown("see [label](https://example.test) end");
  await page.setSelection(0, 7);
  assert.equal(await page.evaluate(`window.__kulangsu.editor.runCommand("linkRemove")`), true);
  current = await page.invariant("link removed");
  assert.equal(current.markdown, "see label end");

  await page.setMarkdown("alpha\n\nbeta");
  await page.setSelection(2, 1);
  assert.equal(await page.evaluate(`window.__kulangsu.editor.runCommand("moveLineUp")`), true);
  current = await page.invariant("move block up");
  assert.equal(current.markdown, "beta\n\nalpha");
  assert.equal(await page.evaluate(`window.__kulangsu.editor.runCommand("moveLineDown")`), true);
  current = await page.invariant("move block down");
  assert.equal(current.markdown, "alpha\n\nbeta");

  await page.setMarkdown("Version 1.2 is out. Next!");
  await page.setSelection(0, 3);
  assert.equal(await page.evaluate(`window.__kulangsu.editor.runCommand("selectSentence")`), true);
  current = await page.invariant("sentence selection");
  assert.equal(current.selection.anchor, 0);
  assert.equal(current.selection.head, 19);

  const tableSource = "|a|long|\n|---|---:|\n|1|2|";
  await page.setMarkdown(tableSource);
  await page.setSelection(0, 2);
  assert.equal(await page.evaluate(`window.__kulangsu.editor.runCommand("tableFormat")`), true);
  current = await page.invariant("table formatted");
  assert.equal(
    current.markdown,
    "| a   | long |\n| --- | ---: |\n| 1   |    2 |",
  );
  assert.equal(
    await page.evaluate(`window.__kulangsu.editor.runCommand("tableRowHeaders")`),
    true,
  );
  current = await page.invariant("table rowheaders on");
  assert.equal(current.markdown.includes("{% rowheaders %}"), true);
  assert.equal(current.markdown.includes("{% endrowheaders %}"), true);
  const rowHeaders = await page.evaluate(`(() => ({
    directives: Array.from(document.querySelectorAll(".ne-rowheaders-directive")).map((el) =>
      getComputedStyle(el).display),
    bodyHeaders: Array.from(document.querySelectorAll("tbody th[scope=row]")).map((el) => el.textContent),
  }))()`);
  assert.deepEqual(rowHeaders.directives, ["none", "none"]);
  assert.equal(rowHeaders.bodyHeaders.length, 1);
  assert.equal(rowHeaders.bodyHeaders[0].endsWith("1"), true);
  assert.equal(
    await page.evaluate(`window.__kulangsu.editor.runCommand("tableRowHeaders")`),
    true,
  );
  current = await page.invariant("table rowheaders off");
  assert.equal(
    current.markdown,
    "| a   | long |\n| --- | ---: |\n| 1   |    2 |",
  );
});

scenario("rich clipboard HTML flattens glyphs, code, tables and alerts", async (page) => {
  await reset(page);
  const paragraph = "Hi &amp; [x](https://example.test) note[^n].";
  await page.setMarkdown(paragraph);
  await page.setSelection(0, 0, paragraph.length);
  const copied = await copyBlockHtml(page);
  assert.equal(copied.prevented, true);
  assert.equal(copied.plain, paragraph);
  assert.equal(copied.html.includes("ne-meta"), false);
  assert.equal(copied.html.includes("data-entity"), false);
  assert.equal(copied.html.includes("&amp;"), true);
  assert.equal(copied.html.includes('<sup class="md-footnote-ref">n</sup>'), true);
  assert.equal(copied.html.includes('<a href="https://example.test"'), true);

  const codeSource = "```ts\nconst x = 1;\n```";
  await page.setMarkdown(codeSource);
  await page.setSelection(0, 0, codeSource.length);
  const codeCopied = await copyBlockHtml(page);
  assert.equal(codeCopied.html.includes("CodeMirror"), false);
  assert.equal(codeCopied.html.includes("ne-meta"), false);
  assert.equal(
    codeCopied.html.includes('<pre><code class="language-ts">const x = 1;</code></pre>'),
    true,
  );

  const tableSource = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  await page.setMarkdown(tableSource);
  await page.setSelection(0, 0, tableSource.length);
  const tableCopied = await copyBlockHtml(page);
  assert.equal(tableCopied.html.includes("<table"), true);
  assert.equal(tableCopied.html.includes("<th>a</th>"), true);
  assert.equal(tableCopied.html.includes("<td>2</td>"), true);
  assert.equal(tableCopied.html.includes("ne-table-delimiter"), false);

  const alertSource = "> [!NOTE]\n> Alert body";
  await page.setMarkdown(alertSource);
  await page.evaluate(`(() => {
    const quote = document.querySelector("blockquote.md-alert");
    const blocks = quote.querySelectorAll(".ne-block");
    const header = blocks[0];
    const body = blocks[1];
    const range = document.createRange();
    range.setStart(header.firstChild, 0);
    const last = body.lastChild;
    range.setEnd(last, last.textContent.length);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  })()`);
  const alertCopied = await copyBlockHtml(page, ".ne-block.ne-quote");
  assert.equal(alertCopied.html.includes("Note"), true);
  assert.equal(alertCopied.html.includes("Alert body"), true);
  assert.equal(alertCopied.html.includes("md-alert-text-container"), false);
});

scenario("export DOM emits Typora table, alert, footnote and glyph markup", async (page) => {
  await reset(page);
  const markdown = [
    "{% rowheaders %}",
    "",
    "| Name | Value |",
    "| --- | --- |",
    "| alpha | 1 |",
    "",
    "{% endrowheaders %}",
    "",
    "> [!NOTE]",
    "> Alert body",
    "",
    "Entity &amp; and note[^n1].",
    "",
    "[^n1]: first note line",
    "    second note line",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.invariant("export source");
  const html = await page.evaluate(`window.__kulangsu.editor.exportHtml()`);
  assert.equal(html.includes('<figure class="md-table-fig table-figure md-table"'), true);
  assert.equal(html.includes("md-table"), true);
  assert.equal(html.includes('<th scope="row">alpha</th>'), true);
  assert.equal(html.includes("{% rowheaders %}"), false);
  assert.equal(html.includes('<span class="md-alert-text">Note</span>'), true);
  assert.equal(html.includes("md-alert-text-container"), false);
  assert.equal(
    html.includes('<sup class="md-footnote"><a href="#fn-n1" id="fnref-n1">n1</a></sup>'),
    true,
  );
  assert.equal(html.includes('<section class="footnotes-area md-footnotes">'), true);
  assert.equal(html.includes('class="footnote-line" id="fn-n1"'), true);
  assert.equal(html.includes("first note line"), true);
  assert.equal(html.includes("second note line"), true);
  assert.equal(html.includes('class="footnote-backref"'), true);
  assert.equal(html.includes('data-type="footnote_definition"'), false);
  assert.equal(html.includes("<dl"), false);
  assert.equal(html.includes("&amp;"), true);
  assert.equal(html.includes("data-entity="), false);
});

scenario("image syntax, zoom and source commands keep invariants", async (page) => {
  await reset(page);
  const source = "![a](old.png) and ![b](old.png)";
  await page.setMarkdown(source);
  await page.setSelection(0, 2);
  let changed = await page.evaluate(
    `window.__kulangsu.editor.runCommand("imageZoomSet", { oldSrc: "old.png", zoom: 80 })`,
  );
  assert.equal(changed, true);
  let current = await page.invariant("image zoom");
  assert.equal(
    current.markdown,
    '<img src="old.png" alt="a" style="zoom:80%;" /> and ' +
    '<img src="old.png" alt="b" style="zoom:80%;" />',
  );
  changed = await page.evaluate(
    `window.__kulangsu.editor.runCommand("imageZoomSet", { oldSrc: "old.png", zoom: 100 })`,
  );
  assert.equal(changed, true);
  changed = await page.evaluate(
    `window.__kulangsu.editor.runCommand("imageSyntaxSet", { oldSrc: "old.png", syntax: "markdown" })`,
  );
  assert.equal(changed, true);
  current = await page.invariant("image syntax markdown");
  assert.equal(current.markdown, source);
  changed = await page.evaluate(
    `window.__kulangsu.editor.runCommand("imageSourceSet", { oldSrc: "old.png", src: "new.png" })`,
  );
  assert.equal(changed, true);
  current = await page.invariant("image source");
  assert.equal(current.markdown, "![a](new.png) and ![b](new.png)");
  changed = await page.evaluate(
    `window.__kulangsu.editor.runCommand("imageRemoveSource", { oldSrc: "new.png" })`,
  );
  assert.equal(changed, true);
  current = await page.invariant("image remove");
  assert.equal(current.markdown, " and ");
});

scenario("smart punctuation styles affect typed input", async (page) => {
  await reset(page);
  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.updateSettings({
      smartQuotes: true, smartDashes: true,
      smartDoubleQuoteStyle: "straight", smartSingleQuoteStyle: "curly",
      smartDashStyle: "em",
    });
    editor.setMarkdown("a ");
    editor.focus();
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 2);
    return true;
  })()`);
  await tick(40);
  await page.typeChar('"');
  let current = await page.invariant("straight double quote");
  assert.equal(current.markdown, 'a ""');
  await page.setMarkdown("a ");
  await page.setSelection(0, 2);
  await tick(30);
  await page.typeChar("'");
  current = await page.invariant("curly single quote");
  assert.equal(current.markdown, "a \u2018");
  await page.setMarkdown("a");
  await page.setSelection(0, 1);
  await tick(30);
  await page.typeChar("-");
  await page.typeChar("-");
  current = await page.invariant("em dash style");
  assert.equal(current.markdown, "a\u2014");
  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.updateSettings({
      smartDoubleQuoteStyle: "curly", smartDashStyle: "en-em",
    });
    editor.setMarkdown("a ");
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 2);
    editor.focus();
    return true;
  })()`);
  await tick(30);
  await page.typeChar('"');
  current = await page.invariant("curly double quote");
  assert.equal(current.markdown, "a \u201c");
  await page.setMarkdown("a");
  await page.setSelection(0, 1);
  await tick(30);
  await page.typeChar("-");
  await page.typeChar("-");
  current = await page.invariant("en dash style");
  assert.equal(current.markdown, "a\u2013");
  await reset(page);
});


export { scenarios };

scenario("nested code and math inside quotes and list items render and edit", async (page) => {
  await reset(page);
  const markdown = [
    "> ```ts",
    "> const a = 1;",
    "> ```",
    "",
    "- item",
    "  ```js",
    "  run();",
    "  ```",
    "",
    "- item 2",
    "  - nested",
    "    ```py",
    "    print(1)",
    "    ```",
    "",
    "> $$",
    "> x^2",
    "> $$",
  ].join("\n");
  await page.setMarkdown(markdown);
  let current = await page.invariant("nested containers");
  assert.equal(current.markdown, markdown);
  await page.evaluate(`window.__kulangsu.editor.setSelection(
    window.__kulangsu.editor.getDocument().blocks[0].id, 0
  )`);
  await tick(40);
  const structure = await page.evaluate(`(() => ({
    quotedFence: Boolean(document.querySelector("blockquote.md-quote .md-fences")),
    quoteCodeLine: document.querySelector("blockquote.md-quote .CodeMirror-line")?.innerText ?? "",
    quotePrefix: (() => {
      const el = document.querySelector("blockquote.md-quote .ne-code-prefix");
      return el ? getComputedStyle(el).display : "";
    })(),
    listFences: document.querySelectorAll("li .md-fences").length,
    nestedFence: Boolean(document.querySelector("li li .md-fences")),
    mathHost: Boolean(document.querySelector("blockquote .ne-math-host")),
  }))()`);
  assert.equal(structure.quotedFence, true);
  assert.equal(structure.quoteCodeLine.trim(), "const a = 1;");
  assert.equal(structure.quotePrefix, "none");
  assert.equal(structure.listFences >= 2, true);
  assert.equal(structure.nestedFence, true);
  assert.equal(structure.mathHost, true);
  await tick(300);
  const mathSvg = await page.evaluate(
    `Boolean(document.querySelector("blockquote .ne-math-host")?.shadowRoot?.querySelector("svg"))`,
  );
  assert.equal(mathSvg, true);

  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const block = editor.getDocument().blocks[0];
    const offset = block.source.indexOf("1;") + 2;
    editor.setSelection(block.id, offset);
    editor.focus();
    return true;
  })()`);
  await tick(40);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("enter nested quote code");
  assert.equal(
    current.markdown.split("\n").slice(0, 5).join("\n"),
    "> ```ts\n> const a = 1;\n> \n> ```\n",
  );
  await page.typeChar("x");
  current = await page.invariant("type nested quote code");
  assert.equal(current.markdown.includes("> const a = 1;\n> x\n> ```"), true);

  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const block = editor.getDocument().blocks.find(
      (item) => item.type === "code" && item.source.startsWith("  \`\`\`js"),
    );
    const offset = block.source.indexOf("run") + 3;
    editor.setSelection(block.id, offset);
    editor.focus();
    return true;
  })()`);
  await tick(40);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("enter nested list code");
  assert.equal(current.markdown.includes("  ```js\n  run\n  ();\n  ```"), true);
  await page.pressKey("Tab", "Tab", 9);
  current = await page.invariant("tab nested list code");
  assert.equal(current.markdown.includes("  \t();"), true);
});

scenario("smart punctuation render mode displays glyphs without changing source", async (page) => {
  await reset(page);
  const markdown = '"It\'s" -- ...';
  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.updateSettings({
      smartQuotes: true, smartDashes: true,
      smartPunctuationMode: "render",
    });
    editor.setMarkdown(${JSON.stringify(markdown)});
    return true;
  })()`);
  await page.setSelection(0, 2);
  await tick(50);
  let current = await page.invariant("smart render");
  assert.equal(current.markdown, markdown);
  const rendered = await page.evaluate(`(() => ({
    tokens: Array.from(document.querySelectorAll(".ne-smartPunct")).map((el) => ({
      glyph: el.querySelector(".ne-smart-glyph")?.getAttribute("data-glyph") ?? "",
      source: el.querySelector(".ne-smart-source")?.textContent ?? "",
      sourceDisplay: getComputedStyle(el.querySelector(".ne-smart-source")).display,
      before: getComputedStyle(el.querySelector(".ne-smart-glyph"), "::before").content,
    })),
  }))()`);
  assert.deepEqual(rendered.tokens.map((item) => item.source), [
    '"', "'", '"', "--", "...",
  ]);
  assert.deepEqual(rendered.tokens.map((item) => item.glyph), [
    "\u201c", "\u2019", "\u201d", "\u2013", "\u2026",
  ]);
  assert.equal(rendered.tokens.every((item) => item.sourceDisplay === "none"), true);
  assert.equal(rendered.tokens[0].before.includes("\u201c"), true);

  await page.setSelection(0, 1);
  await tick(40);
  current = await page.invariant("smart render expanded at caret");
  const expanded = await page.evaluate(
    `document.querySelectorAll(".ne-smartPunct").length`,
  );
  assert.equal(expanded, 4);

  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, block.source.length);
    editor.focus();
    return true;
  })()`);
  await tick(30);
  await page.typeChar('"');
  current = await page.invariant("render mode keeps straight input");
  assert.equal(current.markdown, markdown + '""');
  const glyphs = await page.evaluate(
    `document.querySelectorAll(".ne-smartPunct .ne-smart-glyph").length`,
  );
  assert.equal(glyphs >= 5, true);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({
    smartPunctuationMode: "input", smartQuotes: false, smartDashes: false,
  })`);
});

scenario("nested list children, quotes, headings and tables keep source and DOM structure", async (page) => {
  await reset(page);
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
    "  | la | lb |",
    "  | --- | --- |",
    "  | 1 | 2 |",
    "",
    "- next",
    "",
    "> | qa | qb |",
    "> | --- | --- |",
    "> | 3 | 4 |",
    "",
    "> # Quoted heading",
  ].join("\n");
  await page.setMarkdown(markdown);
  let current = await page.invariant("nested children");
  assert.equal(current.markdown, markdown);
  const structure = await page.evaluate(`(() => {
    const item = document.querySelector(".ne-list-wrapper");
    const nestedQuote = item?.querySelector("blockquote");
    const quotedTable = document.querySelector(":scope > blockquote table, #write > blockquote table");
    const quotedHeading = document.querySelector("#write > blockquote h1");
    return {
      childParagraph: Boolean(item?.querySelector("p.ne-block.ne-paragraph")),
      quoteLines: nestedQuote ? nestedQuote.querySelectorAll("p.ne-block").length : 0,
      listHeading: item?.querySelector("h1")?.innerText.trim() ?? "",
      listTable: Boolean(item?.querySelector("table")),
      quotedTable: Boolean(quotedTable),
      quotedRows: quotedTable?.querySelectorAll("tbody tr:not(.ne-table-delimiter)").length ?? 0,
      quotedHeading: quotedHeading?.innerText.trim() ?? "",
      paragraphText: item?.querySelector("p.ne-block.ne-paragraph")?.innerText.trim() ?? "",
    };
  })()`);
  assert.equal(structure.childParagraph, true);
  assert.equal(structure.quoteLines, 2);
  assert.equal(structure.listHeading, "List heading");
  assert.equal(structure.listTable, true);
  assert.equal(structure.quotedTable, true);
  assert.equal(structure.quotedRows, 1);
  assert.equal(structure.quotedHeading, "Quoted heading");
  assert.ok(structure.paragraphText.includes("second paragraph"));
  assert.ok(structure.paragraphText.includes("continued"));

  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const block = editor.getDocument().blocks.find(
      (item) => item.type === "paragraph" && item.source.includes("second paragraph"),
    );
    editor.setSelection(block.id, 2);
    editor.focus();
    return true;
  })()`);
  await tick(30);
  await page.typeChar("X");
  current = await page.invariant("edit nested paragraph");
  assert.equal(current.markdown.includes("  Xsecond paragraph"), true);
});
