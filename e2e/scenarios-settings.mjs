import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function reset(page) {
  await page.evaluate(`(() => {
    window.__kulangsu.editor.updateSettings({
      codeLineWrap: true, codeIndentSize: 4, defaultCodeLanguage: "",
      autoCodeLanguage: "never", codeLanguagePicker: true, autoCorrect: true,
      autoPair: true, htmlTagAutocomplete: true,
      smartQuotes: false, smartDashes: false, smartPunctuationMode: "input",
      smartDoubleQuoteStyle: "curly", smartSingleQuoteStyle: "curly",
      smartDashStyle: "en-em", focusMode: false, focusScope: "paragraph",
      typewriterMode: false, spellcheck: false, preserveLineBreaks: true,
      preserveWhitespace: true, strictMode: true, mathNumbering: "none",
      mathLineBreaks: false, headingStyle: "atx", bulletMark: "-",
      orderedMark: ".", firstLineIndent: false, inlineMath: true,
      subscript: true, superscript: true, highlight: true,
      githubAlerts: true, diagrams: true, autolink: true,
      latexDelimiters: true, codeBlockMath: true,
    });
    window.__kulangsu.theme.clear();
    window.__kulangsu.theme.clearUser();
    return true;
  })()`);
  await tick(30);
}

scenario("auto-correct, markdown styles and first-line indent settings", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  for (const char of "teh ") await page.typeChar(char);
  let current = await page.invariant("auto-correct word");
  assert.equal(current.markdown, "the ");

  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.updateSettings({
      headingStyle: "setext", bulletMark: "*", orderedMark: ")",
      firstLineIndent: true,
    });
    editor.setMarkdown("Title");
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 5);
    return editor.runCommand("h1");
  })()`);
  current = await page.invariant("setext heading style");
  assert.equal(current.markdown, "Title\n===");
  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.setMarkdown("Item");
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 4);
    editor.runCommand("ul");
    return true;
  })()`);
  current = await page.invariant("bullet mark style");
  assert.equal(current.markdown, "* Item");
  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.setMarkdown("Item");
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 4);
    editor.runCommand("ol");
    return true;
  })()`);
  current = await page.invariant("ordered mark style");
  assert.equal(current.markdown, "1) Item");

  await page.setMarkdown("Paragraph text");
  const indent = await page.evaluate(`(() => ({
    root: document.querySelector("#write").classList.contains("ne-first-line-indent"),
    textIndent: getComputedStyle(document.querySelector(".ne-block.ne-paragraph")).textIndent,
  }))()`);
  assert.equal(indent.root, true);
  assert.notEqual(indent.textIndent, "0px");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ firstLineIndent: false })`);
  const cleared = await page.evaluate(
    `document.querySelector("#write").classList.contains("ne-first-line-indent")`,
  );
  assert.equal(cleared, false);
  await reset(page);
});

scenario("focus scope, feature toggles and code language memory work", async (page) => {
  await reset(page);
  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.updateSettings({ focusMode: true, focusScope: "sentence" });
    editor.setMarkdown("One. Two.");
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 6);
    return true;
  })()`);
  await tick(40);
  let current = await page.invariant("sentence focus");
  const dim = await page.evaluate(`(() => ({
    exists: Boolean(document.querySelector(".ne-focus-dim")),
    text: document.querySelector(".ne-focus-dim")?.textContent ?? "",
  }))()`);
  assert.equal(dim.exists, true);
  assert.ok(dim.text.includes("One."));
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ focusScope: "paragraph" })`);
  await tick(40);
  const dimCleared = await page.evaluate(
    `Boolean(document.querySelector(".ne-focus-dim"))`,
  );
  assert.equal(dimCleared, false);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ focusMode: false })`);

  const md = [
    "==mark== ~sub~ ^sup^ $x$ \\\\(y\\\\) https://example.test",
    "",
    "> [!NOTE]",
    "> body",
    "",
    "\`\`\`mermaid",
    "graph TD; A-->B",
    "\`\`\`",
    "",
    "\`\`\`math",
    "x+1",
    "\`\`\`",
  ].join("\n");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({
    highlight: false, subscript: false, superscript: false, inlineMath: false,
    autolink: false, githubAlerts: false, diagrams: false, codeBlockMath: false,
    latexDelimiters: false,
  })`);
  await page.setMarkdown(md);
  current = await page.invariant("features disabled");
  const off = await page.evaluate(`(() => ({
    alert: Boolean(document.querySelector(".md-alert")),
    diagramHost: Boolean(document.querySelector(".ne-diagram-host")),
    mathHost: Boolean(document.querySelector(".ne-math-host")),
    fenceCount: document.querySelectorAll(".md-fences").length,
    codeTypes: window.__kulangsu.editor.getDocument().blocks.filter((b) => b.type === "code").length,
  }))()`);
  assert.equal(off.alert, false);
  assert.equal(off.diagramHost, false);
  assert.equal(off.mathHost, false);
  assert.equal(off.codeTypes, 2);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({
    highlight: true, subscript: true, superscript: true, inlineMath: true,
    autolink: true, githubAlerts: true, diagrams: true, codeBlockMath: true,
    latexDelimiters: true,
  })`);
  await page.setMarkdown(md);
  await tick(200);
  const on = await page.evaluate(`(() => ({
    alert: Boolean(document.querySelector(".md-alert")),
    diagramHost: Boolean(document.querySelector(".ne-diagram-host")),
    mathHost: Boolean(document.querySelector(".ne-math-host")),
  }))()`);
  assert.equal(on.alert, true);
  assert.equal(on.diagramHost, true);
  assert.equal(on.mathHost, true);

  await page.evaluate(`(() => {
    window.__kulangsu.editor.updateSettings({
      autoCodeLanguage: "on-markdown-insert", defaultCodeLanguage: "",
      codeLanguagePicker: false,
    });
    window.__kulangsu.editor.setMarkdown("\`\`\`ts\\nlet x = 1;\\n\`\`\`");
    const block = window.__kulangsu.editor.getDocument().blocks[0];
    window.__kulangsu.editor.setSelection(block.id, 7);
    return true;
  })()`);
  await tick(80);
  const changed = await page.evaluate(`(() => {
    const input = document.querySelector(".ty-cm-lang-input");
    if (!input) return false;
    input.focus();
    input.value = "js";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.blur();
    return true;
  })()`);
  assert.equal(changed, true);
  await tick(80);
  current = await page.invariant("language changed");
  assert.equal(current.markdown.startsWith("\`\`\`js\n"), true);
  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.setMarkdown("");
    editor.focus();
    return true;
  })()`);
  await tick(40);
  for (const char of "\`\`\`") await page.typeChar(char);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("remembered code language");
  assert.equal(current.markdown.startsWith("\`\`\`js\n"), true);
  await reset(page);
});


scenario("auto pair toggle and ctrl bracket indentation work", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ autoPair: false })`);
  for (const char of "(x") await page.typeChar(char);
  let current = await page.invariant("auto pair off");
  assert.equal(current.markdown, "(x");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ autoPair: true })`);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  for (const char of "(x") await page.typeChar(char);
  current = await page.invariant("auto pair on");
  assert.equal(current.markdown, "(x)");

  await page.setMarkdown("- one\n- two");
  await page.setSelection(1, 1);
  await page.pressKey("[", "BracketLeft", 219, 2);
  current = await page.invariant("ctrl bracket indent");
  assert.equal(current.markdown, "- one\n  - two");
  await page.pressKey("]", "BracketRight", 221, 2);
  current = await page.invariant("ctrl bracket outdent");
  assert.equal(current.markdown, "- one\n- two");
  await reset(page);
});

scenario("html tag autocomplete closes tags and supports slash self-close", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  await page.pressKey("<", "Comma", 188);
  await page.typeChar("s");
  await page.typeChar("p");
  await page.typeChar("a");
  await page.typeChar("n");
  await page.pressKey(">", "Period", 190);
  let current = await page.invariant("inline html completion");
  assert.equal(current.markdown, "<span></span>");
  assert.equal(current.selection.anchor, 6);
  await page.typeChar("x");
  current = await page.invariant("typing inside completed tag");
  assert.equal(current.markdown, "<span>x</span>");

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(30);
  await page.pressKey("<", "Comma", 188);
  await page.typeChar("b");
  await page.typeChar("r");
  await page.pressKey("/", "Slash", 191);
  current = await page.invariant("self closing html completion");
  assert.equal(current.markdown, "<br/>");

  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ htmlTagAutocomplete: false })`);
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(30);
  await page.pressKey("<", "Comma", 188);
  await page.typeChar("b");
  await page.pressKey(">", "Period", 190);
  current = await page.invariant("html completion disabled");
  assert.equal(current.markdown, "<b>");
  await reset(page);
});

scenario("typing triple dashes at document start creates front matter on enter", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  for (const char of "---") await page.typeChar(char);
  let current = await page.invariant("triple dash typed");
  assert.equal(current.markdown, "---");
  assert.equal(current.blocks[0].type, "hr");
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("front matter created");
  assert.equal(current.markdown, "---\n\n---");
  assert.equal(current.blocks[0].type, "frontMatter");
  assert.equal(current.selection.anchor, 4);
  await page.typeText("title: Demo");
  current = await page.invariant("front matter typed");
  assert.equal(current.markdown, "---\ntitle: Demo\n---");
  await reset(page);
});

scenario("math command suggestions navigate and insert commands", async (page) => {
  await reset(page);
  await page.setMarkdown("$x$");
  await page.setSelection(0, 2);
  await page.typeChar("\\");
  await tick(50);
  const readPopup = () => page.evaluate(`(() => {
    const box = document.querySelector("#ne-math-suggest");
    return {
      shown: box?.classList.contains("ty-show") ?? false,
      commands: Array.from(box?.querySelectorAll("li[data-command]") ?? []).map(
        (li) => li.getAttribute("data-command"),
      ),
      active: box?.querySelector("li.active")?.getAttribute("data-command") ?? "",
    };
  })()`);
  let popup = await readPopup();
  assert.equal(popup.shown, true);
  assert.ok(popup.commands.includes("\\frac"));
  await page.typeChar("L");
  await page.typeChar("a");
  await tick(40);
  popup = await readPopup();
  assert.equal(popup.shown, true);
  assert.equal(popup.commands[0], "\\land");
  assert.ok(popup.commands.includes("\\LaTeX"));
  await page.pressKey("ArrowDown", "ArrowDown", 40);
  await tick(20);
  popup = await readPopup();
  assert.equal(popup.active, "\\LaTeX");
  await page.pressKey("Enter", "Enter", 13);
  await tick(50);
  let current = await page.invariant("math suggestion insert");
  assert.equal(current.markdown, "$x\\LaTeX$");
  assert.equal((await readPopup()).shown, false);

  await page.setMarkdown("$x$");
  await page.setSelection(0, 2);
  await page.typeChar("\\");
  await page.typeChar("L");
  await page.typeChar("a");
  await tick(40);
  await page.pressKey("ArrowDown", "ArrowDown", 40);
  await page.pressKey("ArrowDown", "ArrowDown", 40);
  await tick(20);
  popup = await readPopup();
  assert.equal(popup.active, "\\lambda");
  await page.pressKey("Enter", "Enter", 13);
  await tick(50);
  current = await page.invariant("math suggestion arrow pick");
  assert.equal(current.markdown, "$x\\lambda$");

  await page.setMarkdown("$$\n\\La\n$$");
  await page.setSelection(0, 6);
  await page.typeChar("T");
  await tick(80);
  popup = await readPopup();
  assert.equal(popup.shown, true);
  assert.equal(popup.active, "\\LaTeX");
  await page.pressKey("Tab", "Tab", 9);
  await tick(50);
  current = await page.invariant("math block suggestion insert");
  assert.equal(current.markdown, "$$\n\\LaTeX\n$$");
  await reset(page);
});


scenario("emoji shortcode completion inserts and renders emoji", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(40);
  await page.typeText(":sm");
  await tick(60);
  const shown = await page.evaluate(`(() => ({
    visible: Boolean(document.querySelector(".ne-emoji-suggest.ty-show")),
    items: Array.from(document.querySelectorAll(".ne-emoji-suggest li")).map((li) => li.getAttribute("data-content")),
  }))()`);
  assert.equal(shown.visible, true);
  assert.equal(shown.items[0], "smile");
  await page.pressKey("ArrowDown", "ArrowDown", 40);
  await page.pressKey("Enter", "Enter", 13);
  await tick(60);
  let current = await page.invariant("emoji completion");
  assert.equal(current.markdown, ":smile:");
  const glyph = await page.evaluate(
    `document.querySelector(".ne-emoji-glyph")?.getAttribute("data-emoji") ?? ""`,
  );
  assert.equal(glyph, String.fromCodePoint(0x1f604));
  await page.setMarkdown("");
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(30);
  await page.typeText(":sm");
  await tick(50);
  await page.pressKey("Escape", "Escape", 27);
  await tick(30);
  const hidden = await page.evaluate(
    `Boolean(document.querySelector(".ne-emoji-suggest.ty-show"))`,
  );
  assert.equal(hidden, false);
  await page.setMarkdown(":grinning_face: :thumbsup:");
  await page.invariant("generated emoji names");
  const generated = await page.evaluate(
    `Array.from(document.querySelectorAll(".ne-emoji-glyph")).map((el) => el.getAttribute("data-emoji"))`,
  );
  assert.deepEqual(generated, [
    String.fromCodePoint(0x1f600),
    String.fromCodePoint(0x1f44d),
  ]);
});

export { scenarios };
