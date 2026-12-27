import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

export const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

scenario("enter on a multiline list item moves the next line into a new item", async (page) => {
  const markdown = [
    "kulangsu Browser Preview",
    "",
    "This is the local browser preview.",
    "",
    "- Markdown editing works here",
    "- Changes stay in browser memory",
    "**Bold**, *italic*, `code`, and $x^2$ render in the editor.",
  ].join("\n");
  await page.setMarkdown(markdown);
  const index = await page.evaluate(
    `window.__kulangsu.editor.getDocument().blocks.findIndex((block) => block.source.includes("Changes stay"))`,
  );
  await page.setSelection(index, "- Changes stay in browser memory".length);
  await page.pressKey("Enter", "Enter", 13);
  await tick(80);
  const current = await page.invariant("multiline list enter");
  assert.equal(
    current.markdown,
    markdown.replace(
      "- Changes stay in browser memory\n",
      "- Changes stay in browser memory\n- ",
    ),
  );
  assert.equal(current.selection.anchor, 2);
  const rows = await page.evaluate(`Array.from(
    document.querySelectorAll(".ne-block.ne-list-item"),
  ).map((block) => ({
    text: block.textContent ?? "",
    height: block.getBoundingClientRect().height,
  }))`);
  assert.equal(rows.length, 3);
  assert.ok(rows[2].text.includes("**Bold**"));
  assert.ok(rows[2].height < 45);
});

