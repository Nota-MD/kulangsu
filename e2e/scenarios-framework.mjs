import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function reset(page) {
  await page.evaluate(`(() => {
    window.__kulangsu.editor.updateSettings({
      codeLineWrap: true, codeIndentSize: 4, defaultCodeLanguage: "",
      smartQuotes: false, smartDashes: false, focusMode: false,
      typewriterMode: false, spellcheck: false, preserveLineBreaks: true,
      preserveWhitespace: true, strictMode: true, mathNumbering: "none",
      mathLineBreaks: false,
    });
    window.__kulangsu.theme.clear();
    window.__kulangsu.theme.clearUser();
    delete window.__kulangsuSaveImage;
    delete window.__kulangsuPickImages;
    delete window.__kulangsuImageAction;
    return true;
  })()`);
  await tick(25);
}

scenario("export bundles CSS imports, rewrites images, renders smart punctuation and print presets", async (page) => {
  await reset(page);
  const markdown = [
    "# Export Pro",
    "",
    "\"It's\" -- test --- done ...",
    "",
    "line one",
    "line two",
    "",
    "`--code--` and ![pic](local.png)",
  ].join("\n");
  const result = await page.evaluate(`(async () => {
    const html = await window.__kulangsu.exportHtml({
      markdown: ${JSON.stringify(markdown)},
      themeUrl: new URL("/e2e/fixtures/theme-main.css", location.href).href,
      exportProfile: "pdf",
      pageSize: "A4",
      pageMargin: "12mm",
      printCss: ".print-probe { color: red; }",
      renderSmartQuotes: true,
      renderSmartDashes: true,
      imageResolver: (src) => "/resolved/" + src,
    });
    const noStyles = await window.__kulangsu.editor.exportHtml({ exportProfile: "html-no-styles" });
    return { html, noStyles };
  })()`);
  const html = result.html;
  assert.ok(html.includes(".import-probe"));
  assert.ok(html.includes(".main-probe"));
  assert.ok(html.includes("/e2e/fixtures/bg.png"));
  assert.equal(html.includes("@import"), false);
  assert.ok(html.includes('data-export-style="print"'));
  assert.ok(html.includes("@page { size: A4; margin: 12mm; }"));
  assert.ok(html.includes(".print-probe"));
  assert.ok(html.includes("for-print"));
  assert.ok(html.includes("ne-export-print"));
  const open = String.fromCharCode(0x201c);
  const close = String.fromCharCode(0x201d);
  const apostrophe = String.fromCharCode(0x2019);
  const enDash = String.fromCharCode(0x2013);
  const emDash = String.fromCharCode(0x2014);
  const ellipsis = String.fromCharCode(0x2026);
  assert.ok(html.includes(`${open}It${apostrophe}s${close}`));
  assert.ok(html.includes(`${enDash} test ${emDash} done ${ellipsis}`));
  assert.ok(html.includes("--code--"));
  assert.ok(html.includes('src="/resolved/local.png"'));
  assert.ok(html.includes("line one line two"));
  assert.equal(result.noStyles.includes("<style"), false);
  assert.equal(result.noStyles.startsWith("<!DOCTYPE html>"), true);

  const yamlExport = await page.evaluate(
    `window.__kulangsu.exportHtml(${JSON.stringify({
      markdown: [
        "---",
        "kulangsu:",
        "  export:",
        "    profile: pdf",
        "    print-css: '.yaml-print { color: blue; }'",
        "    page-size: Letter",
        "    smart-dashes-render: true",
        "---",
        "",
        "a -- b",
      ].join("\n"),
      readYamlSettings: true,
    })})`,
  );
  assert.ok(yamlExport.includes(".yaml-print"));
  assert.ok(yamlExport.includes("@page { size: Letter;"));
  assert.ok(yamlExport.includes(`a ${enDash} b`));
});

scenario("table toolbar buttons and move/resize commands update table source", async (page) => {
  await reset(page);
  const markdown = "| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |";
  await page.setMarkdown(markdown);
  await page.setSelection(0, markdown.indexOf("1"));
  const toolbar = await page.evaluate(`(() => {
    const bar = document.querySelector(".ne-table-toolbar");
    if (!bar) return null;
    return {
      buttons: Array.from(bar.querySelectorAll(".ne-table-button")).map((b) => b.getAttribute("data-table-action")),
      text: bar.textContent,
    };
  })()`);
  assert.ok(toolbar);
  assert.equal(toolbar.text, "");
  assert.ok(toolbar.buttons.includes("align-center"));
  assert.ok(toolbar.buttons.includes("add-row"));
  assert.ok(toolbar.buttons.includes("column-right"));

  await page.evaluate(`document.querySelector('.ne-table-button[data-table-action="align-center"]').click()`);
  await tick(40);
  let current = await page.invariant("toolbar align");
  assert.ok(current.markdown.split("\n")[1].includes(":---:"));
  await page.setSelection(0, current.markdown.indexOf("1"));
  await page.evaluate(`document.querySelector('.ne-table-button[data-table-action="add-row"]').click()`);
  await tick(40);
  current = await page.invariant("toolbar add row");
  assert.equal(current.markdown.split("\n").length, 5);
  await page.setSelection(0, current.markdown.indexOf("2"));
  await page.evaluate(`document.querySelector('.ne-table-button[data-table-action="add-column"]').click()`);
  await tick(40);
  current = await page.invariant("toolbar add column");
  assert.equal(current.markdown.split("\n")[0].split("|").length - 2, 3);
  await page.setSelection(0, current.markdown.indexOf("b"));
  await page.evaluate(`document.querySelector('.ne-table-button[data-table-action="column-left"]').click()`);
  await tick(40);
  current = await page.invariant("toolbar move column");
  assert.ok(current.markdown.split("\n")[0].startsWith("| b | a |"));

  await page.setMarkdown(markdown);
  await page.setSelection(0, markdown.indexOf("1"));
  const commands = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const results = [];
    results.push(editor.runCommand("resizeTable", { rows: 2, columns: 3 }));
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, editor.getMarkdown().indexOf("3"));
    results.push(editor.runCommand("moveTableRow", -1));
    editor.setSelection(block.id, editor.getMarkdown().indexOf("b"));
    results.push(editor.runCommand("moveTableColumn", -1));
    return results;
  })()`);
  assert.deepEqual(commands, [true, true, true]);
  current = await page.invariant("table resize and moves");
  assert.ok(current.markdown.startsWith("| b | a |  |"));
  assert.ok(current.markdown.includes("| 4 | 3 |"));
});

scenario("image host actions, multi pick and save context work", async (page) => {
  await reset(page);
  const markdown = [
    "---",
    "kulangsu:",
    "  assets:",
    "    copy-to: ./assets",
    "---",
    "",
    "![pic](old.png)",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.setSelection(2, 4);
  const uploaded = await page.evaluate(`(async () => {
    window.__kulangsuImageAction = async (action, image) => {
      if (action === "upload") return { src: "new/" + image.src, alt: image.alt };
      if (action === "delete") return { src: "deleted" };
      return null;
    };
    return window.__kulangsu.editor.runImageAction("upload");
  })()`);
  assert.equal(uploaded, true);
  let current = await page.invariant("image upload action");
  assert.ok(current.markdown.includes("![pic](new/old.png)"));
  await page.setSelection(2, 4);
  const deleted = await page.evaluate(`window.__kulangsu.editor.runImageAction("delete")`);
  assert.equal(deleted, true);
  current = await page.invariant("image delete action");
  assert.equal(current.markdown.includes("new/old.png"), false);

  const picked = await page.evaluate(`(async () => {
    window.__kulangsuPickImages = async () => [
      { src: "a.png", alt: "A" },
      { src: "b.png", alt: "B" },
    ];
    window.__kulangsu.editor.setMarkdown("");
    window.__kulangsu.editor.setSelection(window.__kulangsu.editor.getDocument().blocks[0].id, 0);
    return window.__kulangsu.editor.insertLocalImages();
  })()`);
  assert.equal(picked, true);
  current = await page.invariant("multi image insert");
  assert.ok(current.markdown.includes("![A](a.png)"));
  assert.ok(current.markdown.includes("![B](b.png)"));

  await page.setMarkdown("");
  await page.setSelection(0, 0);
  const context = await page.evaluate(`(() => {
    window.__kulangsuEditorSavedContext = undefined;
    window.__kulangsuSaveImage = async (file, origin, ctx) => {
      window.__kulangsuEditorSavedContext = ctx;
      return { src: "saved.png", alt: "saved" };
    };
    return true;
  })()`);
  assert.equal(context, true);
  await page.evaluate(`(() => {
    window.__kulangsu.editor.setMarkdown(${JSON.stringify(markdown)});
    const block = window.__kulangsu.editor.getDocument().blocks[2];
    window.__kulangsu.editor.setSelection(block.id, block.source.length);
    const data = new DataTransfer();
    data.items.add(new File(["z"], "z.png", { type: "image/png" }));
    document.querySelector(".ne-block[data-block-type='paragraph']").dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data, bubbles: true, cancelable: true,
      }),
    );
    return true;
  })()`);
  await tick(100);
  const savedContext = await page.evaluate(`window.__kulangsuEditorSavedContext`);
  assert.equal(savedContext.copyTo, "./assets");

  const diagramMarkdown = [
    "```sequence",
    "Alice->Bob: hello",
    "loop every minute",
    "Bob->Alice: reply",
    "end",
    "```",
    "",
    "```flow",
    "st=>start: Start:>https://example.test/start",
    "e=>end: End",
    "st->e",
    "```",
  ].join("\n");
  await page.setMarkdown(diagramMarkdown);
  await page.evaluate(`document.activeElement.blur()`);
  await tick(420);
  const extras = await page.evaluate(`(() => ({
    sequence: document.querySelector(".ne-sequence-host")?.shadowRoot?.textContent ?? "",
    flow: document.querySelector(".ne-flow-host")?.shadowRoot?.innerHTML ?? "",
  }))()`);
  assert.ok(extras.sequence.includes("loop every minute"));
  assert.ok(extras.flow.includes('href="https://example.test/start"'));
});

scenario("find replace commands, outline, selection word count and clipboard shortcuts work", async (page) => {
  await reset(page);
  await page.setMarkdown("# Title\n\nfoo bar foo\n\nfoo end");
  const found = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const first = editor.runCommand("findNext", { query: "foo" });
    const selection1 = editor.getSelection();
    const second = editor.runCommand("findNext", { query: "foo" });
    const selection2 = editor.getSelection();
    const back = editor.runCommand("findPrevious", { query: "foo" });
    const selection3 = editor.getSelection();
    return { first, second, back, selection1, selection2, selection3 };
  })()`);
  assert.equal(found.first, true);
  assert.equal(found.selection1.anchor, 0);
  assert.equal(found.selection1.head, 3);
  assert.equal(found.second, true);
  assert.equal(found.selection2.anchor, 8);
  assert.equal(found.back, true);
  assert.equal(found.selection3.anchor, 0);

  const replaced = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const one = editor.runCommand("replace", { query: "foo", replacement: "baz" });
    const markdown1 = editor.getMarkdown();
    const all = editor.runCommand("replaceAll", { query: "foo", replacement: "qux" });
    return { one, all, markdown1, markdown2: editor.getMarkdown() };
  })()`);
  assert.equal(replaced.one, true);
  assert.ok(replaced.markdown1.includes("baz bar foo"));
  assert.equal(replaced.all, true);
  assert.ok(replaced.markdown2.includes("baz bar qux"));
  assert.ok(replaced.markdown2.includes("qux end"));

  const helpers = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.setMarkdown("# One\\n\\n## Two");
    const outline = editor.getOutline().map((item) => item.slug);
    editor.setMarkdown("Hello big world");
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 0, 5);
    const selected = editor.getWordCount(true);
    const total = editor.getWordCount(false);
    return { outline, selectedWords: selected.words, totalWords: total.words };
  })()`);
  assert.deepEqual(helpers.outline, ["one", "two"]);
  assert.equal(helpers.selectedWords, 1);
  assert.equal(helpers.totalWords, 3);

  await page.setMarkdown("hello **bold**");
  await page.setSelection(0, 0, 14);
  const copyEvent = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const data = new DataTransfer();
    const event = new ClipboardEvent("copy", {
      clipboardData: data, bubbles: true, cancelable: true,
    });
    block.dispatchEvent(event);
    return {
      prevented: event.defaultPrevented,
      plain: data.getData("text/plain"),
      html: data.getData("text/html"),
    };
  })()`);
  assert.equal(copyEvent.prevented, true);
  assert.equal(copyEvent.plain, "hello **bold**");
  assert.ok(copyEvent.html.includes("bold"));
  assert.ok(copyEvent.html.includes("<strong"));

  await page.evaluate(`(() => {
    window.__kulangsuCopied = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => { window.__kulangsuCopied = text; },
        readText: async () => "PLAIN TEXT",
      },
    });
    window.__kulangsu.editor.setMarkdown("source **mark**");
    const block = window.__kulangsu.editor.getDocument().blocks[0];
    window.__kulangsu.editor.setSelection(block.id, 0, 6);
    return true;
  })()`);
  await page.pressKey("c", "KeyC", 67, 10);
  await tick(40);
  assert.equal(await page.evaluate(`window.__kulangsuCopied`), "source");
  await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    editor.setMarkdown("start");
    const block = editor.getDocument().blocks[0];
    editor.setSelection(block.id, 5);
    return true;
  })()`);
  await page.pressKey("v", "KeyV", 86, 10);
  await tick(60);
  const pasted = await page.invariant("paste plain shortcut");
  assert.equal(pasted.markdown, "startPLAIN TEXT");
});

scenario("strict list indentation honors document setting", async (page) => {
  await reset(page);
  await page.setMarkdown("1. aaa\n  1. ccc");
  let current = await page.invariant("strict list");
  assert.equal(current.blocks[0].type, "listItem");
  assert.equal(current.blocks[1].type, "paragraph");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ strictMode: false })`);
  await page.setMarkdown("1. aaa\n  1. ccc");
  current = await page.invariant("relaxed list");
  assert.equal(current.blocks[1].type, "listItem");
  await page.evaluate(`window.__kulangsu.editor.updateSettings({ strictMode: true })`);
  await page.setMarkdown("10. aaa\n    1. ccc");
  current = await page.invariant("strict aligned list");
  assert.equal(current.blocks[1].type, "listItem");
});

scenario("LaTeX, Typst and Pandoc export plans work through editor APIs", async (page) => {
  await reset(page);
  const markdown = "# Toolchain\n\nText **bold** and $x^2$.";
  const result = await page.evaluate(`(async () => {
    const latex = window.__kulangsu.exportLatex("# Toolchain\\n\\nText **bold** and $x^2$.");
    const typst = window.__kulangsu.exportTypst("# Toolchain\\n\\nText **bold** and $x^2$.");
    const pdf = await window.__kulangsu.editor.exportHtml({ exportProfile: "print" });
    const compiled = await window.__kulangsu.exportMarkdownDocument(
      "# Compile",
      "pdf-typst",
      {
        compiler: {
          compileTypst: async (input) => {
            window.__kulangsuCompilerInput = input;
            return "TYPST-PDF:" + input.filename;
          },
        },
      },
    );
    const pandoc = await window.__kulangsu.exportMarkdownDocument(
      "# Pandoc",
      "latex",
      {
        pandoc: { toc: true, template: "tpl.tex", variables: { lang: "zh" } },
        pandocRunner: {
          run: async (plan) => {
            window.__kulangsuPandocPlan = plan;
            return { code: 0, stdout: "PANDOC:" + plan.target };
          },
        },
      },
    );
    const pandocPdf = await window.__kulangsu.exportWithPandoc("# Pdf", "pdf-typst", {
      runner: { run: async (plan) => ({ code: 0, stdout: plan.pdfEngine || "" }) },
    });
    return {
      latex, typst, pdf, compiled, pandoc, pandocPdf,
      compilerInput: window.__kulangsuCompilerInput,
      plan: window.__kulangsuPandocPlan,
    };
  })()`);
  assert.ok(result.latex.includes("\\documentclass{article}"));
  assert.ok(result.latex.includes("\\section{Toolchain}"));
  assert.ok(result.typst.includes("= Toolchain"));
  assert.ok(result.pdf.includes("for-print"));
  assert.equal(result.compiled, "TYPST-PDF:document.typ");
  assert.ok(result.compilerInput.source.includes("= Compile"));
  assert.equal(result.pandoc, "PANDOC:latex");
  assert.equal(result.plan.command, "pandoc");
  assert.equal(result.plan.stdin, "# Pandoc");
  assert.ok(result.plan.args.includes("--to=latex"));
  assert.ok(result.plan.args.includes("--toc"));
  assert.ok(result.plan.args.includes("--template=tpl.tex"));
  assert.ok(result.plan.args.includes("--variable=lang:zh"));
  assert.equal(result.pandocPdf, "typst");
});

export { scenarios };
