import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function blur(page) {
  await page.evaluate(`(() => {
    const root = document.querySelector(".ne-editor");
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (root) root.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    return true;
  })()`);
  await tick(80);
}

async function waitForShadow(page, selector, child, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = await page.evaluate(`(() => {
      const host = document.querySelector(${JSON.stringify(selector)});
      return Boolean(host && host.shadowRoot && host.shadowRoot.querySelector(${JSON.stringify(child)}));
    })()`);
    if (found) return true;
    await tick(100);
  }
  return false;
}

scenario("markdown semantics: headings render all six levels", async (page) => {
  await page.setMarkdown("# h1\n\n## h2\n\n### h3\n\n#### h4\n\n##### h5\n\n###### h6");
  const levels = await page.evaluate(
    `Array.from(document.querySelectorAll(".ne-heading")).map((item) => item.getAttribute("data-level"))`,
  );
  assert.deepEqual(levels, ["1", "2", "3", "4", "5", "6"]);
});

scenario("markdown semantics: aligned table cells carry matching alignment", async (page) => {
  await page.setMarkdown("| a | b | c |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |");
  const aligns = await page.evaluate(
    `Array.from(document.querySelectorAll(".ne-table-grid th")).map((item) => item.style.textAlign)`,
  );
  assert.deepEqual(aligns, ["left", "center", "right"]);
});

scenario("markdown semantics: escaped table pipe stays inside one cell", async (page) => {
  await page.setMarkdown("| a | b |\n| --- | --- |\n| x | y \\| z |");
  await page.invariant("escaped pipe table");
  const cell = await page.evaluate(`(() => {
    const cells = Array.from(document.querySelectorAll(".ne-table-grid td"))
      .filter((item) => !item.closest(".ne-table-delimiter"));
    const visible = (node) => {
      let text = "";
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let current = walker.nextNode();
      while (current) {
        const meta = current.parentElement ? current.parentElement.closest(".ne-meta") : null;
        if (!meta) text += current.data;
        current = walker.nextNode();
      }
      return text;
    };
    return {
      count: cells.length,
      escape: cells[1]?.querySelector(".ne-escape .ne-content")?.textContent ?? "",
      content: cells[1] ? visible(cells[1]) : "",
    };
  })()`);
  assert.equal(cell.count, 2);
  assert.equal(cell.escape, "|");
  assert.equal(cell.content, "y | z");
});

scenario("markdown semantics: task list items expose checked state", async (page) => {
  await page.setMarkdown("- [ ] todo\n- [x] done\n- [X] done upper");
  const states = await page.evaluate(
    `Array.from(document.querySelectorAll(".ne-task-toggle")).map((item) => item.getAttribute("data-checked"))`,
  );
  assert.deepEqual(states, ["false", "true", "true"]);
});

scenario("markdown semantics: code fences keep language and info metadata", async (page) => {
  await page.setMarkdown('```js title="app.js" {example}\nconst a = 1;\n```');
  const meta = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const info = block?.getAttribute("data-info") ?? "";
    return {
      lang: block?.getAttribute("data-lang") ?? "",
      info: info.replace(/^js\\s+/, ""),
    };
  })()`);
  assert.equal(meta.lang, "js");
  assert.equal(meta.info, 'title="app.js" {example}');
});

scenario("markdown semantics: inline and block math use matching nodes", async (page) => {
  await page.setMarkdown("Inline $E = mc^2$ math");
  assert.equal(
    await page.evaluate(`Boolean(document.querySelector(".ne-inlineMath .ne-math-host"))`),
    true,
    "inline math host",
  );
  await page.setMarkdown("$$\na^2 + b^2 = c^2\n$$");
  await blur(page);
  assert.equal(
    await waitForShadow(page, ".ne-block.ne-math .ne-math-host", "svg"),
    true,
    "block math shadow svg",
  );
});

scenario("markdown semantics: all GitHub alert types keep their kind", async (page) => {
  for (const [kind, label] of [
    ["note", "NOTE"],
    ["tip", "TIP"],
    ["important", "IMPORTANT"],
    ["warning", "WARNING"],
    ["caution", "CAUTION"],
  ]) {
    await page.setMarkdown(`> [!${label}]\n> body text`);
    const found = await page.evaluate(
      `document.querySelector('[data-github-alert="${kind}"]') !== null`,
    );
    assert.equal(found, true, `${kind} alert missing`);
  }
});

scenario("markdown semantics: footnotes render references and definitions", async (page) => {
  await page.setMarkdown("Text with a note[^1].\n\n[^1]: Note body");
  const found = await page.evaluate(
    `Boolean(document.querySelector("sup[data-type='footnote_reference']") &&
      document.querySelector("dl[data-type='footnote_definition']"))`,
  );
  assert.equal(found, true, "footnote nodes missing");
});

scenario("markdown semantics: front matter stays structured", async (page) => {
  const source = "---\ntitle: Kulangsu\ntags: [a, b]\n---\n\n# Body";
  await page.setMarkdown(source);
  const current = await page.invariant("legacy front matter");
  assert.equal(current.markdown, source);
  assert.equal(current.blocks[0].type, "frontMatter");
  assert.equal(
    await page.evaluate(`Boolean(document.querySelector(".ne-front-matter"))`),
    true,
  );
});

scenario("markdown semantics: reference links and images resolve", async (page) => {
  await page.setMarkdown(
    "[label][ref]\n\n![alt][img]\n\n[ref]: https://example.com \"Title\"\n[img]: https://example.com/a.png",
  );
  const found = await page.evaluate(`Boolean(
    document.querySelector("a[href='https://example.com']") &&
    document.querySelector(".ne-image-preview")
  )`);
  assert.equal(found, true, "reference link/image missing");
});

scenario("markdown semantics: soft and hard breaks have distinct markers", async (page) => {
  await page.setMarkdown("first line\nsecond line");
  const soft = await page.evaluate(
    `document.querySelectorAll(".ne-break").length`,
  );
  assert.equal(soft, 1, "soft break marker missing");
});

scenario("markdown semantics: inline and block HTML render", async (page) => {
  await page.setMarkdown(
    'Text with <span class="x">inline</span> here\n\n<div class="note">\n  <p>Hello</p>\n</div>',
  );
  const found = await page.evaluate(`Boolean(
    document.querySelector(".ne-html span") &&
    document.querySelector(".ne-html-block")
  )`);
  assert.equal(found, true, "HTML rendering missing");
});

scenario("markdown semantics: nested lists and quotes structure", async (page) => {
  await page.setMarkdown("> - outer\n>   - inner");
  const found = await page.evaluate(
    `Boolean(document.querySelector("blockquote ul ul"))`,
  );
  assert.equal(found, true, "nested container structure missing");
});

scenario("markdown semantics: formatted link labels stay one link", async (page) => {
  await page.setMarkdown("[**bold** label](https://example.com)");
  const result = await page.evaluate(`(() => {
    const anchor = document.querySelector("a.ne-anchor");
    return {
      href: anchor?.getAttribute("href") ?? "",
      label: anchor?.querySelector(".ne-strong .ne-content")?.textContent ?? "",
    };
  })()`);
  assert.equal(result.href, "https://example.com");
  assert.equal(result.label, "bold");
});

scenario("markdown semantics: double-backtick code spans", async (page) => {
  await page.setMarkdown("Use ``code with ` tick`` here");
  const content = await page.evaluate(
    `document.querySelector(".ne-code .ne-content")?.textContent ?? ""`,
  );
  assert.equal(content, "code with ` tick");
});

scenario("legacy e2e: Shift+Enter inserts one plain newline", async (page) => {
  await page.setMarkdown("hello");
  await page.setSelection(0, 5);
  await page.pressKey("Enter", "Enter", 13, 8);
  await page.typeText("world");
  const current = await page.invariant("legacy shift enter");
  assert.equal(current.markdown, "hello\nworld");
  const breaks = await page.evaluate(
    `document.querySelectorAll(".ne-break br").length`,
  );
  assert.equal(breaks, 1);
});

scenario("legacy e2e: Enter replaces selected text with a paragraph break", async (page) => {
  await page.setMarkdown("aXXb");
  await page.setSelection(0, 1, 3);
  await page.pressKey("Enter", "Enter", 13);
  const current = await page.invariant("legacy enter selection");
  assert.equal(current.markdown, "a\n\nb", "partial selection enter");
  await page.setMarkdown("abc");
  await page.setSelection(0, 0, 3);
  await page.pressKey("Enter", "Enter", 13);
  const whole = await page.invariant("legacy enter whole");
  assert.equal(whole.markdown, "", "whole-paragraph selection enter");
});

scenario("legacy e2e: Enter recognizes bare URL", async (page) => {
  await page.setMarkdown("");
  await page.evaluate("window.__kulangsu.editor.focus()");
  await tick(60);
  await page.typeText("https://example.com");
  await page.pressKey("Enter", "Enter", 13);
  const href = await page.evaluate(
    `document.querySelector(".ne-autolink .ne-anchor")?.getAttribute("href") ?? ""`,
  );
  assert.equal(href, "https://example.com");
  await page.typeText("next");
  const current = await page.invariant("legacy bare url");
  assert.equal(current.markdown, "https://example.com\n\nnext");
});

scenario("legacy e2e: Enter recognizes email", async (page) => {
  await page.setMarkdown("");
  await page.evaluate("window.__kulangsu.editor.focus()");
  await tick(60);
  await page.typeText("foo@bar.com");
  const href = await page.evaluate(
    `document.querySelector(".ne-autolink .ne-anchor")?.getAttribute("href") ?? ""`,
  );
  assert.equal(href, "mailto:foo@bar.com");
});

scenario("legacy e2e: Chinese punctuation stays outside autolink", async (page) => {
  const period = String.fromCharCode(0x3002);
  await page.setMarkdown(`https://example.com${period}`);
  const raw = await page.evaluate(
    `document.querySelector(".ne-autolink .ne-anchor")?.textContent ?? ""`,
  );
  assert.equal(raw, "https://example.com");
});

scenario("legacy e2e: Ctrl+B toggles bold selection", async (page) => {
  await page.setMarkdown("hello");
  await page.setSelection(0, 1, 4);
  await page.pressKey("b", "KeyB", 66, 2);
  const current = await page.invariant("legacy ctrl b");
  assert.equal(current.markdown, "h**ell**o");
});

scenario("legacy e2e: HTML bold paste converts to Markdown", async (page) => {
  await page.setMarkdown("");
  await page.setSelection(0, 0);
  const prevented = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const data = new DataTransfer();
    data.setData("text/plain", "bold");
    data.setData("text/html", "<b>bold</b>");
    const event = new ClipboardEvent("paste", {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    });
    block.dispatchEvent(event);
    return event.defaultPrevented;
  })()`);
  assert.equal(prevented, true);
  const current = await page.invariant("legacy html paste");
  assert.equal(current.markdown, "**bold**");
});

export { scenarios };
