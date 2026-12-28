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
    return {
      classes: block.className,
      values: numbers.map((item) => item.getAttribute("data-line-number")),
      lines: block.querySelectorAll(".CodeMirror-line").length,
      pseudo: first ? getComputedStyle(first, "::before").content : "",
      gutterBorder: getComputedStyle(block.querySelector(".CodeMirror-gutters")).borderRight,
    };
  })()`);
  assert.equal(globalInfo.classes.includes("md-fences-with-lineno"), true);
  assert.deepEqual(globalInfo.values, ["1", "2", "3"]);
  assert.equal(globalInfo.lines, 3);
  assert.equal(globalInfo.pseudo.includes("1"), true);
  assert.equal(globalInfo.gutterBorder, "1px solid rgb(221, 221, 221)");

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


export { scenarios };
