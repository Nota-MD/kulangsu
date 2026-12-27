import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

scenario("kiss core replaces whole documents with one undo step", async (page) => {
  await page.setMarkdown("alpha\n\nbeta");
  await tick(60);
  const result = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const applied = editor.replaceDocument("# Changed\\n\\nnew text");
    const after = editor.getMarkdown();
    const undone = editor.undo();
    const restored = editor.getMarkdown();
    const redone = editor.redo();
    return { applied, after, undone, restored, redone, final: editor.getMarkdown() };
  })()`);
  assert.equal(result.applied, true);
  assert.equal(result.after, "# Changed\n\nnew text");
  assert.equal(result.undone, true);
  assert.equal(result.restored, "alpha\n\nbeta");
  assert.equal(result.redone, true);
  assert.equal(result.final, "# Changed\n\nnew text");
  assert.equal(await page.evaluate("window.__kulangsu.editor.getMarkdown()"), "# Changed\n\nnew text");
});

scenario("kiss core previews whole-document review without mutating source", async (page) => {
  await page.setMarkdown("before text\n\nsecond paragraph");
  await tick(60);
  const diff = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.showReview("# Changed\\n\\nbefore new text\\n\\nsecond paragraph", "diff");
    const root = document.querySelector(".ne-review-root");
    return {
      root: Boolean(root),
      diffClass: Boolean(root && root.classList.contains("ne-review-diff")),
      removed: root ? root.querySelectorAll(".ne-review-del, .ne-review-del-block").length : 0,
      added: root ? root.querySelectorAll(".ne-review-add, .ne-review-add-block").length : 0,
      editable: editor.getDocument() ? document.querySelector("#write").getAttribute("contenteditable") : null,
      source: editor.getMarkdown(),
    };
  })()`);
  assert.equal(diff.root, true);
  assert.equal(diff.diffClass, true);
  assert.ok(diff.removed > 0 || diff.added > 0, "review diff rendered no changes");
  assert.equal(diff.editable, "false");
  assert.equal(diff.source, "before text\n\nsecond paragraph");

  const resultMode = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.setReviewMode("result");
    const root = document.querySelector(".ne-review-root");
    return {
      result: Boolean(root && root.classList.contains("ne-review-result")),
      text: root ? root.textContent : "",
      source: editor.getMarkdown(),
    };
  })()`);
  assert.equal(resultMode.result, true);
  assert.ok(resultMode.text.includes("before new text"));
  assert.equal(resultMode.source, "before text\n\nsecond paragraph");

  const closed = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.closeReview();
    return {
      root: Boolean(document.querySelector(".ne-review-root")),
      editable: document.querySelector("#write").getAttribute("contenteditable"),
      source: editor.getMarkdown(),
    };
  })()`);
  assert.equal(closed.root, false);
  assert.equal(closed.editable, "true");
  assert.equal(closed.source, "before text\n\nsecond paragraph");
});

scenario("replaceDocument closes an active review and stays undoable", async (page) => {
  await page.setMarkdown("original");
  await tick(60);
  const result = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.showReview("# Proposed\\n\\nbody", "diff");
    const applied = editor.replaceDocument("# Applied\\n\\nbody");
    const reviewGone = !document.querySelector(".ne-review-root");
    const after = editor.getMarkdown();
    editor.undo();
    return { applied, reviewGone, after, restored: editor.getMarkdown() };
  })()`);
  assert.equal(result.applied, true);
  assert.equal(result.reviewGone, true);
  assert.equal(result.after, "# Applied\n\nbody");
  assert.equal(result.restored, "original");
});

export { scenarios };
