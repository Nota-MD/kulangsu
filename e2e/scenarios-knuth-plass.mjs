import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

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

const longParagraph = [
  "Knuth-Plass line breaking should optimize an entire paragraph instead of making greedy decisions,",
  "distributing badness across several lines with **bold text**, inline math $E = mc^2$, and",
  "`inline code` while preserving the exact document source and undo history. Typesetting a",
  "paragraph this long should trigger discretionary hyphenation at reasonable points and keep",
  "every line inside the measure.",
].join(" ");

scenario("knuth-plass optimizes paragraphs without changing source", async (page) => {
  await page.setMarkdown(longParagraph);
  await page.evaluate(`document.activeElement && document.activeElement.blur()`);
  assert.equal(
    await waitForShadow(page, ".ne-inlineMath .ne-math-host", "svg"),
    true,
    "inline math rendered",
  );
  await tick(160);
  const data = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-paragraph");
    const style = getComputedStyle(block);
    const breaks = Array.from(block.querySelectorAll(".ne-kp-break"));
    const lineHeight = parseFloat(style.lineHeight) || 26;
    return {
      cls: block.className,
      kp: block.getAttribute("data-ne-kp"),
      breaks: breaks.length,
      lines: Math.round(block.getBoundingClientRect().height / lineHeight),
      whiteSpace: style.whiteSpace,
      textWidth: block.clientWidth,
      scrollWidth: block.scrollWidth,
      textMatches: block.textContent === ${JSON.stringify(longParagraph)},
      source: window.__kulangsu.editor.getMarkdown(),
      adjustments: Array.from(block.querySelectorAll(".ne-kp-adjust")).length,
    };
  })()`);
  assert.ok(data.cls.includes("ne-kp-block"));
  assert.equal(data.kp, "ready");
  assert.ok(data.breaks >= 3, `expected wrapped KP lines, got ${data.breaks} breaks`);
  assert.ok(data.lines >= 4, `expected at least four lines, got ${data.lines}`);
  assert.equal(data.whiteSpace, "pre");
  assert.ok(data.scrollWidth <= data.textWidth + 1, `overflow ${data.scrollWidth} > ${data.textWidth}`);
  assert.equal(data.textMatches, true);
  assert.equal(data.source, longParagraph);
  assert.ok(data.adjustments > 0, "justification or trailing glue adjustments missing");

  await page.evaluate(`window.__kulangsu.editor.updateSettings({ knuthPlass: false })`);
  await tick(120);
  const disabled = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-paragraph");
    return {
      cls: block.className,
      breaks: block.querySelectorAll(".ne-kp-break").length,
      textMatches: block.textContent === ${JSON.stringify(longParagraph)},
    };
  })()`);
  assert.equal(disabled.cls.includes("ne-kp-block"), false);
  assert.equal(disabled.breaks, 0);
  assert.equal(disabled.textMatches, true);

  await page.evaluate(`window.__kulangsu.editor.updateSettings({ knuthPlass: true })`);
  await tick(150);
  const enabled = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-paragraph");
    return {
      cls: block.className,
      breaks: block.querySelectorAll(".ne-kp-break").length,
      textMatches: block.textContent === ${JSON.stringify(longParagraph)},
    };
  })()`);
  assert.ok(enabled.cls.includes("ne-kp-block"));
  assert.ok(enabled.breaks >= 3);
  assert.equal(enabled.textMatches, true);
});

scenario("knuth-plass keeps CJK, inline atoms and hard breaks intact", async (page) => {
  const markdown = [
    "\u4e2d\u6587\u6bb5\u843d\u7684\u65ad\u884c\u4f18\u5316\u9700\u8981\u9075\u5b88\u907f\u5934\u5c3e\u89c4\u5219\uff0c\u4e0d\u80fd\u628a\u53e5\u53f7\u3001\u9017\u53f7\u653e\u5728\u884c\u9996\uff0c\u4e5f\u4e0d\u80fd\u628a\u5de6\u62ec\u53f7\u653e\u5728\u884c\u5c3e\uff1b\u540c\u65f6\u4fdd\u7559 inline math $a^2 + b^2 = c^2$ \u548c `inline code` \u4e0e\u82f1\u6587 typesetting hyphenation \u7684\u5b8c\u6574\u6e90\u7801\u3002",
    "",
    "This is a long first logical line that should wrap by Knuth-Plass because it is intentionally much longer than the editor measure, and then a hard break follows here  ",
    "After the hard break the second logical line continues with $x^2$ and `code`.",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.evaluate(`document.activeElement && document.activeElement.blur()`);
  assert.equal(
    await waitForShadow(page, ".ne-inlineMath .ne-math-host", "svg"),
    true,
    "inline math rendered",
  );
  await tick(160);
  const data = await page.evaluate(`(() => {
    const blocks = Array.from(document.querySelectorAll(".ne-block.ne-paragraph"));
    return {
      count: blocks.length,
      kpBlocks: blocks.filter((block) => block.classList.contains("ne-kp-block")).length,
      hardBreaks: document.querySelectorAll("br.md-hardbreak").length,
      breaks: document.querySelectorAll(".ne-kp-break").length,
      text: blocks.map((block) => block.textContent),
      sources: blocks.map((block) => block.getAttribute("data-block-id")),
      markdown: window.__kulangsu.editor.getMarkdown(),
      overflow: blocks.map((block) => block.scrollWidth - block.clientWidth),
    };
  })()`);
  assert.equal(data.count, 2);
  assert.equal(data.hardBreaks, 1);
  assert.ok(data.breaks >= 2, "long lines should wrap");
  assert.ok(data.overflow.every((value) => value <= 1), `overflow ${data.overflow}`);
  assert.equal(data.markdown, markdown);
  assert.equal(data.text.join("").includes("inline code"), true);
  assert.ok(data.kpBlocks >= 1);
});

scenario("knuth-plass survives editing and undo with source offsets", async (page) => {
  const markdown = `${longParagraph} End marker.`;
  await page.setMarkdown(markdown);
  await page.evaluate(`document.activeElement && document.activeElement.blur()`);
  await tick(160);
  await page.setSelection(0, markdown.length);
  await page.typeChar("!");
  await tick(120);
  const edited = await page.state();
  assert.equal(edited.markdown, `${markdown}!`);
  assert.equal(edited.dom[0], `${markdown}!`);
  assert.ok(
    await page.evaluate(`document.querySelector(".ne-block.ne-paragraph").classList.contains("ne-kp-block")`),
  );
  await page.pressKey("z", "KeyZ", 90, 2);
  await tick(120);
  const undone = await page.state();
  assert.equal(undone.markdown, markdown);
  assert.equal(undone.dom[0], markdown);
  assert.ok(
    await page.evaluate(`document.querySelector(".ne-block.ne-paragraph").classList.contains("ne-kp-block")`),
  );
});

export { scenarios };
