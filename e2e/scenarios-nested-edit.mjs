import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

scenario("nested paragraph, heading and quote editing keeps container prefixes", async (page) => {
  await page.evaluate(`(() => {
    window.__kulangsu.editor.updateSettings({
      focusMode: false, focusScope: "paragraph", autoCorrect: false,
      strictMode: true,
    });
    return true;
  })()`);
  const markdown = [
    "- item",
    "",
    "  second paragraph",
    "  continued",
    "",
    "  > quote line",
    "",
    "  # List heading",
    "",
    "  | a | b |",
    "  | --- | --- |",
    "  | 1 | 2 |",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.invariant("nested editing source");

  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const block = editor.getDocument().blocks.find(
      (item) => item.type === "paragraph" && item.source.includes("second"),
    );
    editor.setSelection(block.id, block.source.indexOf(" paragraph"));
    editor.focus();
    return true;
  })()`);
  await tick(30);
  await page.pressKey("Enter", "Enter", 13);
  let current = await page.invariant("nested paragraph enter");
  assert.ok(current.markdown.includes("  second\n\n   paragraph\n  continued"));

  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const block = editor.getDocument().blocks.find((item) => item.type === "heading");
    editor.setSelection(block.id, block.source.indexOf("heading"));
    editor.focus();
    return true;
  })()`);
  await tick(30);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("nested heading enter");
  assert.ok(current.markdown.includes("  # List \n  heading"));

  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const block = editor.getDocument().blocks.find(
      (item) => item.type === "quote" && item.source.includes("quote line"),
    );
    editor.setSelection(block.id, 0);
    editor.focus();
    return true;
  })()`);
  await tick(30);
  await page.pressKey("Backspace", "Backspace", 8);
  current = await page.invariant("nested quote backspace");
  assert.ok(current.markdown.includes("  quote line"));
  const quoteStructure = await page.evaluate(`(() => ({
    paragraphs: document.querySelectorAll(".ne-list-wrapper p.ne-block.ne-paragraph").length,
    heading: Boolean(document.querySelector(".ne-list-wrapper h1")),
    tables: document.querySelectorAll(".ne-list-wrapper table").length,
  }))()`);
  assert.ok(quoteStructure.paragraphs >= 2);
  assert.equal(quoteStructure.heading, true);
  assert.equal(quoteStructure.tables, 1);

  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const block = editor.getDocument().blocks.find((item) => item.type === "table");
    editor.setSelection(block.id, block.source.indexOf("a"));
    return true;
  })()`);
  await tick(50);
  const clicked = await page.evaluate(`(() => {
    const button = document.querySelector('.ne-table-button[data-table-action="add-column"]');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert.equal(clicked, true);
  await tick(50);
  current = await page.invariant("nested table add column");
  assert.equal(
    current.blocks.find((block) => block.type === "table").source.split("\n")[0],
    "  | a |  | b |",
  );
  assert.equal(current.markdown.split("\n").find((line) => line.includes("| --- |")).startsWith("  |"), true);
});


scenario("table border drag reorders rows and columns", async (page) => {
  const markdown = "| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |";
  await page.setMarkdown(markdown);
  await page.setSelection(0, 2);
  await tick(50);
  const readCoords = () => page.evaluate(`(() => {
    const table = document.querySelector(".ne-table-grid");
    const rows = Array.from(table.querySelectorAll("tbody tr")).filter(
      (tr) => !tr.classList.contains("ne-table-delimiter"),
    );
    const firstCell = rows[0].querySelector("td").getBoundingClientRect();
    const secondCell = rows[1].querySelector("td").getBoundingClientRect();
    const heads = Array.from(table.querySelectorAll("thead th"));
    const head0 = heads[0].getBoundingClientRect();
    const head1 = heads[1].getBoundingClientRect();
    return {
      rowStart: { x: firstCell.left + 2, y: firstCell.top + firstCell.height / 2 },
      rowEnd: { x: firstCell.left + 2, y: secondCell.top + secondCell.height / 2 },
      colStart: { x: head0.left + head0.width / 2, y: head0.top + 2 },
      colEnd: { x: head1.left + head1.width / 2, y: head1.top + 2 },
    };
  })()`);
  const drag = async (from, to) => {
    await page.cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved", x: from.x, y: from.y,
    });
    await page.cdp.send("Input.dispatchMouseEvent", {
      type: "mousePressed", x: from.x, y: from.y,
      button: "left", buttons: 1, clickCount: 1,
    });
    await page.cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved", x: (from.x + to.x) / 2, y: (from.y + to.y) / 2,
      button: "left", buttons: 1,
    });
    await page.cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved", x: to.x, y: to.y,
      button: "left", buttons: 1,
    });
    await page.cdp.send("Input.dispatchMouseEvent", {
      type: "mouseReleased", x: to.x, y: to.y,
      button: "left", buttons: 0, clickCount: 1,
    });
    await tick(90);
  };
  let coords = await readCoords();
  await drag(coords.rowStart, coords.rowEnd);
  let current = await page.invariant("row drag reorder");
  assert.equal(current.markdown, "| a | b |\n| --- | --- |\n| 3 | 4 |\n| 1 | 2 |");
  coords = await readCoords();
  await drag(coords.colStart, coords.colEnd);
  current = await page.invariant("column drag reorder");
  assert.equal(current.markdown, "| b | a |\n| --- | --- |\n| 4 | 3 |\n| 2 | 1 |");
});

export { scenarios };
