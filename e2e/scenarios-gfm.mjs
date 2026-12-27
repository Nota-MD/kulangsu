import assert from "node:assert/strict";
import { pointerClick, tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function waitForShadow(page, hostSelector, childSelector, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = await page.evaluate(`(() => {
      const host = document.querySelector(${JSON.stringify(hostSelector)});
      return Boolean(host && host.shadowRoot && host.shadowRoot.querySelector(${JSON.stringify(childSelector)}));
    })()`);
    if (found) return true;
    await tick(100);
  }
  return false;
}

scenario("gfm table renders aligned cells and keeps source", async (page) => {
  const markdown = [
    "| a | b |",
    "| :--- | ---: |",
    "| 1 | 2 |",
    "| **x** | `y` |",
  ].join("\n");
  await page.setMarkdown(markdown);
  let current = await page.invariant("gfm table");
  assert.equal(current.blocks[0].type, "table");
  const table = await page.evaluate(`(() => {
    const grid = document.querySelector(".ne-table-grid");
    if (!grid) return null;
    const headers = Array.from(grid.querySelectorAll("th"));
    const cells = Array.from(grid.querySelectorAll("td"));
    return {
      headers: headers.map((item) => item.textContent),
      aligns: headers.map((item) => item.style.textAlign),
      dataCells: cells.filter((item) => !item.closest(".ne-table-delimiter")).length,
      bold: grid.querySelector(".ne-token.ne-strong .ne-content")?.textContent ?? "",
      code: grid.querySelector(".ne-token.ne-code .ne-content")?.textContent ?? "",
    };
  })()`);
  assert.ok(table, "table grid missing");
  assert.equal(table.headers.length, 2);
  assert.equal(table.aligns[0], "left");
  assert.equal(table.aligns[1], "right");
  assert.equal(table.dataCells, 4);
  assert.equal(table.bold, "x");
  assert.equal(table.code, "y");

  await page.setSelection(0, markdown.indexOf("**x**") + 2);
  current = await page.state();
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, "**x**");

  await page.setSelection(0, 2);
  await page.typeChar("Z");
  current = await page.invariant("edited table cell");
  assert.equal(current.blocks[0].type, "table");
  assert.equal(current.markdown.startsWith("| Za | b |"), true);
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("table undo");
  assert.equal(current.markdown, markdown);
});

scenario("gfm autolinks, strikethrough and hard breaks render", async (page) => {
  const markdown = [
    "Visit www.example.com and mail a@b.com.",
    "",
    "~~old~~ and ~new~",
    "",
    "line one  ",
    "line two",
    "",
    "backslash\\",
    "break",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.invariant("gfm inline");
  const rendered = await page.evaluate(`(() => ({
    anchors: Array.from(document.querySelectorAll(".ne-autolink .ne-anchor")).map((a) => a.getAttribute("href")),
    strikes: Array.from(document.querySelectorAll(".ne-token.ne-strike")).map((s) => s.textContent),
    breaks: document.querySelectorAll(".ne-token.ne-break br").length,
  }))()`);
  assert.deepEqual(rendered.anchors, [
    "http://www.example.com",
    "mailto:a@b.com",
  ]);
  assert.equal(rendered.strikes.length, 1);
  const subscript = await page.evaluate(
    `document.querySelectorAll(".ne-token.ne-subscript").length`,
  );
  assert.equal(subscript, 1);
  assert.equal(rendered.breaks, 2);
});

scenario("setext headings and indented code blocks parse", async (page) => {
  await page.setMarkdown("Title\n===\n\n    const x = 1;");
  const current = await page.invariant("setext and indented code");
  assert.deepEqual(
    current.blocks.map((block) => block.type),
    ["heading", "blank", "code"],
  );
  assert.equal(current.blocks[0].source, "Title\n===");
  const heading = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-heading");
    return {
      visible: block ? block.textContent : "",
      level: block ? block.getAttribute("data-level") : "",
      underlineHidden: block
        ? getComputedStyle(block.querySelector(".ne-heading-underline")).display
        : "",
    };
  })()`);
  assert.equal(heading.level, "1");
  assert.equal(heading.visible, "Title\n===");
  assert.equal(heading.underlineHidden, "none");
});

scenario("latex inline and block math render through MathJax", async (page) => {
  await page.setMarkdown("Inline $E = mc^2$ math");
  await page.invariant("inline math");
  let found = await waitForShadow(page, ".ne-inlineMath .ne-math-host", "svg");
  assert.equal(found, true, "inline math rendered");
  const sourceLength = "Inline $E = mc^2$ math".length;
  await page.setSelection(0, 10);
  let current = await page.state();
  assert.equal(current.expanded.length, 1);
  assert.equal(current.expanded[0].text, "$E = mc^2$");
  await page.setSelection(0, sourceLength);
  current = await page.state();
  assert.equal(current.expanded.length, 0);

  await page.setMarkdown("$$\na^2 + b^2 = c^2\n$$");
  await page.invariant("block math");
  await page.evaluate(`document.activeElement.blur()`);
  await tick(80);
  found = await waitForShadow(page, ".ne-block.ne-math .ne-math-host", "svg");
  assert.equal(found, true, "block math rendered");
  const mathPoint = await page.evaluate(`(() => {
    const rect = document.querySelector(".ne-block.ne-math .ne-math-host").getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await pointerClick(page, mathPoint);
  current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[0].id);
  assert.equal(current.selection.anchor, 3);
  const raw = await page.evaluate(
    `document.querySelector(".ne-block.ne-math")?.textContent ?? ""`,
  );
  assert.equal(raw, "$$\na^2 + b^2 = c^2\n$$");
});

scenario("mermaid blocks render svg and stay source-first", async (page) => {
  const markdown = "```mermaid\ngraph TD\nA[Start] --> B[End]\n```";
  await page.setMarkdown(markdown);
  await page.evaluate(`document.activeElement.blur()`);
  await tick(80);
  const found = await waitForShadow(page, ".ne-mermaid-host", "svg");
  assert.equal(found, true, "mermaid svg rendered");
  let current = await page.invariant("mermaid rendered");
  assert.equal(current.blocks[0].type, "code");
  const classes = await page.evaluate(
    `document.querySelector(".ne-block")?.className ?? ""`,
  );
  assert.equal(classes.includes("ne-diagram"), true);
  const diagramPoint = await page.evaluate(`(() => {
    const rect = document.querySelector(".ne-mermaid-host").getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`);
  await pointerClick(page, diagramPoint);
  current = await page.state();
  assert.equal(current.selection.blockId, current.blocks[0].id);
  assert.equal(current.selection.anchor, 11);
  current = await page.invariant("mermaid source editing");
  const visibleContent = await page.evaluate(
    `document.querySelector(".ne-block")?.textContent ?? ""`,
  );
  assert.equal(visibleContent, markdown);
  const preview = await page.evaluate(`(() => ({
    summary: Boolean(document.querySelector(".ne-diagram-block-preview")),
    host: Boolean(document.querySelector(".ne-diagram-block-preview .ne-mermaid-host")),
  }))()`);
  assert.equal(preview.summary, true);
  assert.equal(preview.host, true);
});

export { scenarios };
