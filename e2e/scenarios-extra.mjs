import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function setCrossSelection(page, aIndex, aOffset, bIndex, bOffset) {
  const ok = await page.evaluate(`(() => {
    const blocks = Array.from(document.querySelectorAll(".ne-block"));
    function point(block, sourceOffset) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
      let cursor = 0;
      let node = walker.nextNode();
      while (node) {
        const parent = node.parentElement;
        const meta = parent ? parent.closest(".ne-meta") : null;
        const hidden = meta && getComputedStyle(meta).display === "none";
        const length = node.data.length;
        if (!hidden && sourceOffset >= cursor && sourceOffset <= cursor + length) {
          return { node, offset: sourceOffset - cursor };
        }
        cursor += length;
        node = walker.nextNode();
      }
      return { node: block, offset: 0 };
    }
    const a = point(blocks[${aIndex}], ${aOffset});
    const b = point(blocks[${bIndex}], ${bOffset});
    const range = document.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    const selection = document.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  })()`);
  assert.equal(ok, true, "cross selection failed");
  await tick(80);
}

scenario("cross-block selection edits and splits", async (page) => {
  await page.setMarkdown("hello\n\nworld");
  await setCrossSelection(page, 0, 2, 2, 3);
  await page.pressKey("Backspace", "Backspace", 8);
  let current = await page.invariant("cross delete");
  assert.equal(current.markdown, "held");
  assert.equal(current.selection.anchor, 2);

  await page.setMarkdown("hello\n\nworld");
  await setCrossSelection(page, 0, 2, 2, 3);
  await page.typeChar("X");
  current = await page.invariant("cross type");
  assert.equal(current.markdown, "heXld");
  assert.equal(current.selection.anchor, 3);

  await page.setMarkdown("hello\n\nworld");
  await setCrossSelection(page, 0, 2, 2, 3);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("cross enter");
  assert.equal(current.markdown, "he\n\nld");
  assert.equal(current.selection.blockId, current.blocks[2].id);
  assert.equal(current.selection.anchor, 0);

  await page.setMarkdown("hello\n\nworld");
  await setCrossSelection(page, 0, 2, 2, 3);
  await page.typeChar("(");
  current = await page.invariant("cross auto pair");
  assert.equal(current.markdown, "he()ld");
  assert.equal(current.selection.anchor, 3);
});

scenario("cross-block paste replaces selection", async (page) => {
  await page.setMarkdown("hello\n\nworld");
  await setCrossSelection(page, 0, 2, 2, 3);
  const prevented = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const data = new DataTransfer();
    data.setData("text/plain", "ZZ");
    const event = new ClipboardEvent("paste", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    block.dispatchEvent(event);
    return event.defaultPrevented;
  })()`);
  assert.equal(prevented, true);
  const current = await page.invariant("cross paste");
  assert.equal(current.markdown, "heZZld");
  assert.equal(current.selection.anchor, 4);
});

scenario("cross-block list selection deletes and undoes", async (page) => {
  await page.setMarkdown("- one\n- two");
  await setCrossSelection(page, 0, 2, 1, 5);
  await page.pressKey("Backspace", "Backspace", 8);
  let current = await page.invariant("list cross delete");
  assert.equal(current.markdown, "- ");
  assert.equal(current.blocks[0].type, "listItem");
  assert.equal(current.selection.anchor, 2);
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("list cross undo");
  assert.equal(current.markdown, "- one\n- two");
});

scenario("pointer drag selects across blocks", async (page) => {
  await page.setMarkdown("hello\n\nworld");
  const points = await page.evaluate(`(() => {
    const blocks = Array.from(document.querySelectorAll(".ne-block"));
    const a = blocks[0].firstChild;
    const b = blocks[2].firstChild;
    const ra = document.createRange();
    ra.setStart(a, 1);
    ra.setEnd(a, 2);
    const rb = document.createRange();
    rb.setStart(b, 2);
    rb.setEnd(b, 3);
    const aRect = ra.getBoundingClientRect();
    const bRect = rb.getBoundingClientRect();
    return {
      ax: aRect.left + aRect.width / 2,
      ay: aRect.top + aRect.height / 2,
      bx: bRect.left + bRect.width / 2,
      by: bRect.top + bRect.height / 2,
    };
  })()`);
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: points.ax,
    y: points.ay,
  });
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: points.ax,
    y: points.ay,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: points.bx,
    y: points.by,
    button: "left",
    buttons: 1,
  });
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: points.bx,
    y: points.by,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  await tick(100);
  const spans = await page.evaluate(`(() => {
    const selection = document.getSelection();
    const blockOf = (node) => {
      const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
      return element ? element.closest(".ne-block") : null;
    };
    return Boolean(
      selection &&
      selection.anchorNode &&
      selection.focusNode &&
      blockOf(selection.anchorNode) !== blockOf(selection.focusNode)
    );
  })()`);
  assert.equal(spans, true, "drag selection spans blocks");
  await page.pressKey("Backspace", "Backspace", 8);
  const current = await page.invariant("drag delete");
  assert.equal(current.markdown.startsWith("h"), true);
  assert.equal(current.markdown.endsWith("d"), true);
});

scenario("ctrl+a selects the document and edits replace it", async (page) => {
  await page.setMarkdown("alpha\n\nbeta");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(60);
  await page.pressKey("a", "KeyA", 65, 2);
  await tick(60);
  const selected = await page.evaluate(`(() => {
    const selection = document.getSelection();
    return {
      anchor: selection?.anchorNode?.nodeName ?? "",
      focus: selection?.focusNode?.nodeName ?? "",
      text: selection?.toString() ?? "",
    };
  })()`);
  assert.equal(selected.text.includes("alpha"), true, "ctrl+a selects text");
  assert.equal(selected.text.includes("beta"), true, "ctrl+a spans blocks");
  await page.pressKey("Backspace", "Backspace", 8);
  let current = await page.invariant("ctrl+a backspace");
  assert.equal(current.markdown, "");
  assert.equal(current.blocks.length, 1);

  await page.setMarkdown("alpha\n\nbeta");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(60);
  await page.pressKey("a", "KeyA", 65, 2);
  await tick(60);
  await page.typeChar("x");
  current = await page.invariant("ctrl+a type");
  assert.equal(current.markdown, "x");
});

scenario("tab in code inserts a real tab without leaving the editor", async (page) => {
  await page.setMarkdown("```js\nlet x;\n```");
  await page.setSelection(0, 6);
  await page.pressKey("Tab", "Tab", 9);
  const current = await page.invariant("code tab");
  assert.equal(current.markdown, "```js\n\tlet x;\n```");
  assert.equal(current.selection.anchor, 7);
  const active = await page.evaluate(
    `document.activeElement?.className ?? document.activeElement?.nodeName ?? ""`,
  );
  assert.equal(
    String(active).includes("ne-editor") || String(active).includes("cm-content"),
    true,
  );
});

scenario("copy writes markdown source and cut removes selection", async (page) => {
  await page.setMarkdown("hello **world**\n\n- item");
  await setCrossSelection(page, 0, 0, 2, 2);
  const copied = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const data = new DataTransfer();
    const event = new ClipboardEvent("copy", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    block.dispatchEvent(event);
    return { prevented: event.defaultPrevented, text: data.getData("text/plain") };
  })()`);
  assert.equal(copied.prevented, true);
  assert.equal(copied.text, "hello **world**\n\n- ");

  const cut = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const data = new DataTransfer();
    const event = new ClipboardEvent("cut", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    block.dispatchEvent(event);
    return { prevented: event.defaultPrevented, text: data.getData("text/plain") };
  })()`);
  assert.equal(cut.prevented, true);
  assert.equal(cut.text, "hello **world**\n\n- ");
  let current = await page.invariant("cut result");
  assert.equal(current.markdown, "item");
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("cut undo");
  assert.equal(current.markdown, "hello **world**\n\n- item");
});

scenario("typing creates lists, empty image buttons, and inline math", async (page) => {
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(60);
  for (const char of "- item") await page.typeChar(char);
  let current = await page.invariant("typed list");
  assert.equal(current.markdown, "- item");
  assert.equal(current.blocks[0].type, "listItem");
  assert.equal(current.blocks[0].id, current.selection.blockId);

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(60);
  for (const char of "![]()") await page.typeChar(char);
  current = await page.invariant("typed empty image");
  assert.equal(current.markdown, "![]()");
  assert.equal(current.activeCount, 1);
  assert.equal(current.expanded.length, 0);
  assert.equal(current.selection.anchor, 5);

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(60);
  for (const char of "$x+1$") await page.typeChar(char);
  current = await page.invariant("typed math");
  assert.equal(current.markdown, "$x+1$");
  const mathCount = await page.evaluate(
    `document.querySelectorAll(".ne-token.ne-inlineMath").length`,
  );
  assert.equal(mathCount, 1);
});

scenario("typing a link closing parenthesis stays in source mode", async (page) => {
  const link = "[github](https://e.test)";
  await page.setMarkdown(link.slice(0, -1));
  await page.setSelection(0, link.length - 1);
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(60);
  await page.typeChar(")");
  let current = await page.invariant("link closing paren typed");
  assert.equal(current.markdown, link);
  assert.equal(current.selection.anchor, link.length);
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, link);
  const token = await page.evaluate(`(() => {
    const node = document.querySelector(".ne-link");
    return {
      expanded: node?.classList.contains("ne-expanded") ?? false,
      text: node?.textContent ?? "",
    };
  })()`);
  assert.equal(token.expanded, true);
  assert.equal(token.text, link);
  await page.typeChar(" ");
  current = await page.invariant("link after trailing space");
  assert.equal(current.markdown, `${link} `);
  assert.equal(current.expanded.length, 0);
});

scenario("task checkboxes toggle source and undo", async (page) => {
  await page.setMarkdown("- [ ] task\n- [x] done");
  let current = await page.invariant("task initial");
  const buttons = await page.evaluate(
    `Array.from(document.querySelectorAll(".ne-task-toggle")).map((item) => item.getAttribute("data-checked"))`,
  );
  assert.deepEqual(buttons, ["false", "true"]);
  await page.click(".ne-task-toggle");
  current = await page.invariant("task toggle on");
  assert.equal(current.markdown, "- [x] task\n- [x] done");
  await page.evaluate(`document.querySelectorAll(".ne-task-toggle")[1].click()`);
  await tick(80);
  current = await page.invariant("task toggle off");
  assert.equal(current.markdown, "- [x] task\n- [ ] done");
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("task undo");
  assert.equal(current.markdown, "- [x] task\n- [x] done");
});

scenario("nested list items receive increasing indentation", async (page) => {
  await page.setMarkdown("- one\n  - two\n    - three");
  await page.invariant("nested lists");
  const paddings = await page.evaluate(
    `Array.from(document.querySelectorAll(".ne-block")).map((item) => parseFloat(getComputedStyle(item).paddingLeft))`,
  );
  assert.equal(paddings.length, 3);
  assert.ok(paddings[1] > paddings[0], "second level indented");
  assert.ok(paddings[2] > paddings[1], "third level indented");
});

export { scenarios };
