import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function reset(page) {
  await page.evaluate(`(() => {
    window.__kulangsu.editor.updateSettings({
      codeLineWrap: true, codeIndentSize: 4, defaultCodeLanguage: "",
      autoCodeLanguage: "never", codeLanguagePicker: true, autoCorrect: false,
      autoPair: true, htmlTagAutocomplete: true,
      smartQuotes: false, smartDashes: false, smartPunctuationMode: "input",
      focusMode: false, focusScope: "paragraph", typewriterMode: false,
      spellcheck: false, preserveLineBreaks: true, preserveWhitespace: true,
      strictMode: true, mathNumbering: "none", mathLineBreaks: false,
      headingStyle: "atx", bulletMark: "-", orderedMark: ".",
      firstLineIndent: false, inlineMath: true, subscript: true,
      superscript: true, highlight: true, githubAlerts: true, diagrams: true,
      autolink: true, latexDelimiters: true, codeBlockMath: true,
    });
    window.__kulangsu.theme.clear();
    window.__kulangsu.theme.clearUser();
    return true;
  })()`);
  await tick(25);
}

scenario("inline html renders paired tags with markers and raw fallbacks", async (page) => {
  await reset(page);
  const markdown = "Text <mark>**bold**</mark> and <kbd>Ctrl</kbd> and <u>under</u>";
  await page.setMarkdown(markdown);
  await page.setSelection(0, 0);
  await tick(80);
  await page.invariant("paired inline html");
  const info = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const tokens = Array.from(block.querySelectorAll(".ne-token.ne-html.md-html-inline"));
    const first = tokens[0];
    const markers = Array.from(first?.querySelectorAll(":scope > .ne-meta.ne-marker") ?? []);
    const mark = first?.querySelector("mark");
    const strong = first?.querySelector("strong");
    return {
      tokens: tokens.length,
      mdInline: first?.getAttribute("md-inline") ?? "",
      markers: markers.map((item) => item.textContent),
      markText: mark?.textContent ?? "",
      strongWeight: strong ? getComputedStyle(strong).fontWeight : "",
      kbd: Boolean(block.querySelector(".ne-token.ne-html kbd")),
      underline: Boolean(block.querySelector(".ne-token.ne-html u")),
      source: block.textContent,
    };
  })()`);
  assert.equal(info.tokens, 3);
  assert.equal(info.mdInline, "html_inline");
  assert.deepEqual(info.markers, ["<mark>", "</mark>"]);
  assert.equal(info.markText, "**bold**");
  assert.equal(info.strongWeight, "700");
  assert.equal(info.kbd, true);
  assert.equal(info.underline, true);
  assert.equal(info.source, markdown);

  await page.setMarkdown("bad <span>unclosed and </b> stray");
  await page.setSelection(0, 0);
  await tick(60);
  await page.invariant("raw inline html fallback");
  const raw = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const rawTokens = Array.from(block.querySelectorAll(".ne-token.ne-html.md-raw-inline"));
    return {
      count: rawTokens.length,
      texts: rawTokens.map((item) => item.textContent),
      opacity: rawTokens[0] ? getComputedStyle(rawTokens[0].querySelector(".md-raw-inline")).opacity : "",
    };
  })()`);
  assert.equal(raw.count, 2);
  assert.deepEqual(raw.texts, ["<span>", "</b>"]);
  assert.ok(parseFloat(raw.opacity) < 0.8);

  await page.setMarkdown("<span></span>");
  await page.setSelection(0, 0);
  await tick(60);
  const empty = await page.evaluate(
    `Boolean(document.querySelector(".ne-token.ne-html.md-raw-inline"))`,
  );
  assert.equal(empty, true);

  await page.setMarkdown('Text <img src="x.png" alt="pic" /> ok');
  await page.setSelection(0, 0);
  await tick(60);
  const image = await page.evaluate(`(() => {
    const host = document.querySelector(".ne-token.ne-html .ne-html-host");
    return {
      host: Boolean(host),
      img: Boolean(host?.shadowRoot?.querySelector("img")),
    };
  })()`);
  assert.equal(image.host, true);
  assert.equal(image.img, true);

  await page.setMarkdown("a <mark>hi</mark> b");
  await page.setSelection(0, 9);
  await tick(60);
  await page.typeChar("X");
  await tick(80);
  const edited = await page.invariant("edit inside inline html");
  assert.equal(edited.markdown, "a <mark>hXi</mark> b");
  assert.equal(
    await page.evaluate(`Boolean(document.querySelector(".ne-token.ne-html mark"))`),
    true,
  );
});

scenario("inline html expands markers when the caret enters the token", async (page) => {
  await reset(page);
  const markdown = "Text <mark>**hi**</mark> end";
  await page.setMarkdown(markdown);
  await page.setSelection(0, 9);
  await tick(80);
  await page.invariant("expanded inline html");
  const expanded = await page.evaluate(`(() => {
    const token = document.querySelector(".ne-token.ne-html.md-html-inline");
    const markers = Array.from(token?.querySelectorAll(":scope > .ne-meta.ne-marker") ?? []);
    return {
      expanded: token?.classList.contains("ne-expanded") ?? false,
      displays: markers.map((item) => getComputedStyle(item).display),
      markerColor: markers[0] ? getComputedStyle(markers[0]).color : "",
      strong: Boolean(token?.querySelector("strong")),
    };
  })()`);
  assert.equal(expanded.expanded, true);
  assert.equal(expanded.displays.every((value) => value === "inline"), true);
  assert.equal(expanded.strong, true);

  await page.setSelection(0, 0);
  await tick(60);
  const collapsed = await page.evaluate(`(() => {
    const token = document.querySelector(".ne-token.ne-html.md-html-inline");
    const marker = token?.querySelector(":scope > .ne-meta.ne-marker");
    return {
      expanded: token?.classList.contains("ne-expanded") ?? false,
      width: marker ? getComputedStyle(marker).width : "",
      overflow: marker ? getComputedStyle(marker).overflow : "",
    };
  })()`);
  assert.equal(collapsed.expanded, false);
  assert.equal(collapsed.width, "0px");
  assert.equal(collapsed.overflow, "hidden");
});

scenario("runtime injected styles copy the page CSP nonce", async (page) => {
  await reset(page);
  await page.evaluate(`(() => {
    const marker = document.createElement("script");
    marker.setAttribute("nonce", "nonce-test");
    marker.textContent = "";
    document.head.append(marker);
    window.__kulangsu.theme.applyCss(".ne-editor { color: inherit; }");
    window.__kulangsu.theme.applyUser(".ne-editor { background: transparent; }");
    const fence = String.fromCharCode(96).repeat(3);
    const markdown = [
      "Inline $x^2$.",
      "",
      "<div>html</div>",
      "",
      fence + "mermaid",
      "graph LR",
      "  A --> B",
      fence,
    ].join(String.fromCharCode(10));
    window.__kulangsu.editor.setMarkdown(markdown);
    window.__kulangsu.editor.showReview("changed");
    return true;
  })()`);
  await tick(450);
  const nonces = await page.evaluate(`(() => {
    const read = (el) => el ? (el.nonce || el.getAttribute("nonce") || "") : "missing";
    return {
      theme: read(document.getElementById("kulangsu-theme-style")),
      user: read(document.getElementById("kulangsu-user-style")),
      review: read(document.getElementById("ne-review-style")),
      math: read(document.querySelector(".ne-math-host")?.shadowRoot?.querySelector("style")),
      html: read(document.querySelector(".ne-html-host")?.shadowRoot?.querySelector("style")),
      mermaid: read(document.querySelector(".ne-mermaid-host")?.shadowRoot?.querySelector("style")),
    };
  })()`);
  for (const name of ["theme", "user", "review", "math", "html", "mermaid"]) {
    assert.equal(nonces[name], "nonce-test", `${name} style nonce`);
  }
});

scenario("backward drag selection crosses inline math without breaking", async (page) => {
  await reset(page);
  const markdown = "Bold, italic, code, and $x^2$ render in the editor.";
  await page.setMarkdown(markdown);
  await page.evaluate(`document.activeElement && document.activeElement.blur()`);
  await tick(220);
  const geometry = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const host = block.querySelector(".ne-math-host");
    const hostRect = host.getBoundingClientRect();
    const blockRect = block.getBoundingClientRect();
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    let lastText = null;
    while (node) {
      if (!node.parentElement?.closest(".ne-meta")) lastText = node;
      node = walker.nextNode();
    }
    const range = document.createRange();
    const pos = Math.max(0, lastText.data.lastIndexOf("editor"));
    range.setStart(lastText, pos + 2);
    range.setEnd(lastText, pos + 3);
    const rect = range.getBoundingClientRect();
    return {
      startX: rect.left + rect.width / 2,
      endX: blockRect.left + 10,
      y: rect.top + rect.height / 2,
      hostLeft: hostRect.left,
    };
  })()`);
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mousePressed", x: geometry.startX, y: geometry.y,
    button: "left", buttons: 1, clickCount: 1,
  });
  const steps = 24;
  for (let index = 1; index <= steps; index += 1) {
    const x = geometry.startX +
      (geometry.endX - geometry.startX) * index / steps;
    await page.cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved", x, y: geometry.y, button: "left", buttons: 1,
    });
  }
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseReleased", x: geometry.endX, y: geometry.y,
    button: "left", buttons: 0, clickCount: 1,
  });
  await tick(140);
  const current = await page.invariant("drag across inline math");
  assert.equal(current.markdown, markdown);
  const selection = current.selection;
  assert.ok(selection.anchor > selection.head, "backward drag keeps direction");
  const mathStart = markdown.indexOf("$x^2$");
  const mathEnd = mathStart + "$x^2$".length;
  assert.ok(selection.head < mathStart, "selection starts before inline math");
  assert.ok(selection.anchor > mathEnd, "selection ends after inline math");
  assert.ok(
    selection.anchor >= markdown.indexOf("editor") + 2,
    "selection reaches the word after inline math",
  );
  const dom = await page.evaluate(`(() => {
    const token = document.querySelector(".ne-token.ne-inlineMath");
    const sel = getSelection();
    return {
      expanded: token?.classList.contains("ne-expanded") ?? false,
      source: token?.querySelector(".ne-content.ne-math-source")?.textContent ?? "",
      domText: sel ? sel.toString() : "",
      direction: sel && sel.anchorNode && sel.focusNode
        ? (() => {
            const range = document.createRange();
            range.setStart(sel.anchorNode, sel.anchorOffset);
            range.setEnd(sel.focusNode, sel.focusOffset);
            return sel.anchorNode === sel.focusNode
              ? (sel.anchorOffset > sel.focusOffset ? "backward" : "forward")
              : "";
          })()
        : "",
    };
  })()`);
  assert.equal(dom.expanded, true);
  assert.equal(dom.source, "x^2");
  assert.ok(dom.domText.includes("$x^2$"));
  assert.ok(dom.domText.includes("render in the ed"));
});

scenario("raw math and html block checkmarks finish editing and advance selection", async (page) => {
  await reset(page);
  const markdown = "$$\nx+1\n$$\n\nafter";
  await page.setMarkdown(markdown);
  await page.setSelection(0, 3);
  await tick(100);
  const active = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-math");
    const ok = block?.querySelector(".md-rawblock-tooltip-ok-btn");
    return {
      editing: block?.classList.contains("md-rawblock-on-edit") ?? false,
      ok: Boolean(ok),
      okDisplay: ok ? getComputedStyle(ok).display : "",
    };
  })()`);
  assert.equal(active.editing, true);
  assert.equal(active.ok, true);
  assert.notEqual(active.okDisplay, "none");
  await page.evaluate(
    `document.querySelector(".md-rawblock-tooltip-ok-btn").click()`,
  );
  await tick(120);
  await page.invariant("math checkmark committed");
  let current = await page.invariant("after math checkmark");
  assert.equal(current.markdown, markdown);
  assert.equal(current.blocks[current.blocks.findIndex((b) => b.id === current.selection.blockId)].source, "after");
  const resting = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-math");
    return {
      editing: block?.classList.contains("md-rawblock-on-edit") ?? false,
      preview: Boolean(block?.querySelector(".ne-math-host")),
      ok: Boolean(block?.querySelector(".md-rawblock-tooltip-ok-btn")),
    };
  })()`);
  assert.equal(resting.editing, false);
  assert.equal(resting.preview, true);
  assert.equal(resting.ok, true);

  await page.setMarkdown("$$\nx+1\n$$");
  await page.setSelection(0, 3);
  await tick(100);
  await page.evaluate(
    `document.querySelector(".md-rawblock-tooltip-ok-btn").click()`,
  );
  await tick(100);
  current = await page.invariant("last math checkmark");
  assert.equal(current.blocks.length, 2);
  assert.equal(current.blocks[1].type, "paragraph");
  assert.equal(current.selection.blockId, current.blocks[1].id);
  assert.equal(current.markdown, "$$\nx+1\n$$\n");

  await page.setMarkdown("<div>hi</div>");
  await page.setSelection(0, 5);
  await tick(100);
  const htmlActive = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-html");
    return {
      editing: block?.classList.contains("md-rawblock-on-edit") ?? false,
      panel: Boolean(block?.querySelector(".md-htmlblock-panel")),
      ok: Boolean(block?.querySelector(".md-rawblock-tooltip-ok-btn")),
      label: block?.querySelector(".md-rawblock-tooltip-name")?.getAttribute("data-label") ?? "",
      text: block?.textContent ?? "",
    };
  })()`);
  assert.equal(htmlActive.editing, true);
  assert.equal(htmlActive.panel, true);
  assert.equal(htmlActive.ok, true);
  assert.equal(htmlActive.label, "HTML");
  assert.equal(htmlActive.text, "<div>hi</div>");
  await page.evaluate(
    `document.querySelector(".md-rawblock-tooltip-ok-btn").click()`,
  );
  await tick(100);
  current = await page.invariant("html checkmark committed");
  assert.equal(current.blocks[1].type, "paragraph");
  const htmlRest = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-html");
    return {
      editing: block?.classList.contains("md-rawblock-on-edit") ?? false,
      host: Boolean(block?.querySelector(".ne-html-host")),
    };
  })()`);
  assert.equal(htmlRest.editing, false);
  assert.equal(htmlRest.host, true);

  const htmlDoc = "<div>edit</div>\n\nafter";
  await page.setMarkdown(htmlDoc);
  await page.setSelection(1, 0);
  await tick(70);
  await page.evaluate(
    `document.querySelector(".ne-block.ne-html .md-rawblock-tooltip-edit-btn").click()`,
  );
  await tick(80);
  const entered = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-html");
    return {
      editing: block?.classList.contains("md-rawblock-on-edit") ?? false,
      panel: Boolean(block?.querySelector(".md-htmlblock-panel")),
    };
  })()`);
  assert.equal(entered.editing, true);
  assert.equal(entered.panel, true);
});

scenario("html block edits with highlighted source, edit and ok tooltip and live preview", async (page) => {
  await reset(page);
  const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const html = `<img src="${pixel}" alt="Icon" width="20" />`;
  await page.setMarkdown(`${html}\n\nafter`);
  await page.setSelection(1, 0);
  await tick(100);
  const resting = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-html");
    const tip = block?.querySelector(".md-rawblock-tooltip");
    const edit = block?.querySelector(".md-rawblock-tooltip-edit-btn");
    return {
      host: Boolean(block?.querySelector(".ne-html-host")),
      tooltip: Boolean(tip),
      tooltipDisplay: tip ? getComputedStyle(tip).display : "",
      editIcon: edit ? getComputedStyle(edit, "::before").content : "",
    };
  })()`);
  assert.equal(resting.host, true);
  assert.equal(resting.tooltip, true);
  assert.equal(resting.editIcon, '"</>"');
  const rect = await page.evaluate(`(() => {
    const box = document.querySelector(".ne-block.ne-html").getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  })()`);
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved", x: rect.x, y: rect.y,
  });
  await tick(80);
  const hoverDisplay = await page.evaluate(
    `getComputedStyle(document.querySelector(".ne-block.ne-html .md-rawblock-tooltip")).display`,
  );
  assert.equal(hoverDisplay, "block");

  await page.evaluate(
    `document.querySelector(".ne-block.ne-html .md-rawblock-tooltip-edit-btn").click()`,
  );
  await tick(120);
  const editing = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-html");
    const source = block?.querySelector(".ne-html-source-input");
    const tip = block?.querySelector(".md-rawblock-tooltip");
    const ok = block?.querySelector(".md-rawblock-tooltip-ok-btn");
    const edit = block?.querySelector(".md-rawblock-tooltip-edit-btn");
    const preview = block?.querySelector(".md-htmlblock-preview .ne-html-host");
    const img = preview?.shadowRoot?.querySelector("img");
    const tag = source?.querySelector(".cm-tag");
    const attr = source?.querySelector(".cm-attribute");
    return {
      active: block?.classList.contains("md-rawblock-on-edit") ?? false,
      sourceText: source?.textContent ?? "",
      tagColor: tag ? getComputedStyle(tag).color : "",
      attrColor: attr ? getComputedStyle(attr).color : "",
      okDisplay: ok ? getComputedStyle(ok).display : "",
      editDisplay: edit ? getComputedStyle(edit).display : "",
      tipDisplay: tip ? getComputedStyle(tip).display : "",
      previewSrc: img?.getAttribute("src") ?? "",
      previewAlt: img?.getAttribute("alt") ?? "",
      previewWidth: img?.getAttribute("width") ?? "",
      previewDisplay: preview ? getComputedStyle(preview).display : "",
    };
  })()`);
  assert.equal(editing.active, true);
  assert.equal(editing.sourceText, html);
  assert.ok(editing.tagColor && editing.attrColor);
  assert.notEqual(editing.tagColor, editing.attrColor);
  assert.notEqual(editing.okDisplay, "none");
  assert.equal(editing.editDisplay, "none");
  assert.notEqual(editing.tipDisplay, "none");
  assert.equal(editing.previewSrc, pixel);
  assert.equal(editing.previewAlt, "Icon");
  assert.equal(editing.previewWidth, "20");
  assert.equal(editing.previewDisplay, "block");

  const start = html.indexOf('width="20"') + 'width="'.length;
  await page.setSelection(0, start, start + 2);
  await tick(80);
  await page.typeChar("4");
  await page.typeChar("0");
  await tick(180);
  const current = await page.invariant("html block live edit");
  assert.equal(current.markdown, `${html.replace('width="20"', 'width="40"')}\n\nafter`);
  const live = await page.evaluate(`(() => {
    const img = document.querySelector(".md-htmlblock-preview .ne-html-host")?.shadowRoot?.querySelector("img");
    return {
      src: img?.getAttribute("src") ?? "",
      width: img?.getAttribute("width") ?? "",
      sourceText: document.querySelector(".ne-html-source-input")?.textContent ?? "",
    };
  })()`);
  assert.equal(live.src, pixel);
  assert.equal(live.width, "40");
  assert.equal(live.sourceText, html.replace('width="20"', 'width="40"'));

  await page.evaluate(
    `document.querySelector(".ne-block.ne-html .md-rawblock-tooltip-ok-btn").click()`,
  );
  await tick(120);
  const collapsed = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-html");
    const img = block?.querySelector(":scope > .ne-html-host")?.shadowRoot?.querySelector("img");
    return {
      active: block?.classList.contains("md-rawblock-on-edit") ?? false,
      panel: Boolean(block?.querySelector(".md-htmlblock-panel")),
      width: img?.getAttribute("width") ?? "",
    };
  })()`);
  assert.equal(collapsed.active, false);
  assert.equal(collapsed.panel, false);
  assert.equal(collapsed.width, "40");
});

scenario("backspace at raw block start follows Typora fence rules", async (page) => {
  await reset(page);
  await page.setMarkdown("```js\nabc\n```");
  await page.setSelection(0, 6);
  await tick(70);
  await page.pressKey("Backspace", "Backspace", 8);
  await tick(80);
  await page.invariant("code fence back to paragraph");
  let current = await page.invariant("after code backspace");
  assert.equal(current.markdown, "abc");
  assert.equal(current.blocks[0].type, "paragraph");
  assert.equal(current.selection.anchor, 0);

  await page.setMarkdown("```js\na\nb\n```");
  await page.setSelection(0, 6);
  await tick(70);
  await page.pressKey("Backspace", "Backspace", 8);
  await tick(80);
  current = await page.invariant("after multiline code backspace");
  assert.equal(current.markdown, "```js\na\nb\n```");
  assert.equal(current.blocks[0].type, "code");

  await page.setMarkdown("$$\n\n$$");
  await page.setSelection(0, 3);
  await tick(80);
  await page.pressKey("Backspace", "Backspace", 8);
  await tick(80);
  current = await page.invariant("after empty math backspace");
  assert.equal(current.markdown, "");
  assert.equal(current.blocks[0].type, "paragraph");
  assert.equal(current.selection.anchor, 0);

  await page.setMarkdown("$$\nx+1\n$$");
  await page.setSelection(0, 3);
  await tick(80);
  await page.pressKey("Backspace", "Backspace", 8);
  await tick(80);
  current = await page.invariant("after filled math backspace");
  assert.equal(current.markdown, "$$\nx+1\n$$");
  assert.equal(current.blocks[0].type, "math");

  await page.setMarkdown("<div>hi</div>");
  await page.setSelection(0, 0);
  await tick(80);
  await page.pressKey("Backspace", "Backspace", 8);
  await tick(80);
  current = await page.invariant("after html block backspace");
  assert.equal(current.blocks[0].type, "paragraph");
  assert.equal(current.markdown, "<div>hi</div>");
});

scenario("table toolbar mirrors Typora actions, alignment toggle and resize grid", async (page) => {
  await reset(page);
  const markdown = "| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |";
  await page.setMarkdown(markdown);
  await page.setSelection(0, 2);
  await tick(80);
  const toolbar = await page.evaluate(`(() => {
    const bar = document.querySelector(".ne-table-toolbar");
    const table = document.querySelector(".ne-table-grid");
    if (!bar || !table) return null;
    const barRect = bar.getBoundingClientRect();
    const tableRect = table.getBoundingClientRect();
    return {
      cls: bar.className,
      text: bar.textContent,
      above: barRect.bottom <= tableRect.top + 1,
      alignGroup: bar.querySelectorAll(".md-align-gp .ne-table-button").length,
      more: Boolean(bar.querySelector(".md-table-more")),
      deleteTable: Boolean(bar.querySelector(".md-delete-table")),
    };
  })()`);
  assert.ok(toolbar);
  assert.ok(toolbar.cls.includes("ty-table-edit"));
  assert.equal(toolbar.text, "");
  assert.equal(toolbar.above, true);
  assert.equal(toolbar.alignGroup, 3);
  assert.equal(toolbar.more, true);
  assert.equal(toolbar.deleteTable, true);

  await page.setSelection(0, markdown.indexOf("1"));
  await tick(50);
  await page.evaluate(`document.querySelector(".md-table-more").click()`);
  await tick(40);
  const menu = await page.evaluate(`(() => {
    const menu = document.querySelector(".ne-table-menu");
    return {
      display: getComputedStyle(menu).display,
      items: Array.from(menu.querySelectorAll(".ne-table-menu-item")).map(
        (item) => item.getAttribute("data-table-action"),
      ),
    };
  })()`);
  assert.equal(menu.display, "block");
  for (const action of [
    "add-row-above", "add-row", "add-column-left", "add-column",
    "row-up", "row-down", "column-left", "column-right",
    "delete-row", "delete-column", "copy-table", "format-table", "delete-table",
  ]) {
    assert.ok(menu.items.includes(action), action);
  }
  await page.evaluate(
    `document.querySelector('.ne-table-menu-item[data-table-action="add-row-above"]').click()`,
  );
  await tick(80);
  let current = await page.invariant("table add row above");
  assert.equal(current.markdown.split("\n").length, 5);
  assert.equal(current.markdown.split("\n")[2], "|  |  |");

  await page.setMarkdown(markdown);
  await page.setSelection(0, 2);
  await tick(70);
  await page.evaluate(
    `document.querySelector('.ne-table-button[data-table-action="align-center"]').click()`,
  );
  await tick(70);
  let aligned = await page.evaluate(`(() => ({
    line: window.__kulangsu.editor.getMarkdown().split("\\n")[1],
    active: Array.from(document.querySelectorAll(".md-align-gp .ne-table-button"))
      .map((button) => button.classList.contains("active")),
  }))()`);
  assert.ok(aligned.line.includes(":---:"));
  assert.deepEqual(aligned.active, [false, true, false]);
  await page.evaluate(
    `document.querySelector('.ne-table-button[data-table-action="align-center"]').click()`,
  );
  await tick(70);
  current = await page.invariant("table align toggled off");
  assert.equal(current.markdown.split("\n")[1], "| --- | --- |");

  await page.setMarkdown(markdown);
  await page.setSelection(0, 2);
  await tick(70);
  await page.evaluate(`document.querySelector(".md-resize-table").click()`);
  await tick(40);
  const popover = await page.evaluate(`(() => {
    const popover = document.querySelector(".ne-table-resize-popover");
    return {
      display: getComputedStyle(popover).display,
      cells: popover.querySelectorAll(".ne-table-grid-cell").length,
    };
  })()`);
  assert.equal(popover.display, "block");
  assert.equal(popover.cells, 36);
  await page.evaluate(
    `document.querySelector('.ne-table-grid-cell[data-table-rows="3"][data-table-cols="4"]').click()`,
  );
  await tick(80);
  current = await page.invariant("table resized from grid");
  assert.equal(current.markdown.split("\n")[0], "| a | b |  |  |");
  assert.equal(current.markdown.split("\n").length, 4);
});

export { scenarios };
