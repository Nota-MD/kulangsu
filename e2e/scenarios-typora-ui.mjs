import assert from "node:assert/strict";
import { pointerClick, tick } from "./harness.mjs";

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

scenario("pending headings stay editable until Enter and remove prefix on backspace", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  await page.typeChar("#");
  await page.typeChar(" ");
  await page.typeText("Hi");
  let current = await page.invariant("pending heading");
  assert.equal(current.markdown, "# Hi");
  assert.equal(current.blocks[0].type, "paragraph");
  const pending = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const prefix = block.querySelector(".ne-heading-prefix");
    const style = getComputedStyle(block);
    const prefixStyle = getComputedStyle(prefix);
    return {
      cls: block.className,
      level: block.getAttribute("data-heading-level"),
      fontSize: parseFloat(style.fontSize),
      fontWeight: parseInt(style.fontWeight, 10),
      prefixDisplay: prefixStyle.display,
      prefixOpacity: prefixStyle.opacity,
      baseSize: parseFloat(getComputedStyle(document.querySelector("#write")).fontSize),
      text: block.textContent,
    };
  })()`);
  assert.ok(pending.cls.includes("ne-heading-pending"));
  assert.equal(pending.level, "1");
  assert.equal(pending.fontSize, pending.baseSize);
  assert.ok(pending.fontWeight >= 600);
  assert.equal(pending.prefixDisplay, "inline");
  assert.ok(parseFloat(pending.prefixOpacity) < 1);
  assert.equal(pending.text, "# Hi");

  await page.setSelection(0, 2);
  await page.pressKey("Backspace", "Backspace", 8);
  current = await page.invariant("pending prefix removed");
  assert.equal(current.markdown, "Hi");
  assert.equal(current.blocks[0].type, "paragraph");

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  await page.typeChar("#");
  await page.typeChar(" ");
  await page.typeText("Hi");
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("heading committed");
  assert.equal(current.markdown, "# Hi\n\n");
  assert.equal(current.blocks[0].type, "heading");
  assert.equal(current.blocks[2].type, "paragraph");
  assert.equal(current.selection.blockId, current.blocks[2].id);
  const committedSize = await page.evaluate(
    `parseFloat(getComputedStyle(document.querySelector(".ne-block")).fontSize)`,
  );
  assert.ok(committedSize > pending.baseSize);
  await page.typeChar("x");
  current = await page.invariant("after heading");
  assert.equal(current.markdown, "# Hi\n\nx");
});

scenario("expanded inline marks keep formatting and only gray out markers", async (page) => {
  await reset(page);
  await page.setMarkdown("**1**Hi");
  await page.setSelection(0, 5);
  await tick(30);
  const bold = await page.evaluate(`(() => {
    const token = document.querySelector(".ne-token.ne-strong");
    const marker = token.querySelector(".ne-meta");
    const content = token.querySelector(".ne-content");
    return {
      cls: token.className,
      color: getComputedStyle(token).color,
      family: getComputedStyle(token).fontFamily,
      markerDisplay: getComputedStyle(marker).display,
      markerColor: getComputedStyle(marker).color,
      markerOpacity: getComputedStyle(marker).opacity,
      markerWeight: getComputedStyle(marker).fontWeight,
      contentWeight: getComputedStyle(content).fontWeight,
    };
  })()`);
  assert.ok(bold.cls.includes("ne-expanded"));
  assert.notEqual(bold.color, "rgb(107, 79, 158)");
  assert.equal(bold.family.includes("monospace"), false);
  assert.equal(bold.markerDisplay, "inline");
  assert.equal(bold.markerWeight, "400");
  assert.equal(bold.contentWeight, "700");
  assert.ok(parseFloat(bold.markerOpacity) < 1);

  await page.setMarkdown("*1*1");
  await page.setSelection(0, 3);
  await tick(30);
  const italic = await page.evaluate(`(() => {
    const token = document.querySelector(".ne-token.ne-em");
    const marker = token.querySelector(".ne-meta");
    const content = token.querySelector(".ne-content");
    return {
      cls: token.className,
      color: getComputedStyle(token).color,
      markerDisplay: getComputedStyle(marker).display,
      markerStyle: getComputedStyle(marker).fontStyle,
      contentStyle: getComputedStyle(content).fontStyle,
    };
  })()`);
  assert.ok(italic.cls.includes("ne-expanded"));
  assert.notEqual(italic.color, "rgb(107, 79, 158)");
  assert.equal(italic.markerDisplay, "inline");
  assert.equal(italic.markerStyle, "normal");
  assert.equal(italic.contentStyle, "italic");

  await page.setMarkdown("`code`");
  await page.setSelection(0, 3);
  await tick(30);
  const code = await page.evaluate(`(() => {
    const token = document.querySelector(".ne-token.ne-code");
    const marker = token.querySelector(".ne-meta");
    const content = token.querySelector(".ne-content");
    return {
      cls: token.className,
      markerDisplay: getComputedStyle(marker).display,
      content: content.textContent,
      tag: token.tagName,
    };
  })()`);
  assert.ok(code.cls.includes("ne-expanded"));
  assert.equal(code.markerDisplay, "inline");
  assert.equal(code.content, "code");
  assert.equal(code.tag, "CODE");
});

scenario("ime commit survives an immediate enter and keeps the composed text", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  await page.cdp.send("Input.imeSetComposition", {
    text: "ni hao",
    selectionStart: 6,
    selectionEnd: 6,
  });
  await tick(40);
  await page.cdp.send("Input.insertText", { text: "\u4f60\u597d" });
  await page.pressKey("Enter", "Enter", 13);
  await tick(120);
  let current = await page.invariant("ime commit then enter");
  assert.equal(current.markdown, "\u4f60\u597d");
  assert.equal(current.blocks.length, 1);
  await page.pressKey("Enter", "Enter", 13);
  await tick(60);
  current = await page.invariant("paragraph after composed text");
  assert.equal(current.markdown, "\u4f60\u597d\n\n");
  const height = await page.evaluate(
    `document.querySelectorAll(".ne-block")[1].getBoundingClientRect().height`,
  );
  assert.equal(height, 0);
  await page.typeText("world");
  current = await page.invariant("typed after composed text");
  assert.equal(current.markdown, "\u4f60\u597d\n\nworld");
});

scenario("inline markers keep source order across pointer clicks", async (page) => {
  await reset(page);
  await page.setMarkdown("**1**nihao");
  await page.setSelection(0, 6);
  await tick(40);
  let current = await page.state();
  assert.equal(current.expanded.length, 0);
  const point = await page.evaluate(`(() => {
    const content = document.querySelector(".ne-token.ne-strong .ne-content");
    const range = document.createRange();
    range.selectNodeContents(content);
    const rect = range.getBoundingClientRect();
    return { x: rect.x + rect.width + 1, y: rect.y + rect.height / 2 };
  })()`);
  await pointerClick(page, point);
  await tick(80);
  current = await page.state();
  assert.equal(current.selection.anchor, 5, "first click lands after closing markers");
  assert.equal(current.expanded.length, 1);
  const closing = await page.evaluate(`(() => {
    const markers = Array.from(
      document.querySelectorAll(".ne-token.ne-strong > .ne-meta.ne-marker"),
    );
    const target = markers[1];
    const rect = target.getBoundingClientRect();
    return {
      x: rect.x + rect.width * 0.5,
      y: rect.y + rect.height / 2,
      display: getComputedStyle(target).display,
    };
  })()`);
  assert.equal(closing.display, "inline");
  await pointerClick(page, { x: closing.x, y: closing.y });
  await tick(80);
  current = await page.state();
  assert.equal(current.selection.anchor, 4, "second click enters the closing star pair");
  assert.equal(current.expanded.length, 1);
  const inside = await page.evaluate(`(() => {
    const selection = window.getSelection();
    const node = selection?.anchorNode;
    return {
      offset: selection?.anchorOffset,
      marker: Boolean(node?.parentElement?.closest(".ne-meta.ne-marker")),
      text: node?.textContent ?? "",
    };
  })()`);
  assert.equal(inside.marker, true);
  assert.equal(inside.offset, 1);
  assert.equal(inside.text, "**");
});

scenario("inline math shows source markers, floating preview and rendered suggestions", async (page) => {
  await reset(page);
  await page.setMarkdown("$x^2$");
  await page.setSelection(0, 2);
  await tick(260);
  const preview = await page.evaluate(`(() => {
    const token = document.querySelector(".ne-token.ne-inlineMath");
    const marker = token?.querySelector(".ne-meta.ne-marker");
    const card = document.querySelector(".ne-math-preview-floating");
    const host = card?.querySelector(".ne-math-preview-host");
    return {
      tokenCls: token?.className ?? "",
      markerDisplay: marker ? getComputedStyle(marker).display : "",
      cardCls: card?.className ?? "",
      display: card ? getComputedStyle(card).display : "",
      svg: Boolean(host?.shadowRoot?.querySelector("svg")),
      source: token?.querySelector(".ne-math-source")?.textContent ?? "",
    };
  })()`);
  assert.ok(preview.tokenCls.includes("ne-expanded"));
  assert.equal(preview.markerDisplay, "inline");
  assert.ok(preview.cardCls.includes("ne-math-preview-visible"));
  assert.equal(preview.display, "flex");
  assert.equal(preview.svg, true);
  assert.equal(preview.source, "x^2");

  await page.setSelection(0, 0);
  await tick(120);
  const leftEdge = await page.evaluate(`(() => {
    const card = document.querySelector(".ne-math-preview-floating");
    return { display: getComputedStyle(card).display, hostCls: card.querySelector(".ne-math-preview-host").className };
  })()`);
  assert.equal(leftEdge.display, "flex");
  assert.equal(leftEdge.hostCls.includes("ne-math-host"), true);

  await page.setMarkdown("a $x^2$");
  await page.setSelection(0, 0);
  await tick(120);
  const hidden = await page.evaluate(`(() => {
    const card = document.querySelector(".ne-math-preview-floating");
    return { display: getComputedStyle(card).display, hostCls: card.querySelector(".ne-math-preview-host").className };
  })()`);
  assert.equal(hidden.display, "none");
  assert.equal(hidden.hostCls.includes("ne-math-host"), false);

  await page.setMarkdown("$x$");
  await page.setSelection(0, 2);
  await page.typeChar("\\");
  await page.typeChar("L");
  await page.typeChar("a");
  await tick(120);
  const popup = await page.evaluate(`(() => {
    const box = document.querySelector("#ne-math-suggest");
    const row = box?.querySelector("li");
    const sample = row?.querySelector(".ne-math-suggest-sample");
    return {
      shown: box?.classList.contains("ty-show") ?? false,
      rowDisplay: row ? getComputedStyle(row).display : "",
      sampleDisplay: sample ? getComputedStyle(sample).display : "",
      svg: Boolean(sample?.querySelector("mjx-container svg")),
      commands: Array.from(box?.querySelectorAll("li[data-command]") ?? []).map(
        (item) => item.getAttribute("data-command"),
      ),
    };
  })()`);
  assert.equal(popup.shown, true);
  assert.equal(popup.rowDisplay, "flex");
  assert.equal(popup.sampleDisplay, "flex");
  assert.equal(popup.svg, true);
  assert.ok(popup.commands.includes("\\LaTeX"));
  await page.pressKey("Escape", "Escape", 27);
  await tick(30);
  const stillPreview = await page.evaluate(
    `Boolean(document.querySelector(".ne-math-preview-floating.ne-math-preview-visible"))`,
  );
  assert.equal(stillPreview, true);
});

scenario("math blocks enter editing on double dollar with numbered source and live preview", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  await page.typeChar("$");
  await page.typeChar("$");
  await page.pressKey("Enter", "Enter", 13);
  await tick(80);
  let current = await page.invariant("math block created");
  assert.equal(current.blocks[0].type, "math");
  assert.equal(current.markdown, "$$\n\n$$");
  assert.equal(current.selection.anchor, 3);
  const empty = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-math");
    const preview = block.querySelector(".md-mathjax-preview");
    return {
      fences: Array.from(block.querySelectorAll(".md-rawblock-before, .md-rawblock-after")).map(
        (row) => row.textContent,
      ),
      numbers: Array.from(block.querySelectorAll(".CodeMirror-linenumber")).map(
        (row) => row.getAttribute("data-line-number"),
      ),
      label: block.querySelector(".md-rawblock-tooltip-name")?.getAttribute("data-label") ?? "",
      emptySource: preview?.getAttribute("data-math-source") ?? "",
      emptySvg: Boolean(preview?.shadowRoot?.querySelector("svg")),
      text: block.textContent,
    };
  })()`);
  assert.deepEqual(empty.fences, ["$$", "$$"]);
  assert.deepEqual(empty.numbers, ["1"]);
  assert.equal(empty.label, "Math");
  assert.equal(empty.emptySource, "<Empty \\space Math \\space Block>");
  assert.equal(empty.emptySvg, true);
  assert.equal(empty.text, "$$\n\n$$");

  for (const char of "x+1") await page.typeChar(char);
  await tick(260);
  current = await page.invariant("math block typed");
  assert.equal(current.markdown, "$$\nx+1\n$$");
  const filled = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-math");
    const preview = block.querySelector(".ne-math-block-preview .md-mathjax-preview");
    return {
      previewHost: preview?.classList.contains("ne-math-host") ?? false,
      svg: Boolean(preview?.shadowRoot?.querySelector("svg")),
      text: block.textContent,
    };
  })()`);
  assert.equal(filled.previewHost, true);
  assert.equal(filled.svg, true);
  assert.equal(filled.text, "$$\nx+1\n$$");

  await page.setMarkdown("$$\nx+1\n$$\n\nafter");
  await page.setSelection(2, 1);
  await tick(260);
  const resting = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-math");
    const host = block.querySelector(".ne-math-host");
    return {
      rendered: Boolean(host?.shadowRoot?.querySelector("svg")),
      preview: Boolean(block.querySelector(".ne-math-block-preview")),
      text: block.textContent,
    };
  })()`);
  assert.equal(resting.rendered, true);
  assert.equal(resting.preview, false);
  assert.equal(resting.text, "$$\nx+1\n$$");
});

scenario("fenced math blocks edit and preview their inner source only", async (page) => {
  await reset(page);
  const markdown = "```math\n\\LaTeX\n```";
  await page.setMarkdown(markdown);
  await page.setSelection(0, 8);
  await tick(260);
  const active = await page.invariant("fenced math active");
  assert.equal(active.blocks[0].type, "code");
  const editing = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const preview = block.querySelector(".ne-math-block-preview");
    const host = preview?.querySelector(".ne-edit-preview-host");
    const bt = String.fromCharCode(96).repeat(3);
    return {
      text: block.textContent,
      hiddenFences: Array.from(block.querySelectorAll(".ne-fence")).map((row) => row.textContent),
      numbers: Array.from(block.querySelectorAll(".CodeMirror-linenumber")).map((row) => row.getAttribute("data-line-number")),
      align: getComputedStyle(block.querySelector(".CodeMirror-line")).textAlign,
      advanced: block.classList.contains("md-fences-advanced"),
      mathClass: block.classList.contains("md-fences-math"),
      label: preview?.querySelector(".md-fences-adv-panel-header")?.getAttribute("data-label") ?? "",
      source: host?.getAttribute("data-math-source") ?? "",
      svg: Boolean(host?.shadowRoot?.querySelector("svg")),
      literalFence: Boolean(host?.shadowRoot?.innerHTML.includes(bt)),
    };
  })()`);
  assert.equal(editing.text, markdown);
  assert.deepEqual(editing.hiddenFences, ["```math\n", "```"]);
  assert.deepEqual(editing.numbers, ["1"]);
  assert.equal(editing.align, "left");
  assert.equal(editing.advanced, true);
  assert.equal(editing.mathClass, true);
  assert.equal(editing.label, "math");
  assert.equal(editing.source, "\\LaTeX");
  assert.equal(editing.svg, true);
  assert.equal(editing.literalFence, false);

  await page.setMarkdown("```math\n\\LaTeX\n```\n\nafter");
  await page.setSelection(2, 1);
  await tick(260);
  const resting = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const host = block.querySelector(".ne-math-host");
    const bt = String.fromCharCode(96).repeat(3);
    return {
      text: block.textContent,
      editor: Boolean(block.querySelector(".CodeMirror")),
      svg: Boolean(host?.shadowRoot?.querySelector("svg")),
      literalFence: Boolean(host?.shadowRoot?.innerHTML.includes(bt)),
    };
  })()`);
  assert.equal(resting.text, "```math\n\\LaTeX\n```");
  assert.equal(resting.editor, false);
  assert.equal(resting.svg, true);
  assert.equal(resting.literalFence, false);
});

scenario("active fenced math preview refreshes while typing", async (page) => {
  await reset(page);
  await page.setMarkdown("```math\n\n```");
  await page.setSelection(0, 8);
  await tick(220);
  await page.typeText("\\LaTeX");
  await tick(280);
  const first = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block.ne-code");
    const host = block.querySelector(".md-fences-math-panel .ne-edit-preview-host");
    return {
      source: host?.getAttribute("data-math-source") ?? "",
      svg: Boolean(host?.shadowRoot?.querySelector("svg")),
      editor: Boolean(block.querySelector(".CodeMirror-focused")),
    };
  })()`);
  assert.equal(first.source, "\\LaTeX");
  assert.equal(first.svg, true);
  assert.equal(first.editor, true);

  await page.typeText("x^2");
  await tick(280);
  const second = await page.evaluate(`(() => {
    const host = document.querySelector(".md-fences-math-panel .ne-edit-preview-host");
    return {
      source: host?.getAttribute("data-math-source") ?? "",
      svg: Boolean(host?.shadowRoot?.querySelector("svg")),
      markdown: window.__kulangsu.editor.getMarkdown(),
    };
  })()`);
  assert.equal(second.source, "\\LaTeXx^2");
  assert.equal(second.svg, true);
  assert.equal(second.markdown, "```math\n\\LaTeXx^2\n```");
});

scenario("fenced math error messages stay readable", async (page) => {
  await reset(page);
  await page.setMarkdown("```math\n\\LaTeX\\text\n```");
  await page.setSelection(0, 8);
  await tick(320);
  const error = await page.evaluate(`(() => {
    const host = document.querySelector(".md-fences-math-panel .ne-edit-preview-host");
    const rect = host?.shadowRoot?.querySelector('g[data-mml-node="merror"] > rect[data-background]');
    const text = host?.shadowRoot?.querySelector('g[data-mml-node="merror"] text');
    return {
      error: host?.getAttribute("data-math-error") ?? "",
      message: host?.shadowRoot?.textContent?.includes("Missing argument for") ?? false,
      rectFill: rect ? getComputedStyle(rect).fill : "",
      textFill: text ? getComputedStyle(text).fill : "",
    };
  })()`);
  assert.equal(error.error, "true");
  assert.equal(error.message, true);
  assert.notEqual(error.rectFill, error.textFill);
  assert.notEqual(error.rectFill, "rgb(198, 40, 40)");
  assert.equal(error.textFill, "rgb(198, 40, 40)");
});

scenario("diagram blocks show numbered source, preview box and empty state while editing", async (page) => {
  await reset(page);
  const markdown = "```mermaid\ngraph TD; A-->B\n```";
  await page.setMarkdown(markdown);
  await page.setSelection(0, 12);
  await tick(320);
  const editing = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const preview = block.querySelector(".ne-diagram-block-preview");
    const host = preview?.querySelector(".ne-edit-preview-host");
    return {
      text: block.textContent,
      lines: block.querySelectorAll(".CodeMirror-linenumber").length,
      label: preview?.querySelector(".md-fences-adv-panel-header")?.getAttribute("data-label") ?? "",
      host: Boolean(host?.classList.contains("ne-mermaid-host")),
      svg: Boolean(host?.shadowRoot?.querySelector("svg")),
    };
  })()`);
  assert.equal(editing.text, markdown);
  assert.ok(editing.lines >= 1);
  assert.equal(editing.label, "mermaid");
  assert.equal(editing.host, true);
  assert.equal(editing.svg, true);

  await page.setMarkdown("```mermaid\n\n```");
  await page.setSelection(0, 12);
  await tick(80);
  const empty = await page.evaluate(`(() => {
    const preview = document.querySelector(".ne-diagram-block-preview");
    return {
      label: preview?.querySelector(".md-fences-adv-panel-header")?.getAttribute("data-label") ?? "",
      empty: preview?.querySelector(".ne-edit-preview-empty")?.getAttribute("data-empty") ?? "",
      host: Boolean(preview?.querySelector(".ne-edit-preview-host")),
    };
  })()`);
  assert.equal(empty.label, "mermaid");
  assert.equal(empty.empty, "Empty Diagram");
  assert.equal(empty.host, false);
});


scenario("escaped backslash stays visible next to inline math dollar", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  await page.typeChar("$");
  await page.typeChar("\\");
  await tick(120);
  let current = await page.invariant("escaped backslash");
  assert.equal(current.markdown, "$\\$");
  const view = await page.evaluate(`(() => {
    const token = document.querySelector(".ne-token.ne-escape");
    const meta = token?.querySelector(".ne-meta");
    return {
      cls: token?.className ?? "",
      slash: meta?.textContent ?? "",
      display: meta ? getComputedStyle(meta).display : "",
    };
  })()`);
  assert.ok(view.cls.includes("ne-expanded"));
  assert.equal(view.slash, "\\");
  assert.notEqual(view.display, "none");
});

scenario("webkit composition prune keeps committed text and caret", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  const simulated = await page.evaluate(`(() => {
    const root = document.querySelector(".ne-editor");
    const block = document.querySelector(".ne-block");
    const preedit = document.createTextNode("ni hao");
    block.replaceChildren(preedit);
    const range = document.createRange();
    range.setStart(preedit, 6);
    range.collapse(true);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    root.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    root.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: "ni hao" }));
    const input = (type, inputType, data) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "inputType", { value: inputType });
      Object.defineProperty(event, "isComposing", { value: true });
      if (data !== undefined) Object.defineProperty(event, "data", { value: data });
      return event;
    };
    root.dispatchEvent(input("beforeinput", "deleteCompositionText"));
    block.remove();
    root.insertBefore(document.createElement("br"), null);
    root.dispatchEvent(input("input", "deleteCompositionText"));
    root.dispatchEvent(input("beforeinput", "insertFromComposition", "\\u4f60\\u597d"));
    const restored = document.querySelector(".ne-block");
    if (!restored) return { restored: false };
    const committed = document.createTextNode("\\u4f60\\u597d");
    restored.insertBefore(committed, restored.firstChild);
    const caret = document.createRange();
    caret.setStart(committed, 2);
    caret.collapse(true);
    selection.removeAllRanges();
    selection.addRange(caret);
    root.dispatchEvent(input("input", "insertFromComposition", "\\u4f60\\u597d"));
    root.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "\\u4f60\\u597d" }));
    return { restored: true, text: restored.textContent };
  })()`);
  assert.equal(simulated.restored, true);
  assert.equal(simulated.text, "\u4f60\u597d");
  await tick(360);
  let current = await page.invariant("webkit composition prune");
  assert.equal(current.markdown, "\u4f60\u597d");
  assert.equal(current.selection.anchor, 2, "caret stays after committed text");
  const stray = await page.evaluate(`(() => {
    const root = document.querySelector(".ne-editor");
    return Array.from(root.children).filter((item) =>
      !item.classList.contains("ne-block") && item.tagName !== "UL" && item.tagName !== "OL"
    ).map((item) => item.tagName);
  })()`);
  assert.deepEqual(stray, []);
  await page.pressKey("Enter", "Enter", 13);
  await tick(80);
  current = await page.invariant("after commit enter");
  assert.equal(current.markdown, "\u4f60\u597d\n\n");
});

scenario("mixed scripts keep one document line height", async (page) => {
  await reset(page);
  await page.setMarkdown("English line\n\n\u4f60\u597d\n\nMixed \u4f60\u597d text");
  await tick(80);
  const metrics = await page.evaluate(`(() => {
    return Array.from(document.querySelectorAll(".ne-block.ne-paragraph")).map((block) => {
      const style = getComputedStyle(block);
      return {
        lineHeight: style.lineHeight,
        fontSize: parseFloat(style.fontSize),
        height: Math.round(block.getBoundingClientRect().height * 100) / 100,
      };
    });
  })()`);
  assert.equal(metrics.length, 3);
  const lineHeight = metrics[0].lineHeight;
  assert.notEqual(lineHeight, "normal");
  for (const item of metrics) {
    assert.equal(item.lineHeight, lineHeight);
    assert.ok(Math.abs(item.height - parseFloat(lineHeight)) < 0.05);
  }
});

export { scenarios };
