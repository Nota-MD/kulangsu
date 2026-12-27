import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function reset(page) {
  await page.evaluate(`(() => {
    window.__kulangsu.editor.updateSettings({
      codeLineWrap: true, codeIndentSize: 4, defaultCodeLanguage: "",
      smartQuotes: false, smartDashes: false, focusMode: false,
      typewriterMode: false, spellcheck: false, preserveLineBreaks: true,
      preserveWhitespace: true, strictMode: true, mathNumbering: "none",
      mathLineBreaks: false,
    });
    window.__kulangsu.theme.clear();
    window.__kulangsu.theme.clearUser();
    document.querySelectorAll(".ne-test-probe").forEach((el) => el.remove());
    return true;
  })()`);
  await tick(25);
}

scenario("Kulangsu document profile configures image roots, editor options and precedence", async (page) => {
  await reset(page);
  const markdown = [
    "---",
    "title: Profile Demo",
    "typora-root-url: https://legacy.example.test",
    "kulangsu:",
    "  version: 2",
    "  root-url: https://cdn.example.test/base",
    "  image-roots:",
    "    /blog: https://blog.example.test",
    "    /docs: ./docs",
    "  editor:",
    "    code-line-wrap: false",
    "    code-indent: 2",
    "    smart-quotes: on",
    "---",
    "",
    "![one](/blog/a.png)",
    "",
    "![two](/docs/x.png)",
    "",
    "![three](/other/y.png)",
    "",
    "```js",
    "const a = 1;",
    "```",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.invariant("native profile source");
  await page.setSelection(4, 0);
  const result = await page.evaluate(`(() => {
    const images = Array.from(document.querySelectorAll(".ne-image-preview")).map(
      (img) => img.getAttribute("src"),
    );
    const root = document.querySelector("#write");
    const line = document.querySelector(".CodeMirror-line");
    return {
      images,
      noWrap: root.classList.contains("fences-no-line-wrapping"),
      indent: getComputedStyle(root).getPropertyValue("--ne-code-indent").trim(),
      whiteSpace: line ? getComputedStyle(line).whiteSpace : "",
    };
  })()`);
  assert.deepEqual(result.images, [
    "https://blog.example.test/a.png",
    "./docs/x.png",
    "https://cdn.example.test/base/other/y.png",
  ]);
  assert.equal(result.noWrap, true);
  assert.equal(result.indent, "2");
  assert.equal(result.whiteSpace, "pre");

  await page.setMarkdown("![flat](/pics/f.png)");
  const flatProfile = await page.evaluate(`(() => ({
    markdown: window.__kulangsu.editor.getMarkdown(),
    src: document.querySelector(".ne-image-preview")?.getAttribute("src") ?? "",
  }))()`);
  assert.equal(flatProfile.markdown, "![flat](/pics/f.png)");
  assert.equal(flatProfile.src, "/pics/f.png");

  await reset(page);
  await page.setMarkdown([
    "---",
    "kulangsu-root-url: https://flat-root.example.test",
    "kulangsu-code-line-wrap: false",
    "---",
    "",
    "![flat](/pics/f.png)",
  ].join("\n"));
  const flat = await page.evaluate(`(() => ({
    src: document.querySelector(".ne-image-preview")?.getAttribute("src") ?? "",
    noWrap: document.querySelector("#write").classList.contains("fences-no-line-wrapping"),
  }))()`);
  assert.equal(flat.src, "https://flat-root.example.test/pics/f.png");
  assert.equal(flat.noWrap, true);

  await reset(page);
  await page.setMarkdown([
    "---", "kulangsu:", "  editor:", "    smart-quotes: on", "---", "", "x",
  ].join("\n"));
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  for (const char of `"It's"`) await page.typeChar(char);
  const current = await page.invariant("native smart quotes");
  const open = String.fromCharCode(0x201c);
  const close = String.fromCharCode(0x201d);
  const apostrophe = String.fromCharCode(0x2019);
  assert.equal(current.markdown, `${open}It${apostrophe}s${close}`);
});

scenario("HTML export supports Kulangsu profile, YAML templates and rendered diagrams", async (page) => {
  await reset(page);
  const markdown = [
    "---",
    "title: Export Demo",
    "author: Tester",
    "kulangsu:",
    "  variables:",
    "    brand: Acme",
    "  export:",
    "    append-head: |",
    "      <meta name=\"brand\" content=\"${brand}\">",
    "      <meta name=\"author\" content=\"${author}\">",
    "      <meta name=\"title-tag\" content=\"${title}\">",
    "    append-body: |",
    "      <script id=\"plugin-probe\"></script>",
    "    theme-css: \".kulangsu-theme-probe { color: rgb(9, 8, 7); }\"",
    "    include-outline: true",
    "    preserve-line-breaks: false",
    "---",
    "",
    "# Heading",
    "",
    "line one",
    "line two",
    "",
    "**bold** and `code` and $x+1$",
    "",
    "- [x] done",
    "",
    "| a | b |",
    "| --- | --- |",
    "| 1 | 2 |",
    "",
    "```sequence",
    "Alice->Bob: Hello",
    "```",
    "",
    "```flow",
    "st=>start: Start",
    "e=>end",
    "st->e",
    "```",
    "",
    "<div id=\"raw-probe\" class=\"raw-cls\" data-probe=\"yes\" onclick=\"window.__kulangsuXss=1\">raw</div>",
    "",
    "<style>.raw-export-probe { color: red; }</style>",
    "",
    "$$",
    "x+1",
    "$$",
  ].join("\n");
  const html = await page.evaluate(
    `window.__kulangsu.exportHtml(${JSON.stringify({
      markdown,
      readYamlSettings: true,
    })})`,
  );
  assert.equal(typeof html, "string");
  assert.equal(html.startsWith("<!DOCTYPE html>"), true);
  assert.ok(html.includes("<title>Export Demo</title>"));
  assert.ok(html.includes('<body class="typora-export">'));
  assert.ok(html.includes('<content class="typora-export-content">'));
  assert.ok(html.includes('<div id="write">'));
  assert.ok(html.includes('data-export-style="base"'));
  assert.ok(html.includes('data-export-style="theme"'));
  assert.ok(html.includes(".kulangsu-theme-probe"));
  assert.ok(html.includes('<meta name="brand" content="Acme">'));
  assert.ok(html.includes('<meta name="author" content="Tester">'));
  assert.ok(html.includes('<meta name="title-tag" content="Export Demo">'));
  assert.ok(html.includes('<script id="plugin-probe"></script>'));
  assert.ok(html.includes("ne-export-outline"));
  assert.ok(html.includes("md-toc-h1"));
  assert.ok(html.includes("<strong"));
  assert.ok(html.includes("bold"));
  assert.ok(html.includes("mjx-container"));
  assert.ok(html.includes("ne-sequence-host"));
  assert.ok(html.includes("ne-flow-host"));
  assert.ok(html.includes("<svg"));
  assert.ok(html.includes('id="raw-probe"'));
  assert.ok(html.includes('class="raw-cls"'));
  assert.ok(html.includes('data-probe="yes"'));
  assert.equal(html.includes("onclick"), false);
  assert.ok(html.includes(".raw-export-probe"));
  assert.equal(html.includes("window.__kulangsuXss"), false);
  assert.ok(html.includes('type="checkbox"'));
  assert.ok(html.includes("checked"));
  assert.ok(html.includes("md-table"));
  assert.ok(html.includes("line one line two"));
  assert.equal(html.includes("typora-root-url"), false);
  assert.equal(html.includes("kulangsu.export"), false);
  assert.equal(html.includes('class="ne-meta'), false);
  assert.equal(html.includes("**bold**"), false);

  const fragment = await page.evaluate(
    `window.__kulangsu.exportHtml(${JSON.stringify({
      markdown: "# Frag",
      fullDocument: false,
      includeStyles: false,
    })})`,
  );
  assert.equal(fragment.startsWith("<!DOCTYPE"), false);
  assert.equal(fragment.includes("<style"), false);
  assert.ok(fragment.includes("Frag"));

  const legacy = await page.evaluate(
    `window.__kulangsu.exportHtml(${JSON.stringify({
      markdown: "---\ntitle: Legacy\nappend-head: '<meta name=\"legacy-probe\" content=\"${title}\">'\n---\n\nBody",
      readYamlSettings: true,
    })})`,
  );
  assert.ok(legacy.includes('<meta name="legacy-probe" content="Legacy">'));
  assert.ok(legacy.includes("Body"));
});

scenario("theme CSS and user overlay order, active CSS and cleanup work", async (page) => {
  await reset(page);
  const result = await page.evaluate(`(async () => {
    window.__kulangsu.theme.applyCss(".ne-test-probe { color: rgb(1, 2, 3); }");
    window.__kulangsu.theme.applyUser(
      ".ne-test-probe { outline-style: solid; outline-width: 1px; }",
      ".ne-test-probe { outline-width: 2px; }",
    );
    const probe = document.createElement("div");
    probe.className = "ne-test-probe";
    probe.textContent = "probe";
    document.body.append(probe);
    const themeStyle = document.getElementById("kulangsu-theme-style");
    const userStyle = document.getElementById("kulangsu-user-style");
    const order = Array.from(document.head.children).indexOf(themeStyle) <
      Array.from(document.head.children).indexOf(userStyle);
    const style = getComputedStyle(probe);
    const colorBefore = style.color;
    const outlineBefore = style.outlineWidth;
    const outlineStyleBefore = style.outlineStyle;
    const active = await window.__kulangsu.theme.activeCss();
    const userText = userStyle?.textContent ?? "";
    window.__kulangsu.theme.applyCss(".ne-test-probe { color: rgb(4, 5, 6); }");
    const stillLast = Array.from(document.head.children).indexOf(userStyle) >
      Array.from(document.head.children).indexOf(themeStyle);
    const colorAfter = getComputedStyle(probe).color;
    window.__kulangsu.theme.clear();
    const userKept = Boolean(document.getElementById("kulangsu-user-style"));
    window.__kulangsu.theme.clearUser();
    return {
      order, color: colorBefore, outlineWidth: outlineBefore,
      outlineStyle: outlineStyleBefore, active, userText, stillLast,
      colorAfter, userKept, userGone: !document.getElementById("kulangsu-user-style"),
    };
  })()`);
  assert.equal(result.order, true);
  assert.equal(result.color, "rgb(1, 2, 3)");
  assert.equal(result.outlineWidth, "2px");
  assert.equal(result.outlineStyle, "solid");
  assert.ok(result.active.includes(".ne-test-probe"));
  assert.ok(result.userText.includes("outline-width: 1px"));
  assert.ok(result.userText.includes("outline-width: 2px"));
  assert.equal(result.stillLast, true);
  assert.equal(result.colorAfter, "rgb(4, 5, 6)");
  assert.equal(result.userKept, true);
  assert.equal(result.userGone, true);
});

scenario("editor settings for focus, line breaks, whitespace, spellcheck and strict mode", async (page) => {
  await reset(page);
  await page.setMarkdown("first\n\nsecond");
  await page.setSelection(0, 0);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ focusMode: true })`);
  await tick(220);
  const focus = await page.evaluate(`(() => {
    const blocks = Array.from(document.querySelectorAll(".ne-block.ne-paragraph"));
    return {
      rootClass: document.querySelector("#write").classList.contains("ne-focus-mode"),
      bodyClass: document.body.classList.contains("on-focus-mode"),
      endBlock: blocks[0].classList.contains("md-end-block"),
      focused: blocks[0].classList.contains("md-focus"),
      otherFocused: blocks[1].classList.contains("md-focus"),
      focusedOpacity: getComputedStyle(blocks[0]).opacity,
      otherOpacity: getComputedStyle(blocks[1]).opacity,
    };
  })()`);
  assert.equal(focus.rootClass, true);
  assert.equal(focus.bodyClass, true);
  assert.equal(focus.endBlock, true);
  assert.equal(focus.focused, true);
  assert.equal(focus.otherFocused, false);
  assert.equal(focus.focusedOpacity, "1");
  assert.equal(focus.otherOpacity, "0.3");
  await page.setSelection(2, 1);
  await tick(220);
  const moved = await page.evaluate(`(() => {
    const blocks = Array.from(document.querySelectorAll(".ne-block.ne-paragraph"));
    return {
      first: blocks[0].classList.contains("md-focus"),
      second: blocks[1].classList.contains("md-focus"),
    };
  })()`);
  assert.equal(moved.first, false);
  assert.equal(moved.second, true);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ focusMode: false })`);

  await page.setMarkdown("line one\nline two\n\na   b");
  await page.setSelection(0, 0);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ preserveLineBreaks: false, preserveWhitespace: false })`);
  await tick(30);
  const collapsed = await page.evaluate(`(() => {
    const root = document.querySelector("#write");
    const br = document.querySelector(".ne-softbreak .md-hardbreak");
    const block = document.querySelector(".ne-block.ne-paragraph");
    return {
      ignoreClass: root.classList.contains("ne-ignore-line-breaks"),
      collapseClass: root.classList.contains("ne-collapse-whitespace"),
      brDisplay: br ? getComputedStyle(br).display : "",
      whiteSpace: block ? getComputedStyle(block).whiteSpace : "",
    };
  })()`);
  assert.equal(collapsed.ignoreClass, true);
  assert.equal(collapsed.collapseClass, true);
  assert.equal(collapsed.brDisplay, "none");
  assert.equal(collapsed.whiteSpace, "normal");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ preserveLineBreaks: true, preserveWhitespace: true })`);

  const spell = await page.evaluate(`(() => {
    const root = document.querySelector("#write");
    const before = { root: root.getAttribute("spellcheck") };
    window.__kulangsu.editor.updateSettings({ spellcheck: true });
    const after = { root: root.getAttribute("spellcheck") };
    window.__kulangsu.editor.updateSettings({ spellcheck: false });
    const block = document.querySelector(".ne-block");
    return { before, after, blockAttr: block?.getAttribute("spellcheck") };
  })()`);
  assert.equal(spell.before.root, "false");
  assert.equal(spell.after.root, "true");
  assert.equal(spell.blockAttr, null);

  await page.evaluate(`window.__kulangsu.editor.updateSettings({ strictMode: false })`);
  await page.setMarkdown("###Header");
  let current = await page.invariant("non strict heading");
  assert.equal(current.blocks[0].type, "heading");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ strictMode: true })`);
  current = await page.invariant("strict reparse");
  assert.equal(current.blocks[0].type, "paragraph");
  await reset(page);

  const counts = await page.evaluate(`(() => ({
    counts: window.__kulangsu.countMarkdown("# Title\\n\\n**bold** and code"),
    matches: window.__kulangsu.findMatches("Foo foo food\\nfoo", "foo", { wholeWord: true }).map((m) => m.line + ":" + m.column),
    replaced: window.__kulangsu.replaceAllMatches("Foo foo food", "foo", "bar", { wholeWord: true }),
  }))()`);
  assert.equal(counts.counts.words, 4);
  assert.equal(counts.counts.lines, 3);
  assert.deepEqual(counts.matches, ["1:1", "1:5", "2:1"]);
  assert.equal(counts.replaced.count, 2);
  assert.equal(counts.replaced.text, "bar bar food");
});

export { scenarios };
