import assert from "node:assert/strict";
import { pointerClick, tick } from "./harness.mjs";
export const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });
scenario("loads demo and preserves DOM source for all block kinds", async (page) => {
  const ready = await page.evaluate(`Boolean(window.__kulangsu && window.__kulangsu.editor)`);
  assert.equal(ready, true, "editor handle missing");
  const markdown = [
    "# Heading **bold**",
    "",
    "> quote with *em* and `code`",
    "- item one",
    "- [x] task",
    "1. ordered",
    "---",
    "```js",
    "const x = 1;",
    "```",
    "$$",
    "x^2",
    "$$",
    "[link](https://e.test) and ![alt](img.png)",
    "![]()",
    "---",
    "title: demo",
    "---",
  ].join("\n");
  await page.setMarkdown(markdown);
  const current = await page.invariant("complex markdown");
  assert.equal(current.markdown, markdown);
});
scenario("selection offsets survive hidden markers and expand tokens", async (page) => {
  await page.setMarkdown("Hello **world** today");
  await page.setSelection(0, 8);
  let current = await page.state();
  assert.equal(current.selection.anchor, 8);
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, "**world**");
  await page.setSelection(0, 0);
  current = await page.state();
  assert.equal(current.selection.anchor, 0);
  assert.equal(current.expanded.length, 0);
  await page.setSelection(0, 15);
  current = await page.state();
  assert.equal(current.selection.anchor, 15);
  assert.equal(current.expanded.length, 1);
  await page.setMarkdown("**world**");
  await page.setSelection(0, 0);
  current = await page.state();
  assert.equal(current.selection.anchor, 0, "start of leading token");
  assert.equal(current.expanded.length, 1);
  await page.setSelection(0, 9);
  current = await page.state();
  assert.equal(current.selection.anchor, 9, "end of leading token");
  assert.equal(current.expanded.length, 1);
});
scenario("typing and undo/redo keep source invariant", async (page) => {
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick();
  await page.typeText("hello");
  let current = await page.invariant("typed hello");
  assert.equal(current.markdown, "hello");
  assert.equal(current.selection.anchor, 5);
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("undo");
  assert.equal(current.markdown, "");
  await page.pressKey("y", "KeyY", 89, 2);
  current = await page.invariant("redo");
  assert.equal(current.markdown, "hello");
});
scenario("auto-pair and closing skip work through keydown", async (page) => {
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick();
  await page.typeChar("(");
  let current = await page.invariant("auto pair");
  assert.equal(current.markdown, "()");
  assert.equal(current.selection.anchor, 1);
  await page.typeText("a");
  current = await page.invariant("type inside pair");
  assert.equal(current.markdown, "(a)");
  assert.equal(current.selection.anchor, 2);
  await page.typeChar(")");
  current = await page.invariant("closing skip");
  assert.equal(current.markdown, "(a)");
  assert.equal(current.selection.anchor, 3);
});
scenario("empty image shows V1 buttons and inline source editing", async (page) => {
  await page.setMarkdown("![]()");
  let current = await page.invariant("empty image");
  const buttons = await page.evaluate(`(() => {
    const input = document.querySelector(".ne-image-input");
    const pick = document.querySelector(".ne-image-pick");
    return {
      input: input?.getAttribute("data-label") ?? null,
      pick: Boolean(pick),
      preview: Boolean(document.querySelector(".ne-image-preview")),
      deleteButton: Boolean(document.querySelector(".ne-media-delete")),
      buttonText: document.querySelector(".ne-image-actions")?.textContent ?? "",
    };
  })()`);
  assert.equal(buttons.input, "Enter image path");
  assert.equal(buttons.pick, true);
  assert.equal(buttons.preview, false);
  assert.equal(buttons.deleteButton, false);
  assert.equal(buttons.buttonText, "");
  await page.click(".ne-image-input");
  current = await page.state();
  assert.equal(current.selection.anchor, 4);
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, "![]()");
  await page.typeText("img.png");
  current = await page.invariant("image path typed");
  assert.equal(current.markdown, "![](img.png)");
  await page.setSelection(0, 12);
  current = await page.invariant("image rendered");
  assert.equal(current.expanded.length, 0);
  const rendered = await page.evaluate(
    `document.querySelector(".ne-image-preview")?.getAttribute("src") ?? ""`,
  );
  assert.equal(rendered, "img.png");
});
scenario("picker replaces empty image and selects alt text", async (page) => {
  await page.setMarkdown("![]()");
  await page.evaluate(
    `window.__kulangsuPickImage = async () => ({ src: "pics/cat.png" });`,
  );
  await page.click(".ne-image-pick");
  await page.evaluate(`new Promise((done) => setTimeout(done, 60))`);
  const current = await page.invariant("picked image");
  assert.equal(current.markdown, "![cat](pics/cat.png)");
  assert.equal(current.selection.anchor, 2);
  assert.equal(current.selection.head, 5);
  assert.equal(current.expanded.length, 1);
  await page.setSelection(0, 20);
  const preview = await page.evaluate(
    `document.querySelector(".ne-image-preview")?.getAttribute("alt") ?? ""`,
  );
  assert.equal(preview, "cat");
});
scenario("link click reveals source and leading ! becomes image", async (page) => {
  await page.setMarkdown("[label](https://e.test) tail");
  await page.click("a.ne-anchor");
  let current = await page.state();
  assert.equal(current.selection.anchor, 1);
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, "[label](https://e.test)");
  await page.setSelection(0, 0);
  current = await page.state();
  assert.equal(current.selection.anchor, 0, "caret at link block start");
  await page.typeChar("!");
  current = await page.invariant("bang image");
  assert.equal(current.markdown, "![label](https://e.test) tail");
  await page.setSelection(0, 29);
  current = await page.invariant("image after bang");
  assert.equal(current.expanded.length, 0);
  const preview = await page.evaluate(
    `document.querySelector(".ne-image-preview")?.getAttribute("src") ?? ""`,
  );
  assert.equal(preview, "https://e.test");
});
scenario("enter builds paragraphs, lists, quotes and headings", async (page) => {
  await page.setMarkdown("hello");
  await page.setSelection(0, 5);
  await page.pressKey("Enter", "Enter", 13);
  let current = await page.invariant("paragraph enter");
  assert.equal(current.markdown, "hello\n\n");
  assert.equal(current.blocks.length, 3);
  await page.typeText("next");
  current = await page.invariant("type next");
  assert.equal(current.markdown, "hello\n\nnext");
  await page.setSelection(2, 0);
  await page.pressKey("Backspace", "Backspace", 8);
  current = await page.invariant("backspace separator");
  assert.equal(current.markdown, "hello\nnext");

  await page.setMarkdown("# heading");
  await page.setSelection(0, 2);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("heading enter");
  assert.equal(current.markdown, "# \nheading");

  await page.setMarkdown("- item");
  await page.setSelection(0, 6);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("list enter");
  assert.equal(current.markdown, "- item\n- ");
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("empty list exit");
  assert.equal(current.markdown, "- item\n");

  await page.setMarkdown("> quote");
  await page.setSelection(0, 4);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("quote enter");
  assert.equal(current.markdown, "> qu\n> ote");
});

scenario("backspace removes heading marker and tab indents lists", async (page) => {
  await page.setMarkdown("# heading");
  await page.setSelection(0, 2);
  await page.pressKey("Backspace", "Backspace", 8);
  let current = await page.invariant("heading backspace");
  assert.equal(current.markdown, "heading");

  await page.setMarkdown("- item");
  await page.setSelection(0, 2);
  await page.pressKey("Tab", "Tab", 9);
  current = await page.invariant("indent");
  assert.equal(current.markdown, "  - item");
  assert.equal(current.selection.anchor, 4);
  await page.pressKey("Tab", "Tab", 9, 8);
  current = await page.invariant("outdent");
  assert.equal(current.markdown, "- item");
  assert.equal(current.selection.anchor, 2);
});

scenario("paste replaces selection with multiline blocks and undoes", async (page) => {
  await page.setMarkdown("before after");
  await page.setSelection(0, 7, 12);
  const dispatched = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const data = new DataTransfer();
    data.setData("text/plain", "x\\n\\ny");
    const event = new ClipboardEvent("paste", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    block.dispatchEvent(event);
    return event.defaultPrevented;
  })()`);
  assert.equal(dispatched, true);
  let current = await page.invariant("paste");
  assert.equal(current.markdown, "before x\n\ny");
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("paste undo");
  assert.equal(current.markdown, "before after");
});

scenario("typing markdown syntax builds headings and inline tokens", async (page) => {
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick();
  for (const char of "# title") await page.typeChar(char);
  let current = await page.invariant("typed heading");
  assert.equal(current.markdown, "# title");
  assert.equal(current.blocks[0].type, "paragraph");
  assert.equal(current.selection.anchor, 7);
  const pending = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    return {
      pending: block.classList.contains("ne-heading-pending"),
      level: block.getAttribute("data-heading-level"),
      prefix: getComputedStyle(block.querySelector(".ne-heading-prefix")).display,
      size: parseFloat(getComputedStyle(block).fontSize),
      base: parseFloat(getComputedStyle(document.querySelector("#write")).fontSize),
      weight: parseInt(getComputedStyle(block).fontWeight, 10),
    };
  })()`);
  assert.equal(pending.pending, true);
  assert.equal(pending.level, "1");
  assert.equal(pending.prefix, "inline");
  assert.equal(pending.size, pending.base);
  assert.ok(pending.weight >= 600);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("committed heading");
  assert.equal(current.blocks[0].type, "heading");
  assert.ok(
    (await page.evaluate(
      `parseFloat(getComputedStyle(document.querySelector(".ne-block")).fontSize)`,
    )) > pending.size,
  );
  assert.equal(current.markdown, "# title\n\n");
  assert.equal(current.selection.blockId, current.blocks[2].id);

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  for (const char of "**bold** and *em*") await page.typeChar(char);
  current = await page.invariant("typed inline");
  assert.equal(current.markdown, "**bold** and *em*");
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, "*em*");
  await page.setSelection(0, 14);
  current = await page.state();
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, "*em*");
});

scenario("plain backspace deletes a character and undo restores it", async (page) => {
  await page.setMarkdown("abc");
  await page.setSelection(0, 3);
  await page.pressKey("Backspace", "Backspace", 8);
  let current = await page.invariant("plain backspace");
  assert.equal(current.markdown, "ab");
  assert.equal(current.selection.anchor, 2);
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("backspace undo");
  assert.equal(current.markdown, "abc");
});

scenario("typing replaces a source selection", async (page) => {
  await page.setMarkdown("Hello **world** today");
  await page.setSelection(0, 2, 12);
  await page.typeChar("x");
  const current = await page.invariant("replace selection");
  assert.equal(current.markdown, "Hexd** today");
  assert.equal(current.selection.anchor, 3);
});

scenario("focusout collapses expanded source", async (page) => {
  await page.setMarkdown("**bold** tail");
  await page.setSelection(0, 2);
  let current = await page.state();
  assert.equal(current.expanded.length, 1);
  await page.evaluate(`document.activeElement.blur()`);
  await tick(80);
  current = await page.state();
  assert.equal(current.expanded.length, 0);
  assert.equal(current.markdown, "**bold** tail");
});

scenario("arrow keys traverse an expanded inline token", async (page) => {
  await page.setMarkdown("a **b** c");
  await page.setSelection(0, 1);
  let current = await page.state();
  assert.equal(current.selection.anchor, 1);
  assert.equal(current.expanded.length, 0);
  await page.pressKey("ArrowRight", "ArrowRight", 39);
  current = await page.state();
  assert.equal(current.selection.anchor, 2, "token start reveals source");
  assert.equal(current.expanded.length, 1);
  for (let step = 3; step <= 7; step += 1) {
    await page.pressKey("ArrowRight", "ArrowRight", 39);
    current = await page.state();
    assert.equal(current.selection.anchor, step);
    assert.equal(current.expanded.length, 1);
  }
  await page.pressKey("ArrowRight", "ArrowRight", 39);
  current = await page.state();
  assert.equal(current.selection.anchor, 8);
  assert.equal(current.expanded.length, 0);
});

scenario("code block edits stay raw and preserve fences", async (page) => {
  const markdown = "```js\nlet x = 1;\n```";
  await page.setMarkdown(markdown);
  await page.setSelection(0, 6);
  await page.typeChar("*");
  let current = await page.invariant("code insert");
  assert.equal(current.markdown, "```js\n*let x = 1;\n```");
  assert.equal(current.expanded.length, 0);
  assert.equal(current.selection.anchor, 7);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("code enter");
  assert.equal(current.markdown, "```js\n*\nlet x = 1;\n```");
  assert.equal(current.selection.anchor, 8);
  await page.pressKey("Backspace", "Backspace", 8);
  current = await page.invariant("code backspace");
  assert.equal(current.markdown, "```js\n*let x = 1;\n```");
});

scenario("undo separates commands from grouped typing", async (page) => {
  await page.setMarkdown("abc");
  await page.setSelection(0, 3);
  await page.pressKey("Enter", "Enter", 13);
  let current = await page.invariant("command enter");
  assert.equal(current.markdown, "abc\n\n");
  await page.typeChar("x");
  current = await page.invariant("typed x");
  assert.equal(current.markdown, "abc\n\nx");
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("undo typing");
  assert.equal(current.markdown, "abc\n\n");
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("undo enter");
  assert.equal(current.markdown, "abc");
});

scenario("ime composition commits once and stays consistent", async (page) => {
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick();
  await page.cdp.send("Input.imeSetComposition", {
    text: "ni",
    selectionStart: 2,
    selectionEnd: 2,
  });
  await tick(60);
  let current = await page.state();
  assert.equal(current.markdown, "", "composition in progress is not committed");
  await page.cdp.send("Input.insertText", { text: "hi" });
  await tick(120);
  current = await page.invariant("ime commit");
  assert.equal(current.markdown, "hi");
});

scenario("empty marked blocks keep a visible caret line", async (page) => {
  await page.setMarkdown("# ");
  const hasBreak = await page.evaluate(
    `Boolean(document.querySelector(".ne-heading br"))`,
  );
  assert.equal(hasBreak, true, "empty heading placeholder");
  await page.setSelection(0, 2);
  await page.typeChar("T");
  let current = await page.invariant("empty heading typing");
  assert.equal(current.markdown, "# T");
  assert.equal(current.selection.anchor, 3);

  await page.setMarkdown("- ");
  await page.setSelection(0, 2);
  await page.typeChar("i");
  current = await page.invariant("empty list typing");
  assert.equal(current.markdown, "- i");
  const listClass = await page.evaluate(
    `document.querySelector(".ne-block")?.className ?? ""`,
  );
  assert.equal(listClass.includes("ne-list-item"), true);
  const bullet = await page.evaluate(
    `getComputedStyle(document.querySelector(".ne-block"), "::before").content`,
  );
  assert.equal(
    bullet.includes(String.fromCharCode(0x2022)),
    true,
    "list bullet pseudo content",
  );

  await page.setMarkdown("```\n```");
  const codeBreak = await page.evaluate(
    `Boolean(document.querySelector(".ne-code br"))`,
  );
  assert.equal(codeBreak, true, "empty code placeholder");
  await page.setSelection(0, 4);
  await page.typeChar("x");
  current = await page.invariant("empty code typing");
  assert.equal(current.markdown, "```\nx\n```");
  assert.equal(current.selection.anchor, 5);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("code second line");
  assert.equal(current.markdown, "```\nx\n\n```");
  assert.equal(current.selection.anchor, 6);
});

scenario("front matter class and round trip", async (page) => {
  const markdown = "---\ntitle: demo\n---\nbody";
  await page.setMarkdown(markdown);
  const current = await page.invariant("front matter");
  assert.equal(current.markdown, markdown);
  assert.equal(current.blocks[0].type, "frontMatter");
  const className = await page.evaluate(
    `document.querySelector(".ne-block")?.className ?? ""`,
  );
  assert.equal(className.includes("ne-front-matter"), true);
});

scenario("delete key removes characters and survives token boundaries", async (page) => {
  await page.setMarkdown("abcd");
  await page.setSelection(0, 2);
  await page.pressKey("Delete", "Delete", 46);
  let current = await page.invariant("delete inside text");
  assert.equal(current.markdown, "abd");
  assert.equal(current.selection.anchor, 2);

  await page.setMarkdown("a **b** c");
  await page.setSelection(0, 1);
  await page.pressKey("Delete", "Delete", 46);
  current = await page.invariant("delete before space");
  assert.equal(current.markdown, "a**b** c");

  await page.setMarkdown("a **b** c");
  await page.setSelection(0, 2);
  await page.pressKey("Delete", "Delete", 46);
  current = await page.invariant("delete at token start");
  assert.equal(current.blocks[0].source.length, "a **b** c".length - 1);
});

scenario("ime composition inserts into existing text", async (page) => {
  await page.setMarkdown("hello world");
  await page.setSelection(0, 5);
  await page.cdp.send("Input.imeSetComposition", {
    text: "ni",
    selectionStart: 2,
    selectionEnd: 2,
  });
  await tick(60);
  let current = await page.state();
  assert.equal(current.markdown, "hello world", "composition is pending");
  await page.cdp.send("Input.insertText", { text: "X" });
  await tick(120);
  current = await page.invariant("ime mid text");
  assert.equal(current.markdown, "helloX world");
});

scenario("vertical arrows move between blocks", async (page) => {
  await page.setMarkdown("one\n\ntwo");
  await page.setSelection(0, 3);
  await page.pressKey("ArrowDown", "ArrowDown", 40);
  let current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[2].id);
  assert.equal(current.selection.anchor, 3);
  await page.pressKey("ArrowDown", "ArrowDown", 40);
  current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[2].id);
  assert.equal(current.selection.anchor, 3);
  await page.pressKey("ArrowUp", "ArrowUp", 38);
  current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[0].id);

  await page.setMarkdown("- item\n- two");
  await page.setSelection(0, 6);
  await page.pressKey("ArrowDown", "ArrowDown", 40);
  current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[1].id);
  assert.equal(current.selection.anchor, 5);
  await page.setSelection(1, 2);
  await page.pressKey("ArrowUp", "ArrowUp", 38);
  current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[0].id);
  assert.equal(current.selection.anchor, 2);

  await page.setMarkdown("```\na\nb\n```\nafter");
  await page.setSelection(0, 6);
  await page.pressKey("ArrowDown", "ArrowDown", 40);
  current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[1].id);
  assert.equal(current.selection.anchor, 0);
  await page.setSelection(1, 0);
  await page.pressKey("ArrowUp", "ArrowUp", 38);
  current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[0].id);
  assert.equal(current.selection.anchor, 6);
});

scenario("shift enter inserts a soft line break", async (page) => {
  await page.setMarkdown("hello");
  await page.setSelection(0, 5);
  await page.pressKey("Enter", "Enter", 13, 8);
  let current = await page.invariant("soft break");
  assert.equal(current.markdown, "hello\n");
  assert.equal(current.blocks.length, 1);
  assert.equal(current.selection.anchor, 6);
  await page.typeChar("x");
  current = await page.invariant("type after soft break");
  assert.equal(current.markdown, "hello\nx");
  assert.equal(current.blocks.length, 1);
  assert.equal(current.selection.anchor, 7);

  await page.setMarkdown("abcd");
  await page.setSelection(0, 1, 3);
  await page.pressKey("Enter", "Enter", 13, 8);
  current = await page.invariant("soft break replace selection");
  assert.equal(current.markdown, "a\nd");
  assert.equal(current.selection.anchor, 2);
});

scenario("real pointer clicks place caret and trigger image buttons", async (page) => {
  await page.setMarkdown("hello **bold** world");
  const textPoint = await page.evaluate(`(() => {
    const node = document.querySelector(".ne-token.ne-strong .ne-content")?.firstChild;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await pointerClick(page, textPoint);
  let current = await page.state();
  assert.ok(
    current.selection.anchor >= 8 && current.selection.anchor <= 12,
    "pointer caret lands inside bold token",
  );
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, "**bold**");
  await page.typeChar("x");
  current = await page.invariant("pointer click typing");
  assert.equal(current.markdown.length, "hello **bold** world".length + 1);
  assert.equal(current.markdown.startsWith("hello **bo"), true);
  assert.equal(current.markdown.endsWith("d** world"), true);
  assert.equal(current.markdown.includes("x"), true);

  await page.setMarkdown("![]()");
  await page.setSelection(0, 0);
  const buttonPoint = await page.evaluate(`(() => {
    const rect = document.querySelector(".ne-image-input").getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  assert.ok(buttonPoint.x > 0 && buttonPoint.y > 0, "image input button visible");
  await pointerClick(page, buttonPoint);
  current = await page.state();
  assert.equal(current.selection.anchor, 4);
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, "![]()");
});

