import assert from "node:assert/strict";
import { pointerClick, tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

scenario("code fences highlight tokens while preserving source", async (page) => {
  const markdown = "```js\nconst value = \"hi\"; // note\n```";
  await page.setMarkdown(markdown);
  const current = await page.invariant("highlighted code");
  assert.equal(current.blocks[0].type, "code");
  const highlighted = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const keyword = block.querySelector(".cm-keyword");
    const cm = block.querySelector(".CodeMirror");
    return {
      text: block.textContent,
      classes: block.className,
      cmClasses: cm?.className ?? "",
      lines: block.querySelectorAll(".CodeMirror-line").length,
      keyword: keyword?.textContent ?? "",
      keywordClasses: keyword?.className ?? "",
      string: block.querySelector(".cm-string")?.textContent ?? "",
      comment: block.querySelector(".cm-comment")?.textContent ?? "",
    };
  })()`);
  assert.equal(highlighted.text, markdown);
  assert.equal(highlighted.classes.includes("md-fences"), true);
  assert.equal(highlighted.classes.includes("ty-contain-cm"), true);
  assert.equal(highlighted.cmClasses.includes("CodeMirror"), true);
  assert.equal(highlighted.cmClasses.includes("cm-s-inner"), true);
  assert.equal(highlighted.lines, 1);
  assert.equal(highlighted.keyword, "const");
  assert.equal(highlighted.keywordClasses.includes("token"), true);
  assert.equal(highlighted.keywordClasses.includes("cm-keyword"), true);
  assert.equal(highlighted.string, "\"hi\"");
  assert.equal(highlighted.comment, "// note");

  await page.setMarkdown("```c++\nint main() { return 0; }\n```");
  const alias = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    return {
      text: block.textContent,
      tokens: block.querySelectorAll(".cm-keyword, .cm-type, .cm-number").length,
    };
  })()`);
  assert.equal(
    alias.text,
    "```c++\nint main() { return 0; }\n```",
  );
  assert.ok(alias.tokens > 0, "c++ alias highlights tokens");

  await page.setMarkdown(markdown);
  await page.setSelection(0, markdown.indexOf("value"));
  await page.typeChar("X");
  const edited = await page.invariant("edited highlighted code");
  assert.equal(edited.markdown, markdown.replace("value", "Xvalue"));
  assert.equal(edited.dom[0], edited.markdown);
});

scenario("inactive code fences mount real CodeMirror and activate on click", async (page) => {
  const markdown = "```js\nconst x = 1;\n```\n\nafter";
  await page.setMarkdown(markdown);
  await page.setSelection(2, 0);
  await tick(120);
  const preview = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const wrapper = block.querySelector(":scope > .CodeMirror");
    const content = wrapper?.querySelector(".cm-content");
    return {
      wrapperClasses: wrapper?.className ?? "",
      editor: Boolean(wrapper?.querySelector(".cm-editor")),
      lines: block.querySelectorAll(".CodeMirror-line").length,
      keyword: block.querySelector(".cm-keyword")?.textContent ?? "",
      editable: content?.getAttribute("contenteditable") ?? "",
      text: block.textContent,
    };
  })()`);
  assert.equal(preview.editor, true);
  assert.equal(preview.wrapperClasses.includes("CodeMirror-focused"), false);
  assert.equal(preview.lines, 1);
  assert.equal(preview.keyword, "const");
  assert.equal(preview.editable, "false");
  assert.equal(preview.text, "```js\nconst x = 1;\n```");

  const point = await page.evaluate(`(() => {
    const line = document.querySelector(".ne-block.ne-code .CodeMirror-line");
    const rect = line.getBoundingClientRect();
    return { x: rect.left + 18, y: rect.top + rect.height / 2 };
  })()`);
  await pointerClick(page, point);
  await tick(120);
  const active = await page.invariant("inactive code preview clicked");
  assert.equal(active.blocks[0].id, active.selection.blockId);
  const focused = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const wrapper = block.querySelector(":scope > .CodeMirror");
    return {
      blockFocus: block.classList.contains("md-focus"),
      wrapperFocus: wrapper?.classList.contains("CodeMirror-focused") ?? false,
    };
  })()`);
  assert.equal(focused.blockFocus, true);
  assert.equal(focused.wrapperFocus, true);
  await page.typeChar("Z");
  const typed = await page.invariant("preview click typing");
  assert.ok(typed.markdown.includes("Z"));
});

scenario("code fence line numbers work globally and per fence", async (page) => {
  const markdown = "```js\nconst a = 1;\nconst b = 2;\nconst c = 3;\n```";
  await page.setMarkdown(markdown);
  let current = await page.invariant("code without line numbers");
  assert.equal(
    await page.evaluate(`document.querySelectorAll(".CodeMirror-linenumber").length`),
    0,
  );
  await page.evaluate(`window.__kulangsu.editor.setShowLineNumbers(true)`);
  await tick(50);
  current = await page.invariant("code with global line numbers");
  assert.equal(current.dom[0], markdown);
  const globalInfo = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const numbers = Array.from(block.querySelectorAll(".CodeMirror-linenumber"));
    const first = numbers[0];
    const firstLine = block.querySelector(".cm-line");
    const firstBox = firstLine?.getBoundingClientRect();
    const firstRect = first?.getBoundingClientRect();
    const cellRect = first?.parentElement?.getBoundingClientRect();
    return {
      classes: block.className,
      values: numbers.map((item) => item.getAttribute("data-line-number")),
      lines: block.querySelectorAll(".CodeMirror-line").length,
      pseudo: first ? getComputedStyle(first, "::before").content : "",
      gutterBorder: getComputedStyle(block.querySelector(".CodeMirror-gutters")).borderRight,
      numberAlign: first ? getComputedStyle(first).textAlign : "",
      numberWidth: firstRect?.width ?? 0,
      cellWidth: cellRect?.width ?? 0,
      lineTop: firstBox?.top ?? 0,
      numberTop: firstRect?.top ?? 0,
      lineHeight: firstBox?.height ?? 0,
      numberHeight: firstRect?.height ?? 0,
    };
  })()`);
  assert.equal(globalInfo.classes.includes("md-fences-with-lineno"), true);
  assert.deepEqual(globalInfo.values, ["1", "2", "3"]);
  assert.equal(globalInfo.lines, 3);
  assert.equal(globalInfo.pseudo.includes("1"), true);
  assert.equal(globalInfo.gutterBorder, "1px solid rgb(221, 221, 221)");
  assert.equal(globalInfo.numberAlign, "right");
  assert.ok(globalInfo.numberWidth > 0);
  assert.ok(
    Math.abs(globalInfo.numberWidth - globalInfo.cellWidth) < 0.5,
    `line number must fill gutter cell: ${JSON.stringify(globalInfo)}`,
  );
  assert.ok(
    Math.abs(globalInfo.lineTop - globalInfo.numberTop) < 0.5 &&
      Math.abs(globalInfo.lineHeight - globalInfo.numberHeight) < 0.5,
    `line number must match code line box: ${JSON.stringify(globalInfo)}`,
  );

  await page.evaluate(`window.__kulangsu.editor.setShowLineNumbers(false)`);
  await tick(50);
  const offInfo = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    return {
      classes: block.className,
      numbers: block.querySelectorAll(".CodeMirror-linenumber").length,
    };
  })()`);
  assert.equal(offInfo.classes.includes("md-fences-with-lineno"), false);
  assert.equal(offInfo.numbers, 0);

  const perFence =
    "```ts {.numberLines startFrom=\"10\"}\nlet a = 1;\nlet b = 2;\n```";
  await page.setMarkdown(perFence);
  current = await page.invariant("per-fence line numbers");
  assert.equal(current.dom[0], perFence);
  const attrInfo = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    return {
      classes: block.className,
      values: Array.from(block.querySelectorAll(".CodeMirror-linenumber")).map(
        (item) => item.getAttribute("data-line-number"),
      ),
    };
  })()`);
  assert.equal(attrInfo.classes.includes("md-fences-with-lineno"), true);
  assert.deepEqual(attrInfo.values, ["10", "11"]);
});

scenario("code fence editing shows focus class and language pill", async (page) => {
  const markdown = "```ts\nconst x = 1;\n```\n\nafter";
  await page.setMarkdown(markdown);
  await page.setSelection(0, markdown.indexOf("x"));
  const current = await page.invariant("editing code fence");
  assert.equal(current.selection.blockId, current.blocks[0].id);
  const editing = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const tooltip = block.querySelector(".ne-code-tooltip");
    const label = tooltip?.querySelector(".ty-cm-lang-input");
    const line = block.querySelector(".CodeMirror-line");
    return {
      classes: block.className,
      cmClasses: block.querySelector(".CodeMirror")?.className ?? "",
      tooltip: Boolean(tooltip),
      labelTag: label?.tagName ?? "",
      labelValue: label instanceof HTMLInputElement ? label.value : "",
      placeholder: label instanceof HTMLInputElement ? label.placeholder : "",
      tooltipText: tooltip?.textContent ?? "",
      tooltipBelow: tooltip ? tooltip.getBoundingClientRect().top >= block.getBoundingClientRect().bottom : false,
      linePadding: line ? getComputedStyle(line).padding : "",
      blockText: block.textContent,
    };
  })()`);
  assert.equal(editing.classes.includes("md-focus"), true);
  assert.equal(editing.cmClasses.includes("CodeMirror-focused"), true);
  assert.equal(editing.tooltip, true);
  assert.equal(editing.labelTag, "INPUT");
  assert.equal(editing.labelValue, "ts");
  assert.equal(editing.placeholder, "Code language");
  assert.equal(editing.tooltipText, "");
  assert.equal(editing.tooltipBelow, true);
  assert.equal(editing.linePadding, "0px 4px");
  assert.equal(editing.blockText, "```ts\nconst x = 1;\n```");

  await page.setSelection(2, 0);
  const outside = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    return {
      classes: block.className,
      tooltip: Boolean(block.querySelector(".ne-code-tooltip")),
    };
  })()`);
  assert.equal(outside.classes.includes("md-focus"), false);
  assert.equal(outside.tooltip, false);
});

scenario("editing the code language pill updates the fence language", async (page) => {
  const markdown = "```ts {.numberLines}\nconst x = 1;\n```\n\nafter";
  await page.setMarkdown(markdown);
  await page.setSelection(0, markdown.indexOf("x"));
  const inputPoint = await page.evaluate(`(() => {
    const input = document.querySelector(".ty-cm-lang-input");
    const rect = input.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  await pointerClick(page, inputPoint);
  const focused = await page.evaluate(`(() => {
    const input = document.querySelector(".ty-cm-lang-input");
    const style = getComputedStyle(input);
    return {
      tag: document.activeElement?.tagName ?? "",
      cls: document.activeElement?.className ?? "",
      borderColor: style.borderColor,
      borderStyle: style.borderStyle,
      outline: style.outlineStyle,
      background: style.backgroundColor,
      textAlign: style.textAlign,
      width: style.width,
      blockText: document.querySelector(".ne-block.ne-code").textContent,
    };
  })()`);
  assert.equal(focused.tag, "INPUT");
  assert.equal(focused.cls.includes("ty-cm-lang-input"), true);
  assert.equal(focused.borderColor, "rgb(66, 139, 202)");
  assert.equal(focused.borderStyle, "solid");
  assert.equal(focused.outline, "none");
  assert.equal(focused.background, "rgba(0, 0, 0, 0)");
  assert.equal(focused.textAlign, "center");
  assert.equal(focused.width, "140px");
  assert.equal(focused.blockText, "```ts {.numberLines}\nconst x = 1;\n```");

  await page.evaluate(`document.querySelector(".ty-cm-lang-input").select()`);
  for (const char of "java") await page.typeChar(char);
  let current = await page.invariant("language input typing");
  assert.equal(
    await page.evaluate(`document.querySelector(".ty-cm-lang-input").value`),
    "java",
  );
  assert.equal(current.markdown, markdown);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("language committed on enter");
  assert.equal(
    current.markdown,
    "```java {.numberLines}\nconst x = 1;\n```\n\nafter",
  );
  assert.equal(
    await page.evaluate(`document.querySelector(".ty-cm-lang-input").value`),
    "java",
  );
  assert.equal(
    await page.evaluate(
      `document.querySelector(".ne-block.ne-code").classList.contains("md-fences-with-lineno")`,
    ),
    true,
  );

  await page.evaluate(`document.querySelector(".ty-cm-lang-input").select()`);
  for (const char of "py") await page.typeChar(char);
  await page.pressKey("Escape", "Escape", 27);
  current = await page.invariant("language suggestions hidden");
  assert.equal(
    current.markdown,
    "```java {.numberLines}\nconst x = 1;\n```\n\nafter",
  );
  assert.equal(
    await page.evaluate(
      `document.querySelector("#ne-auto-suggest")?.classList.contains("ty-show") ?? false`,
    ),
    false,
  );
  assert.equal(
    await page.evaluate(`document.querySelector(".ty-cm-lang-input").value`),
    "py",
  );
  await page.pressKey("Escape", "Escape", 27);
  await tick(60);
  assert.equal(
    await page.evaluate(`document.querySelector(".ty-cm-lang-input").value`),
    "java",
  );
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("language commit undo");
  assert.equal(current.markdown, markdown);
});

scenario("language pill input shows completions below it", async (page) => {
  const markdown = "```ts {.numberLines}\nconst x = 1;\n```\n\nafter";
  await page.setMarkdown(markdown);
  await page.setSelection(0, markdown.indexOf("x"));
  const point = await page.evaluate(`(() => {
    const rect = document.querySelector(".ty-cm-lang-input").getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  await pointerClick(page, point);
  await page.evaluate(`document.querySelector(".ty-cm-lang-input").select()`);
  for (const char of "ja") await page.typeChar(char);
  await tick(80);
  let current = await page.invariant("language input typed");
  assert.equal(current.markdown, markdown);
  const suggestion = await page.evaluate(`(() => {
    const box = document.querySelector("#ne-auto-suggest");
    const input = document.querySelector(".ty-cm-lang-input");
    const br = box.getBoundingClientRect();
    const ir = input.getBoundingClientRect();
    return {
      shown: box.classList.contains("ty-show"),
      items: Array.from(box.querySelectorAll("li")).map((li) => li.textContent),
      box: { x: br.x, y: br.y, w: br.width, h: br.height },
      input: { x: ir.x, y: ir.y, w: ir.width, h: ir.height },
      activeCount: box.querySelectorAll("li.active").length,
    };
  })()`);
  assert.equal(suggestion.shown, true);
  assert.deepEqual(suggestion.items, ["jade", "java", "javascript"]);
  assert.ok(suggestion.box.y >= suggestion.input.y + suggestion.input.h);
  assert.equal(Math.round(suggestion.box.x), Math.round(suggestion.input.x));
  assert.ok(suggestion.box.w >= suggestion.input.w);
  assert.equal(suggestion.activeCount, 0);

  await page.pressKey("ArrowDown", "ArrowDown", 40);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("language completion picked");
  assert.equal(
    current.markdown,
    "```jade {.numberLines}\nconst x = 1;\n```\n\nafter",
  );
  const picked = await page.evaluate(`(() => {
    const input = document.querySelector(".ty-cm-lang-input");
    const box = document.querySelector("#ne-auto-suggest");
    return {
      activeTag: document.activeElement?.tagName ?? "",
      activeClass: document.activeElement?.className ?? "",
      value: input?.value ?? "",
      start: input?.selectionStart ?? -1,
      end: input?.selectionEnd ?? -1,
      shown: box?.classList.contains("ty-show") ?? false,
      linenos: document.querySelector(".ne-block.ne-code")?.classList.contains("md-fences-with-lineno"),
    };
  })()`);
  assert.equal(picked.activeTag, "INPUT");
  assert.equal(picked.activeClass.includes("ty-cm-lang-input"), true);
  assert.equal(picked.value, "jade");
  assert.equal(picked.start, 0);
  assert.equal(picked.end, 4);
  assert.equal(picked.shown, false);
  assert.equal(picked.linenos, true);

  await page.pressKey("Enter", "Enter", 13);
  const exited = await page.evaluate(`(() => {
    const active = document.activeElement;
    return active ? active.id + "." + active.className : "";
  })()`);
  assert.equal(
    exited.includes("write") ||
      await page.evaluate(
        `Boolean(document.querySelector("#write")?.contains(document.activeElement))`,
      ),
    true,
  );
  current = await page.invariant("language completion exit");
  assert.equal(
    current.markdown,
    "```jade {.numberLines}\nconst x = 1;\n```\n\nafter",
  );
});

scenario("typing a fence header shows the code language picker", async (page) => {
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick();
  for (const char of "```") await page.typeChar(char);
  let current = await page.state();
  assert.equal(current.markdown, "```");
  let picker = await page.evaluate(`(() => ({
    shown: document.querySelector("#ne-auto-suggest")?.classList.contains("ty-show") ?? false,
    marker: document.querySelector(".md-blockmeta")?.textContent ?? "",
    lang: document.querySelector(".md-lang")?.textContent ?? "",
  }))()`);
  assert.equal(picker.shown, false);
  assert.equal(picker.marker, "```");

  for (const char of "ja") await page.typeChar(char);
  current = await page.invariant("typed fence header");
  assert.equal(current.markdown, "```ja");
  assert.equal(current.blocks[0].type, "code");
  picker = await page.evaluate(`(() => {
    const box = document.querySelector("#ne-auto-suggest");
    const rect = box?.getBoundingClientRect();
    return {
      shown: box?.classList.contains("ty-show") ?? false,
      items: Array.from(box?.querySelectorAll("li[data-content]") ?? []).map(
        (item) => item.getAttribute("data-content"),
      ),
      marker: document.querySelector(".md-blockmeta")?.textContent ?? "",
      lang: document.querySelector(".md-lang")?.textContent ?? "",
      position: box ? getComputedStyle(box).position : "",
      rect: rect ? { w: rect.width, h: rect.height } : null,
      iconBgs: Array.from(box?.querySelectorAll(".ne-lang-icon") ?? []).map(
        (icon) => (icon instanceof HTMLElement ? icon.style.backgroundImage : ""),
      ),
    };
  })()`);
  assert.equal(picker.shown, true);
  assert.deepEqual(picker.items, ["jade", "java", "javascript"]);
  assert.equal(picker.marker, "```");
  assert.equal(picker.lang, "ja");
  assert.equal(picker.position, "fixed");
  assert.ok(picker.rect && picker.rect.w >= 160);
  assert.equal(picker.iconBgs.length, 3);
  assert.equal(
    picker.iconBgs.every((bg) => bg.includes("data:image/svg+xml")),
    true,
  );
  assert.equal(new Set(picker.iconBgs).size, 3);

  await page.pressKey("ArrowDown", "ArrowDown", 40);
  await page.pressKey("ArrowDown", "ArrowDown", 40);
  const active = await page.evaluate(
    `document.querySelector("#ne-auto-suggest li.active")?.getAttribute("data-content") ?? ""`,
  );
  assert.equal(active, "java");
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("picked fence language");
  assert.equal(current.markdown, "```java\n```\n");
  assert.equal(current.blocks[0].type, "code");
  assert.equal(current.selection.blockId, current.blocks[0].id);
  assert.equal(current.selection.anchor, 8);
  assert.equal(
    await page.evaluate(`document.querySelector("#ne-auto-suggest")?.classList.contains("ty-show") ?? false`),
    false,
  );

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  for (const char of "```ja") await page.typeChar(char);
  await page.pressKey("Escape", "Escape", 27);
  current = await page.invariant("escape keeps header");
  assert.equal(current.markdown, "```ja");
  assert.equal(
    await page.evaluate(`document.querySelector("#ne-auto-suggest")?.classList.contains("ty-show") ?? false`),
    false,
  );
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("enter commits typed language");
  assert.equal(current.markdown, "```ja\n```\n");

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  for (const char of "```py") await page.typeChar(char);
  await page.evaluate(`document.querySelectorAll("#ne-auto-suggest li")[1]?.click()`);
  await tick(60);
  current = await page.invariant("clicked fence language");
  assert.equal(current.markdown, "```python\n```\n");

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  for (const char of "```ma") await page.typeChar(char);
  await tick(60);
  const fallback = await page.evaluate(`(() => {
    const item = Array.from(document.querySelectorAll("#ne-auto-suggest li")).find(
      (node) => node.getAttribute("data-content") === "makefile",
    );
    const icon = item?.querySelector(".ne-lang-icon");
    const bg = icon instanceof HTMLElement ? icon.style.backgroundImage : "";
    const marker = "data:image/svg+xml,";
    const pos = bg.indexOf(marker);
    const decoded = pos >= 0 ? decodeURIComponent(bg.slice(pos + marker.length)) : "";
    return {
      found: Boolean(item),
      hasSvg: pos >= 0,
      hasRect: decoded.includes("<rect"),
      hasInitial: decoded.includes(">M</text>"),
      fixedColor: decoded.includes("#8b949e"),
      text: icon?.textContent ?? "",
    };
  })()`);
  assert.equal(fallback.found, true);
  assert.equal(fallback.hasSvg, true);
  assert.equal(fallback.hasRect, true);
  assert.equal(fallback.hasInitial, true);
  assert.equal(fallback.fixedColor, true);
  assert.equal(fallback.text, "");
});

scenario("code editor pairs brackets and smart-enters like Typora", async (page) => {
  await page.setMarkdown("```js\n\n```");
  await page.setSelection(0, 6);
  await page.typeChar("(");
  let current = await page.invariant("auto pair open paren");
  assert.equal(current.markdown, "```js\n()\n```");
  assert.equal(current.selection.anchor, 7);
  await page.typeChar(")");
  current = await page.invariant("skip paired close paren");
  assert.equal(current.markdown, "```js\n()\n```");
  assert.equal(current.selection.anchor, 8);

  await page.setMarkdown("```js\n\n```");
  await page.setSelection(0, 6);
  await page.typeChar("{");
  current = await page.invariant("auto pair braces");
  assert.equal(current.markdown, "```js\n{}\n```");
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("smart enter inside braces");
  assert.equal(current.markdown, "```js\n{\n\t\n}\n```");
  assert.equal(current.selection.anchor, 9);

  await page.setMarkdown("```js\n\n```");
  await page.setSelection(0, 6);
  await page.typeChar("\"");
  current = await page.invariant("auto pair quotes");
  assert.equal(current.markdown, "```js\n\"\"\n```");
  assert.equal(current.selection.anchor, 7);

  await page.setMarkdown("```js\nif (x) {\n```");
  await page.setSelection(0, 14);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("smart enter indent");
  assert.equal(current.markdown, "```js\nif (x) {\n\t\n```");
});

scenario("html code fences complete tags like Typora", async (page) => {
  await page.setMarkdown("```html\n\n```");
  await page.setSelection(0, 8);
  for (const char of "<span>") await page.typeChar(char);
  let current = await page.invariant("inline html tag completion");
  assert.equal(current.markdown, "```html\n<span></span>\n```");
  assert.equal(current.selection.anchor, 14);

  await page.setMarkdown("```html\n\n```");
  await page.setSelection(0, 8);
  for (const char of "<div>") await page.typeChar(char);
  current = await page.invariant("block html tag completion");
  assert.equal(current.markdown, "```html\n<div>\n\t\n</div>\n```");
  assert.equal(current.selection.anchor, 15);

  await page.setMarkdown("```html\n\n```");
  await page.setSelection(0, 8);
  for (const char of "<img/") await page.typeChar(char);
  current = await page.invariant("void html self close");
  assert.equal(current.markdown, "```html\n<img/>\n```");
  assert.equal(current.selection.anchor, 14);
});

scenario("code caret follows typing and arrow keys", async (page) => {
  await page.setMarkdown("```c\n```");
  await page.setSelection(0, 4);
  await tick(80);
  const caretLeft = () => page.evaluate(
    `Number.parseFloat(document.querySelector(".ne-code .ne-code-caret")?.style.left ?? "0")`,
  );
  const start = await caretLeft();
  for (const char of "xy(z=1)") await page.typeChar(char);
  await tick(80);
  const typed = await caretLeft();
  assert.ok(typed > start + 20, `code caret did not follow typing: ${start} -> ${typed}`);
  await page.pressKey("ArrowLeft", "ArrowLeft", 37);
  await tick(80);
  const moved = await caretLeft();
  assert.ok(moved < typed - 2, `code caret did not follow ArrowLeft: ${typed} -> ${moved}`);
  await page.pressKey("Home", "Home", 36);
  await tick(80);
  const home = await caretLeft();
  assert.ok(home < moved - 10, `code caret did not follow Home: ${moved} -> ${home}`);
});

scenario("math block arrows stay inside while editing", async (page) => {
  const markdown = "before\n\n$$\nx+y\n$$\n\nafter";
  await page.setMarkdown(markdown);
  const paragraph = await page.evaluate(`(() => {
    const blocks = document.querySelectorAll(".ne-block.ne-paragraph");
    const rect = blocks[blocks.length - 1].getBoundingClientRect();
    return { x: rect.x + 10, y: rect.y + rect.height / 2 };
  })()`);
  await pointerClick(page, paragraph);
  await tick(80);
  const preview = await page.evaluate(`(() => {
    const rect = document.querySelector(".ne-block.ne-math .ne-math-host").getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  await pointerClick(page, preview);
  await tick(80);
  const editor = () => page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-math");
    return {
      selection: window.__kulangsu.editor.getSelection(),
      editing: block?.classList.contains("md-rawblock-on-edit") ?? false,
      mathId: block?.getAttribute("data-block-id") ?? "",
    };
  })()`);
  let state = await editor();
  assert.equal(state.editing, true);
  assert.equal(state.selection.blockId, state.mathId);
  assert.equal(state.selection.anchor, 3);
  for (const [key, code] of [
    ["ArrowUp", 38], ["ArrowDown", 40], ["ArrowLeft", 37],
  ]) {
    await page.pressKey(key, key, code);
    await tick(60);
    state = await editor();
    assert.equal(state.editing, true, `math exited on ${key}`);
    assert.equal(state.selection.blockId, state.mathId, `math switched block on ${key}`);
    assert.equal(state.selection.anchor, 3, `math caret moved out on ${key}`);
  }
  await page.typeChar("z");
  await tick(60);
  state = await editor();
  assert.equal(await page.evaluate(`window.__kulangsu.editor.getMarkdown()`), markdown.replace("x+y", "zx+y"));
  for (const [key, code] of [
    ["ArrowRight", 39], ["ArrowRight", 39], ["ArrowRight", 39],
    ["ArrowRight", 39], ["ArrowRight", 39], ["ArrowRight", 39],
  ]) {
    await page.pressKey(key, key, code);
    await tick(60);
    state = await editor();
    assert.equal(state.editing, true, `math exited on repeated ${key}`);
    assert.equal(state.selection.blockId, state.mathId);
  }
  assert.equal(state.selection.anchor, 7);
});

scenario("math fence arrows stay inside while editing", async (page) => {
  const markdown = "before\n\n```math\nx+y\n```\n\nafter";
  await page.setMarkdown(markdown);
  await page.setSelection(2, 9);
  await tick(80);
  for (const [key, code] of [
    ["ArrowUp", 38], ["ArrowDown", 40], ["ArrowLeft", 37],
  ]) {
    await page.pressKey(key, key, code);
    await tick(60);
  }
  let state = await page.state();
  assert.equal(state.selection.blockId, state.blocks[2].id);
  assert.equal(state.selection.anchor, 8);
  assert.equal(
    await page.evaluate(`document.querySelector(".ne-block.ne-code")?.classList.contains("md-focus")`),
    true,
  );
  for (let i = 0; i < 5; i += 1) {
    await page.pressKey("ArrowRight", "ArrowRight", 39);
    await tick(60);
  }
  state = await page.state();
  assert.equal(state.selection.blockId, state.blocks[2].id);
  assert.equal(state.selection.anchor, 11);
});

scenario("enter after a block keeps adjacent code blocks", async (page) => {
  await page.setMarkdown("# 你好\n```\n```");
  await page.setSelection(0, 4);
  await page.pressKey("Enter", "Enter", 13);
  let current = await page.invariant("heading enter before code");
  assert.equal(current.markdown, "# 你好\n\n```\n```");
  assert.deepEqual(current.blocks.map((block) => block.type), [
    "heading", "paragraph", "code",
  ]);

  await page.setMarkdown("# a\nafter");
  await page.setSelection(0, 3);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("heading enter before paragraph");
  assert.equal(current.markdown, "# a\n\nafter");

  await page.setMarkdown("- a\n- b");
  await page.setSelection(0, 3);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("list enter before next item");
  assert.equal(current.markdown, "- a\n- \n- b");
});

scenario("enter on empty last code line exits the code block", async (page) => {
  await page.setMarkdown("```js\n```");
  await page.setSelection(0, 6);
  await tick(120);
  const before = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const line = block.querySelector(".cm-line");
    const caret = block.querySelector(".ne-code-caret");
    const lineRect = line.getBoundingClientRect();
    const caretRect = caret?.getBoundingClientRect();
    const fontSize = Number.parseFloat(getComputedStyle(line).fontSize);
    return {
      blockHeight: block.getBoundingClientRect().height,
      lineHeight: lineRect.height,
      lineTop: lineRect.top,
      fontSize,
      caretVisible: Boolean(caret?.classList.contains("ne-code-caret-visible")),
      caretHeight: caretRect?.height ?? 0,
      caretTop: caretRect?.top ?? 0,
    };
  })()`);
  assert.equal(before.caretVisible, true);
  const expectedHeight = Math.min(before.lineHeight, before.fontSize * 1.25);
  assert.ok(Math.abs(before.caretHeight - expectedHeight) < 0.6);
  assert.ok(
    Math.abs(before.caretTop - (before.lineTop + (before.lineHeight - before.caretHeight) / 2)) < 0.6,
  );
  await page.pressKey("Enter", "Enter", 13);
  let current = await page.invariant("empty code exit");
  assert.equal(current.markdown, "```js\n```\n");
  assert.deepEqual(current.blocks.map((block) => block.type), ["code", "paragraph"]);
  assert.equal(current.selection.blockId, current.blocks[1].id);
  assert.equal(current.selection.anchor, 0);
  await tick(80);
  const afterHeight = await page.evaluate(
    `document.querySelector(".ne-block.ne-code").getBoundingClientRect().height`,
  );
  assert.ok(
    Math.abs(afterHeight - before.blockHeight) < 0.6,
    `code block height changed: ${before.blockHeight} -> ${afterHeight}`,
  );
});

scenario("theme image rules cannot inflate code line height", async (page) => {
  const markdown = "```c\n#include <stdio.h>\nint main()\n{\n}\n```";
  await page.evaluate(`(() => {
    const style = document.createElement("style");
    style.id = "probe-theme-img";
    style.textContent = "img { display: block; margin: 1.6rem auto; max-width: 100%; }";
    document.head.append(style);
    const write = document.querySelector("#write");
    write.style.fontSize = "20px";
    return true;
  })()`);
  await page.setMarkdown(markdown);
  await page.evaluate(`window.__kulangsu.editor.setShowLineNumbers(true)`);
  await page.setSelection(0, markdown.indexOf("stdio"));
  await tick(80);
  const metrics = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const line = block.querySelector(".cm-line");
    const number = block.querySelector(".CodeMirror-linenumber");
    const buffer = block.querySelector(".cm-widgetBuffer");
    return {
      lineHeight: line?.getBoundingClientRect().height ?? 0,
      lineTop: line?.getBoundingClientRect().top ?? 0,
      numberHeight: number?.getBoundingClientRect().height ?? 0,
      numberTop: number?.getBoundingClientRect().top ?? 0,
      bufferMargin: buffer ? getComputedStyle(buffer).margin : "",
      codeFontSize: getComputedStyle(block).fontSize,
    };
  })()`);
  await page.evaluate(`(() => {
    document.querySelector("#probe-theme-img")?.remove();
    document.querySelector("#write").style.fontSize = "";
    window.__kulangsu.editor.setShowLineNumbers(false);
    return true;
  })()`);
  assert.ok(metrics.lineHeight < 35, `line height too tall: ${metrics.lineHeight}`);
  assert.ok(
    Math.abs(metrics.lineHeight - metrics.numberHeight) < 0.5,
    `line and number heights differ: ${JSON.stringify(metrics)}`,
  );
  assert.ok(
    Math.abs(metrics.lineTop - metrics.numberTop) < 0.5,
    `line and number tops differ: ${JSON.stringify(metrics)}`,
  );
  assert.equal(metrics.bufferMargin, "0px");
  assert.equal(metrics.codeFontSize, "18px");
});

scenario("backspace out of a pending fence header restores a paragraph", async (page) => {
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick();
  for (const char of "```") await page.typeChar(char);
  let current = await page.state();
  assert.equal(current.markdown, "```");
  assert.equal(current.blocks[0].type, "code");
  await page.pressKey("Backspace", "Backspace", 8);
  await tick(80);
  current = await page.invariant("first fence backspace");
  assert.equal(current.markdown, "``");
  assert.equal(current.blocks[0].type, "paragraph");
  assert.equal(
    await page.evaluate(`document.querySelector(".ne-block.ne-code") === null`),
    true,
  );
  await page.pressKey("Backspace", "Backspace", 8);
  await tick(80);
  current = await page.invariant("second fence backspace");
  assert.equal(current.markdown, "`");
  assert.equal(current.blocks[0].type, "paragraph");
  await page.pressKey("Backspace", "Backspace", 8);
  await tick(80);
  current = await page.invariant("third fence backspace");
  assert.equal(current.markdown, "");
  assert.equal(current.blocks[0].type, "paragraph");
});

scenario("editor destroy restores host root attributes", async (page) => {
  const result = await page.evaluate(`(() => {
    const host = document.createElement("div");
    host.id = "previous-id";
    host.setAttribute("contenteditable", "false");
    host.setAttribute("data-focus-scope", "paragraph");
    host.className = "editor-mount extra-class";
    document.body.append(host);
    const editor = window.__kulangsu.createEditor({
      root: host,
      initialMarkdown: "# hi",
    });
    const during = {
      id: host.id,
      contenteditable: host.getAttribute("contenteditable"),
      classes: host.className,
      spellcheck: host.getAttribute("spellcheck"),
    };
    editor.destroy();
    const after = {
      id: host.getAttribute("id"),
      contenteditable: host.getAttribute("contenteditable"),
      focusScope: host.getAttribute("data-focus-scope"),
      classes: host.className,
      spellcheck: host.getAttribute("spellcheck"),
      children: host.childElementCount,
    };
    host.remove();
    return { during, after };
  })()`);
  assert.equal(result.during.id, "write");
  assert.equal(result.during.contenteditable, "true");
  assert.equal(result.during.classes.includes("ne-editor"), true);
  assert.equal(result.after.id, "previous-id");
  assert.equal(result.after.contenteditable, "false");
  assert.equal(result.after.focusScope, "paragraph");
  assert.equal(result.after.classes.trim(), "editor-mount extra-class");
  assert.equal(result.after.spellcheck, null);
  assert.equal(result.after.children, 0);
});


export { scenarios };
