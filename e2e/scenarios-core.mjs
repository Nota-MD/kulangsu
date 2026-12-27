import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function reset(page) {
  await page.evaluate(`(() => {
    window.__kulangsu.editor.updateSettings({
      codeLineWrap: true, codeIndentSize: 4, defaultCodeLanguage: "",
      autoPair: true, smartQuotes: false, smartDashes: false, focusMode: false,
      typewriterMode: false, spellcheck: false, preserveLineBreaks: true,
      preserveWhitespace: true, strictMode: true, mathNumbering: "none",
      mathLineBreaks: false,
    });
    window.__kulangsu.theme.clear();
    window.__kulangsu.theme.clearUser();
    document.body.removeAttribute("style");
    delete window.__kulangsuSaveImage;
    return true;
  })()`);
  await tick(30);
}

scenario("reference definitions, entities and ctrl-click navigation render correctly", async (page) => {
  await reset(page);
  const markdown = [
    "[ref]: https://example.com/path \"Example Title\"",
    "",
    "See [ref] and &amp; &#65; here.",
    "",
    "# Target",
    "",
    "[jump](#target)",
  ].join("\n");
  await page.setMarkdown(markdown);
  let current = await page.invariant("defs and entities");
  const def = await page.evaluate(`(() => {
    const block = document.querySelector(".md-def-link");
    return {
      exists: Boolean(block),
      name: block?.querySelector(".md-def-name")?.textContent ?? "",
      url: block?.querySelector(".md-def-content")?.textContent ?? "",
      title: block?.querySelector(".md-def-title")?.textContent ?? "",
      urlHref: block?.querySelector(".md-def-content")?.getAttribute("href") ?? "",
    };
  })()`);
  assert.equal(def.exists, true);
  assert.equal(def.name, "ref");
  assert.equal(def.url, "https://example.com/path");
  assert.equal(def.title, "Example Title");
  assert.equal(def.urlHref, "#");
  const tokens = await page.evaluate(`(() => ({
    anchors: Array.from(document.querySelectorAll(".ne-link .ne-anchor")).map((a) => ({
      href: a.getAttribute("href"), text: a.textContent,
    })),
    entities: Array.from(document.querySelectorAll(".ne-entity-glyph")).map((g) => g.getAttribute("data-entity")),
  }))()`);
  assert.deepEqual(tokens.anchors[0], { href: "https://example.com/path", text: "ref" });
  assert.deepEqual(tokens.entities, ["&", "A"]);

  await page.setSelection(4, 5);
  current = await page.invariant("internal link setup");
  await page.evaluate(`(() => {
    const anchors = Array.from(document.querySelectorAll(".ne-link .ne-anchor"));
    const jump = anchors.find((item) => item.textContent === "jump");
    jump.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true }));
    return true;
  })()`);
  await tick(50);
  current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[4].id);
  assert.equal(current.selection.anchor, 0);
});

scenario("code block shortcuts, indentation, wrapping and copy selection work", async (page) => {
  await reset(page);
  const source = "```ts\nconst a = 1;\nconst b = 2;\n```";
  await page.setMarkdown(source);
  const closeStart = source.lastIndexOf("\n");
  await page.setSelection(0, 6, closeStart);
  await page.pressKey("Tab", "Tab", 9);
  let current = await page.invariant("indent code lines");
  assert.equal(current.markdown, "```ts\n\tconst a = 1;\n\tconst b = 2;\n```");
  await page.pressKey("Tab", "Tab", 9, 8);
  current = await page.invariant("outdent code lines");
  assert.equal(current.markdown, source);

  await page.setSelection(0, 9);
  await page.pressKey("a", "KeyA", 65, 2);
  current = await page.invariant("select code content");
  assert.equal(current.selection.anchor, 6);
  assert.equal(current.selection.head, closeStart);

  await page.setMarkdown("```js\nfunction f() {\nreturn 1;\n}\n```");
  const formatted = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 0, 0);
    return editor.runCommand("autoIndentCode");
  })()`);
  assert.equal(formatted, true);
  current = await page.invariant("auto indent command");
  assert.equal(current.markdown, "```js\nfunction f() {\n\treturn 1;\n}\n```");

  await page.evaluate(`window.__kulangsu.editor.updateSettings({ codeLineWrap: false, codeIndentSize: 2 })`);
  await page.setSelection(0, 0);
  const styles = await page.evaluate(`(() => {
    const line = document.querySelector(".CodeMirror-line");
    return {
      rootClass: document.querySelector("#write").classList.contains("fences-no-line-wrapping"),
      whiteSpace: line ? getComputedStyle(line).whiteSpace : "",
      indent: getComputedStyle(document.querySelector("#write")).getPropertyValue("--ne-code-indent").trim(),
    };
  })()`);
  assert.equal(styles.rootClass, true);
  assert.equal(styles.whiteSpace, "pre");
  assert.equal(styles.indent, "2");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ codeLineWrap: true, codeIndentSize: 4 })`);
  const wrapped = await page.evaluate(`getComputedStyle(document.querySelector(".CodeMirror-line")).whiteSpace`);
  assert.equal(wrapped, "pre-wrap");

  await page.evaluate(`window.__kulangsu.editor.updateSettings({ defaultCodeLanguage: "javascript" })`);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(50);
  for (const char of "```") await page.typeChar(char);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("default code language");
  assert.equal(current.blocks[0].type, "code");
  assert.equal(current.markdown.startsWith("```javascript\n"), true);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ defaultCodeLanguage: "" })`);
});

scenario("table cell navigation and column commands edit markdown source", async (page) => {
  await reset(page);
  const markdown = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  await page.setMarkdown(markdown);
  await page.setSelection(0, markdown.indexOf("2"));
  await page.pressKey("Tab", "Tab", 9);
  let current = await page.invariant("table tab adds row");
  assert.equal(current.markdown.split("\n").length, 4);
  await page.pressKey("Tab", "Tab", 9, 8);
  current = await page.invariant("table shift tab moves back");
  assert.equal(current.selection.anchor, markdown.indexOf("2"));

  await page.setSelection(0, markdown.indexOf("a"));
  const inserted = await page.evaluate(`window.__kulangsu.editor.runCommand("insertTableColumn")`);
  assert.equal(inserted, true);
  current = await page.invariant("insert column");
  assert.equal(current.markdown.split("\n")[0].split("|").length - 2, 3);
  const aligned = await page.evaluate(`window.__kulangsu.editor.runCommand("alignTableColumn", "center")`);
  assert.equal(aligned, true);
  current = await page.invariant("align column");
  assert.equal(current.markdown.split("\n")[1].includes(":---:"), true);
  const deleted = await page.evaluate(`window.__kulangsu.editor.runCommand("deleteTableColumn")`);
  assert.equal(deleted, true);
  current = await page.invariant("delete column");
  assert.equal(current.markdown.split("\n")[0].split("|").length - 2, 2);
});

scenario("paragraph, link, format and selection keyboard shortcuts work", async (page) => {
  await reset(page);
  await page.setMarkdown("Title");
  await page.setSelection(0, 0);
  await page.pressKey("1", "Digit1", 49, 2);
  let current = await page.invariant("ctrl 1 heading");
  assert.equal(current.markdown, "# Title");
  await page.pressKey("0", "Digit0", 48, 2);
  current = await page.invariant("ctrl 0 paragraph");
  assert.equal(current.markdown, "Title");
  await page.pressKey("=", "Equal", 187, 2);
  current = await page.invariant("ctrl equal heading");
  assert.equal(current.markdown, "###### Title");
  await page.pressKey("-", "Minus", 189, 2);
  current = await page.invariant("ctrl minus paragraph");
  assert.equal(current.markdown, "Title");

  await page.setMarkdown("hello");
  await page.setSelection(0, 0);
  await page.pressKey("k", "KeyK", 75, 10);
  current = await page.invariant("ctrl shift k code");
  assert.equal(current.blocks[0].type, "code");
  assert.equal(current.markdown, "```\nhello\n```");
  await page.setMarkdown("hello");
  await page.setSelection(0, 0);
  await page.pressKey("q", "KeyQ", 81, 10);
  current = await page.invariant("ctrl shift q quote");
  assert.equal(current.markdown, "> hello");
  await page.setMarkdown("hello");
  await page.setSelection(0, 0);
  await page.pressKey("[", "BracketLeft", 219, 10);
  current = await page.invariant("ctrl shift bracket list");
  assert.equal(current.markdown, "1. hello");

  await page.setMarkdown("hello world");
  await page.setSelection(0, 0, 5);
  await page.pressKey("k", "KeyK", 75, 2);
  current = await page.invariant("ctrl k link");
  assert.equal(current.markdown, "[hello]() world");
  await page.setMarkdown("hello");
  await page.setSelection(0, 0, 5);
  await page.pressKey("i", "KeyI", 73, 10);
  current = await page.invariant("ctrl shift i image");
  assert.equal(current.markdown, "![hello]()");

  await page.setMarkdown("**bold** tail");
  await page.setSelection(0, 4);
  await page.pressKey("\\", "Backslash", 220, 2);
  current = await page.invariant("ctrl backslash clear format");
  assert.equal(current.markdown, "bold tail");

  await page.setMarkdown("alpha beta gamma");
  await page.setSelection(0, 8);
  await page.pressKey("d", "KeyD", 68, 2);
  current = await page.invariant("ctrl d select word");
  assert.equal(current.selection.anchor, 6);
  assert.equal(current.selection.head, 10);
  await page.pressKey("d", "KeyD", 68, 10);
  current = await page.invariant("ctrl shift d delete word");
  assert.equal(current.markdown, "alpha  gamma");

  await page.setMarkdown("One. Two.");
  await page.setSelection(0, 6);
  await page.pressKey("e", "KeyE", 69, 2);
  current = await page.invariant("ctrl e select sentence");
  assert.equal(current.selection.anchor, 5);
  assert.equal(current.selection.head, 9);
  await page.setMarkdown("line one\nline two");
  await page.setSelection(0, 3);
  await page.pressKey("l", "KeyL", 76, 2);
  current = await page.invariant("ctrl l line");
  assert.equal(current.selection.anchor, 0);
  assert.equal(current.selection.head, 8);
});

scenario("extended auto-pairing wraps selections and smart punctuation converts input", async (page) => {
  await reset(page);
  const wrapped = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.setMarkdown("word");
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 0, 4);
    return { id: block.id };
  })()`);
  await page.typeChar("=");
  let current = await page.invariant("wrap selection highlight");
  assert.equal(current.markdown, "=word=");
  assert.equal(current.selection.anchor, 1);
  assert.equal(current.selection.head, 5);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(50);
  for (const char of "$x+1$") await page.typeChar(char);
  current = await page.invariant("autopair math");
  assert.equal(current.markdown, "$x+1$");

  await page.evaluate(`window.__kulangsu.editor.updateSettings({ smartQuotes: true, smartDashes: true })`);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(50);
  const quoted = `"It's"`;
  for (const char of quoted) await page.typeChar(char);
  current = await page.invariant("smart quotes");
  const open = String.fromCharCode(0x201c);
  const close = String.fromCharCode(0x201d);
  const apostrophe = String.fromCharCode(0x2019);
  assert.equal(current.markdown, `${open}It${apostrophe}s${close}`);

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(50);
  for (const char of "a---...") await page.typeChar(char);
  current = await page.invariant("smart dashes");
  const emDash = String.fromCharCode(0x2014);
  const ellipsis = String.fromCharCode(0x2026);
  assert.equal(current.markdown, `a${emDash}${ellipsis}`);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ smartQuotes: false, smartDashes: false })`);
  void wrapped;
});

scenario("math numbering, line breaks and sequence/flow diagrams render", async (page) => {
  await reset(page);
  await page.setMarkdown("$$\nx+1\n$$\n\nafter");
  await page.setSelection(2, 0);
  await tick(220);
  const before = await page.evaluate(`document.querySelector(".ne-math-host")?.shadowRoot?.innerHTML ?? ""`);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ mathNumbering: "all", mathLineBreaks: true })`);
  await tick(220);
  const numbered = await page.evaluate(`(() => {
    const host = document.querySelector(".ne-math-host");
    return {
      html: host?.shadowRoot?.innerHTML ?? "",
      error: host?.getAttribute("data-math-error") ?? "",
    };
  })()`);
  assert.equal(numbered.error, "");
  assert.ok(numbered.html.includes("mjx-container"));
  assert.notEqual(numbered.html.length, before.length);

  await page.setMarkdown("$$\nx+y\\\\y+z\n$$\n\nafter");
  await page.setSelection(2, 0);
  await tick(260);
  const lines = await page.evaluate(`(() => {
    const host = document.querySelector(".ne-math-host");
    return {
      hasSvg: Boolean(host?.shadowRoot?.querySelector("svg")),
      error: host?.getAttribute("data-math-error") ?? "",
    };
  })()`);
  assert.equal(lines.hasSvg, true);
  assert.equal(lines.error, "");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ mathNumbering: "none", mathLineBreaks: false })`);

  const diagramMarkdown = [
    "```sequence",
    "Alice->Bob: Hello Bob",
    "Note right of Bob: thinking",
    "```",
    "",
    "```flow",
    "st=>start: Start",
    "op=>operation: Your Operation",
    "cond=>condition: Yes or No?",
    "e=>end",
    "st->op->cond",
    "cond(yes)->e",
    "cond(no)->op",
    "```",
  ].join("\n");
  await page.setMarkdown(diagramMarkdown);
  await page.invariant("diagrams source");
  await page.evaluate(`document.activeElement.blur()`);
  await tick(460);
  const diagrams = await page.evaluate(`(() => {
    const sequence = document.querySelector(".ne-sequence-host");
    const flow = document.querySelector(".ne-flow-host");
    return {
      sequenceSvg: Boolean(sequence?.shadowRoot?.querySelector("svg")),
      sequenceText: sequence?.shadowRoot?.textContent ?? "",
      flowSvg: Boolean(flow?.shadowRoot?.querySelector("svg")),
      flowText: flow?.shadowRoot?.textContent ?? "",
    };
  })()`);
  assert.equal(diagrams.sequenceSvg, true);
  assert.ok(diagrams.sequenceText.includes("Alice"));
  assert.ok(diagrams.sequenceText.includes("Hello Bob"));
  assert.equal(diagrams.flowSvg, true);
  assert.ok(diagrams.flowText.includes("Start"));
  assert.ok(diagrams.flowText.includes("Your Operation"));
  await page.setSelection(0, 2);
  const editing = await page.evaluate(`document.querySelector(".ne-block.ne-code")?.classList.contains("md-focus") ?? false`);
  assert.equal(editing, true);
});

scenario("image root-url, center alignment, paste/drop and media render", async (page) => {
  await reset(page);
  const markdown = [
    "---",
    "typora-root-url: https://assets.example.test/root",
    "---",
    "",
    "![alt](/blog/pic.png)",
  ].join("\n");
  await page.setMarkdown(markdown);
  let current = await page.invariant("root url image");
  const image = await page.evaluate(`(() => {
    const img = document.querySelector(".ne-image-preview");
    if (!img) return null;
    const style = getComputedStyle(img);
    return {
      src: img.getAttribute("src"),
      display: style.display,
      marginLeft: style.marginLeft,
      marginRight: style.marginRight,
    };
  })()`);
  assert.ok(image);
  assert.equal(image.src, "https://assets.example.test/root/blog/pic.png");
  assert.equal(image.display, "block");
  assert.equal(image.marginLeft, image.marginRight);

  await page.evaluate(`(() => {
    window.__kulangsuSaveImage = async (file, origin) => ({
      src: "saved/" + origin + "-" + file.name,
      alt: origin,
    });
    return true;
  })()`);
  await page.setMarkdown("");
  await page.setSelection(0, 0);
  const pasted = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const data = new DataTransfer();
    data.items.add(new File(["x"], "shot.png", { type: "image/png" }));
    const event = new ClipboardEvent("paste", {
      clipboardData: data, bubbles: true, cancelable: true,
    });
    block.dispatchEvent(event);
    return event.defaultPrevented;
  })()`);
  assert.equal(pasted, true);
  await tick(120);
  current = await page.invariant("pasted image");
  assert.equal(current.markdown, "![paste](saved/paste-shot.png)");

  await page.setMarkdown("");
  await page.setSelection(0, 0);
  const dropped = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const data = new DataTransfer();
    data.items.add(new File(["y"], "drop.jpg", { type: "image/jpeg" }));
    const event = new DragEvent("drop", {
      dataTransfer: data, bubbles: true, cancelable: true,
    });
    block.dispatchEvent(event);
    return event.defaultPrevented;
  })()`);
  assert.equal(dropped, true);
  await tick(120);
  current = await page.invariant("dropped image");
  assert.equal(current.markdown, "![drop](saved/drop-drop.jpg)");

  await page.setMarkdown("<video src=\"https://example.test/v.mp4\" controls></video>");
  await tick(80);
  const media = await page.evaluate(`(() => {
    const html = document.querySelector(".ne-html-host");
    return {
      video: Boolean(html?.shadowRoot?.querySelector("video[controls]")),
    };
  })()`);
  assert.equal(media.video, true);
});

scenario("inline math right edge expands markers, caret and preview", async (page) => {
  await reset(page);
  await page.setMarkdown("$\\LaTeX$hello");
  await page.setSelection(0, 8);
  await tick(260);
  let current = await page.invariant("inline math right edge");
  assert.equal(current.markdown, "$\\LaTeX$hello");
  assert.equal(current.selection.anchor, 8);
  const edge = await page.evaluate(`(() => {
    const token = document.querySelector(".ne-token.ne-inlineMath");
    const markers = Array.from(token?.querySelectorAll(".ne-meta.ne-marker") ?? []);
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    if (range) range.collapse(true);
    const rect = range?.getBoundingClientRect();
    const card = document.querySelector(".ne-math-preview-floating");
    return {
      tokenClass: token?.className ?? "",
      markers: markers.map((item) => getComputedStyle(item).display),
      source: token?.querySelector(".ne-content.ne-math-source")?.textContent ?? "",
      anchorType: node?.nodeType ?? 0,
      anchorText: node?.textContent ?? "",
      anchorClass: node?.parentElement?.className ?? "",
      anchorOffset: sel?.anchorOffset ?? -1,
      caretHeight: rect?.height ?? 0,
      preview: card?.classList.contains("ne-math-preview-visible") ?? false,
      previewHost: Boolean(card?.querySelector(".ne-math-preview-host.ne-math-host")),
    };
  })()`);
  assert.ok(edge.tokenClass.includes("ne-expanded"));
  assert.deepEqual(edge.markers, ["inline", "inline"]);
  assert.equal(edge.source, "\\LaTeX");
  assert.equal(edge.anchorType, 3);
  assert.equal(edge.anchorText, "$");
  assert.equal(edge.anchorClass, "ne-meta ne-marker md-meta");
  assert.equal(edge.anchorOffset, 1);
  assert.ok(edge.caretHeight > 0, "right edge caret has a visible rect");
  assert.equal(edge.preview, true);
  assert.equal(edge.previewHost, true);

  await page.setMarkdown("$x^2$");
  await page.setSelection(0, 5);
  await tick(260);
  const end = await page.evaluate(`(() => {
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    if (range) range.collapse(true);
    const card = document.querySelector(".ne-math-preview-floating");
    return {
      anchorText: node?.textContent ?? "",
      offset: sel?.anchorOffset ?? -1,
      caretHeight: range?.getBoundingClientRect().height ?? 0,
      preview: card?.classList.contains("ne-math-preview-visible") ?? false,
    };
  })()`);
  assert.equal(end.anchorText, "$");
  assert.equal(end.offset, 1);
  assert.ok(end.caretHeight > 0);
  assert.equal(end.preview, true);

  await page.setSelection(0, 0);
  await tick(160);
  const start = await page.evaluate(`(() => {
    const sel = window.getSelection();
    const node = sel?.anchorNode;
    const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    if (range) range.collapse(true);
    const card = document.querySelector(".ne-math-preview-floating");
    return {
      anchorText: node?.textContent ?? "",
      offset: sel?.anchorOffset ?? -1,
      caretHeight: range?.getBoundingClientRect().height ?? 0,
      preview: card?.classList.contains("ne-math-preview-visible") ?? false,
    };
  })()`);
  assert.equal(start.anchorText, "$");
  assert.equal(start.offset, 0);
  assert.ok(start.caretHeight > 0);
  assert.equal(start.preview, true);
});

scenario("Typora-style bracket and quote pairing rules", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  await page.typeChar("[");
  let current = await page.invariant("bracket pair");
  assert.equal(current.markdown, "[]");
  assert.equal(current.selection.anchor, 1);
  await page.typeChar("]");
  current = await page.invariant("bracket skip");
  assert.equal(current.markdown, "[]");
  assert.equal(current.selection.anchor, 2);

  await page.setMarkdown("world");
  await page.setSelection(0, 0);
  await page.typeChar("[");
  current = await page.invariant("bracket before word");
  assert.equal(current.markdown, "[world");
  assert.equal(current.selection.anchor, 1);

  await page.setMarkdown("[]");
  await page.setSelection(0, 1);
  await page.pressKey("Backspace", "Backspace", 8);
  current = await page.invariant("pair backspace");
  assert.equal(current.markdown, "");
  assert.equal(current.selection.anchor, 0);

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  for (const char of "don't") await page.typeChar(char);
  current = await page.invariant("apostrophe in word");
  assert.equal(current.markdown, "don't");

  await page.setMarkdown("word");
  await page.setSelection(0, 0, 4);
  await page.typeChar("[");
  current = await page.invariant("bracket wraps selection");
  assert.equal(current.markdown, "[word]");
  assert.equal(current.selection.anchor, 1);
  assert.equal(current.selection.head, 5);
});

scenario("lone list marker waits for whitespace before becoming a list", async (page) => {
  await reset(page);
  for (const marker of ["*", "-"]) {
    await page.setMarkdown(marker);
    await tick(40);
    let current = await page.invariant(`lone marker ${marker}`);
    assert.equal(current.blocks[0].type, "paragraph");
    const listCount = await page.evaluate(
      `document.querySelectorAll(".ne-list-item, .md-list-item, .ne-list").length`,
    );
    assert.equal(listCount, 0);
    await page.setSelection(0, marker.length);
    await page.typeChar(" ");
    current = await page.invariant(`marker space ${marker}`);
    assert.equal(current.markdown, `${marker} `);
    assert.equal(current.blocks[0].type, "listItem");
    const itemCount = await page.evaluate(
      `document.querySelectorAll(".ne-list-item").length`,
    );
    assert.equal(itemCount, 1);
  }
});

export { scenarios };
