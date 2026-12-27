import assert from "node:assert/strict";
import test from "node:test";
import { parseDocument } from "../src/parse/block-parser.ts";
import { serializeDocument } from "../src/model/document.ts";
import {
  copyTableSource, formatTableOutcome, insertFootnoteOutcome,
  moveLinesCommand, removeLinkCommand, toggleAlertBlock,
  toggleTableRowHeadersOutcome, wrapInlineMarkup,
} from "../src/editor/extra-commands.ts";
import {
  removeImageSourceOutcome, setImageSourceOutcome, setImageSyntaxOutcome,
  setImageZoomOutcome,
} from "../src/editor/image-commands.ts";
import { selectSentenceCommand } from "../src/editor/selection-commands.ts";
import { smartPunctuationOutcome } from "../src/editor/smart-punctuation.ts";
import { documentProfileFromMarkdown } from "../src/model/document-profile.ts";
import { buildRenderContexts } from "../src/render/block-renderer.ts";
import {
  scanSmartMatches, transformSmartText,
} from "../src/text/smart-render.ts";
import { preparePandocMarkdown } from "../src/export/pandoc-markdown.ts";
import { buildPandocPlan } from "../src/export/pandoc.ts";
import { exportMarkdownDocument } from "../src/export/toolchain.ts";
import { autoCorrectOutcome, replaceAutoCorrectWord } from "../src/editor/auto-correct.ts";
import { setMarkdownFeatures } from "../src/parse/features.ts";
import { lexInline } from "../src/parse/inline-lexer.ts";
import { resetMarkdownFeatures } from "../src/parse/features.ts";
import { alertKind } from "../src/parse/reference.ts";
import { diagramKind } from "../src/model/block-types.ts";
import { auditMarkdown } from "../src/text/document-audit.ts";
import {
  insertTableRow, addTableColumn,
} from "../src/editor/table-commands.ts";
import { renderMath, setMathOutput } from "../src/render/math-render.ts";
import { exportLatex } from "../src/export/latex-export.ts";
import { exportTypst } from "../src/export/typst-export.ts";
import { createPandocExecutor } from "../src/export/pandoc.ts";

test("multi-line list items and footnote definitions stay in one source block", () => {
  const markdown = [
    "- first line",
    "  continued line",
    "- second",
    "",
    "[^a]: first note line",
    "    second note line",
    "",
    "Ref[^a].",
  ].join("\n");
  const doc = parseDocument(markdown);
  assert.equal(doc.blocks[0]!.type, "listItem");
  assert.equal(doc.blocks[0]!.source, "- first line\n  continued line");
  assert.equal(doc.blocks[1]!.source, "- second");
  const definition = doc.blocks.find((block) => block.type === "footnoteDef")!;
  assert.equal(
    definition.source,
    "[^a]: first note line\n    second note line",
  );
  assert.equal(serializeDocument(doc), markdown);
});

test("footnote command inserts a reference and moves selection to a definition", () => {
  const doc = parseDocument("Hello world");
  const id = doc.blocks[0]!.id;
  const outcome = insertFootnoteOutcome(doc, { blockId: id, anchor: 5, head: 5 })!;
  assert.equal(outcome.doc.blocks[0]!.source, "Hello[^1] world");
  const definition = outcome.doc.blocks.find((block) => block.type === "footnoteDef")!;
  assert.equal(definition.source, "[^1]: ");
  assert.equal(outcome.selection.blockId, definition.id);
  assert.equal(outcome.selection.anchor, definition.source.length);
});

test("alert command creates, switches and removes GitHub alert quotes", () => {
  const doc = parseDocument("Body text");
  const id = doc.blocks[0]!.id;
  const created = toggleAlertBlock(doc, id, 4, "warning")!;
  assert.equal(serializeDocument(created.doc), "> [!WARNING]\n> Body text");
  const body = created.doc.blocks[1]!;
  const switched = toggleAlertBlock(created.doc, body.id, 2, "tip")!;
  assert.equal(switched.doc.blocks[0]!.source, "> [!TIP]");
  const removed = toggleAlertBlock(switched.doc, body.id, 2, "tip")!;
  assert.equal(serializeDocument(removed.doc), "> Body text");
});

test("kbd, comment and link removal commands preserve surrounding text", () => {
  const doc = parseDocument("Press Ctrl here");
  const id = doc.blocks[0]!.id;
  const kbd = wrapInlineMarkup(doc, id, 6, 10, "<kbd>", "</kbd>")!;
  assert.equal(kbd.doc.blocks[0]!.source, "Press <kbd>Ctrl</kbd> here");
  const unwrapped = wrapInlineMarkup(
    kbd.doc, id, kbd.selection.anchor, kbd.selection.head, "<kbd>", "</kbd>",
  )!;
  assert.equal(unwrapped.doc.blocks[0]!.source, "Press Ctrl here");
  const comment = wrapInlineMarkup(doc, id, 6, 10, "<!-- ", " -->")!;
  assert.equal(comment.doc.blocks[0]!.source, "Press <!-- Ctrl --> here");

  const linked = parseDocument("see [label](https://example.test) end");
  const linkId = linked.blocks[0]!.id;
  const removed = removeLinkCommand(linked, linkId, 7, 7)!;
  assert.equal(removed.doc.blocks[0]!.source, "see label end");
  assert.equal(removed.selection.anchor, 4);
  assert.equal(removed.selection.head, 9);
});

test("move line command swaps lines or whole blocks", () => {
  const doc = parseDocument("alpha\n\nbeta");
  const beta = doc.blocks[2]!;
  const up = moveLinesCommand(
    doc, { blockId: beta.id, anchor: 1, head: 1 }, -1,
  )!;
  assert.equal(serializeDocument(up.doc), "beta\n\nalpha");
  assert.equal(up.selection.blockId, beta.id);
  const down = moveLinesCommand(up.doc, up.selection, 1)!;
  assert.equal(serializeDocument(down.doc), "alpha\n\nbeta");
  const lines = parseDocument("one\ntwo");
  const lineId = lines.blocks[0]!.id;
  const moved = moveLinesCommand(
    lines, { blockId: lineId, anchor: 5, head: 5 }, -1,
  )!;
  assert.equal(moved.doc.blocks[0]!.source, "two\none");
  assert.equal(moved.selection.anchor, 1);
});

test("sentence selection spans to sentence terminators", () => {
  const doc = parseDocument("Version 1.2 is out. Next sentence!");
  const id = doc.blocks[0]!.id;
  const first = selectSentenceCommand(doc, id, 3)!;
  assert.equal(first.selection.anchor, 0);
  assert.equal(first.selection.head, 19);
  const second = selectSentenceCommand(doc, id, 20)!;
  assert.equal(second.selection.anchor, 20);
  assert.equal(second.selection.head, 34);
});

test("smart punctuation honors straight quotes and em dash style", () => {
  const doc = parseDocument("");
  const id = doc.blocks[0]!.id;
  assert.equal(
    smartPunctuationOutcome(doc, id, 0, '"', {
      quotes: true, dashes: false, doubleQuoteStyle: "straight",
    }),
    null,
  );
  const curly = smartPunctuationOutcome(doc, id, 0, '"', {
    quotes: true, dashes: false, doubleQuoteStyle: "curly",
  })!;
  assert.equal(curly.doc.blocks[0]!.source, "\u201c");
  const dashDoc = parseDocument("a-");
  const dashId = dashDoc.blocks[0]!.id;
  const em = smartPunctuationOutcome(dashDoc, dashId, 2, "-", {
    quotes: false, dashes: true, dashStyle: "em",
  })!;
  assert.equal(em.doc.blocks[0]!.source, "a\u2014");
  const en = smartPunctuationOutcome(dashDoc, dashId, 2, "-", {
    quotes: false, dashes: true, dashStyle: "en-em",
  })!;
  assert.equal(en.doc.blocks[0]!.source, "a\u2013");
});

test("document profile parses smart quote and dash style settings", () => {
  const profile = documentProfileFromMarkdown([
    "---",
    "kulangsu:",
    "  editor:",
    "    smart-quotes: true",
    "    smart-quotes-double: straight",
    "    smart-quotes-single: curly",
    "    dash-style: em",
    "---",
    "",
    "x",
  ].join("\n"));
  assert.equal(profile.editor.smartDoubleQuoteStyle, "straight");
  assert.equal(profile.editor.smartSingleQuoteStyle, "curly");
  assert.equal(profile.editor.smartDashStyle, "em");
});

test("table format aligns columns and rowheaders toggles directives", () => {
  const markdown = "|a|long|\n|---|---:|\n|1|2|";
  const doc = parseDocument(markdown);
  const id = doc.blocks[0]!.id;
  const formatted = formatTableOutcome(doc, id, 0)!;
  assert.equal(
    formatted.doc.blocks[0]!.source,
    "| a   | long |\n| --- | ---: |\n| 1   |    2 |",
  );
  const wrapped = toggleTableRowHeadersOutcome(doc, id, 0)!;
  assert.equal(
    serializeDocument(wrapped.doc),
    "{% rowheaders %}\n\n" + markdown + "\n\n{% endrowheaders %}",
  );
  const contexts = buildRenderContexts(wrapped.doc.blocks);
  assert.equal(contexts.rowHeaders.get(id), true);
  const unwrapped = toggleTableRowHeadersOutcome(wrapped.doc, id, 0)!;
  assert.equal(serializeDocument(unwrapped.doc), markdown);
  assert.equal(typeof copyTableSource, "function");
});

test("image commands update all matching sources, syntax and zoom", () => {
  const markdown = "![a](old.png) and ![b](old.png)";
  const doc = parseDocument(markdown);
  const id = doc.blocks[0]!.id;
  const selection = { blockId: id, anchor: 2, head: 2 };
  const moved = setImageSourceOutcome(doc, selection, {
    oldSrc: "old.png", src: "new.png",
  })!;
  assert.equal(
    moved.doc.blocks[0]!.source,
    "![a](new.png) and ![b](new.png)",
  );
  const html = setImageSyntaxOutcome(doc, selection, {
    oldSrc: "old.png", syntax: "html",
  })!;
  assert.equal(
    html.doc.blocks[0]!.source,
    '<img src="old.png" alt="a" /> and <img src="old.png" alt="b" />',
  );
  const zoomed = setImageZoomOutcome(doc, selection, {
    oldSrc: "old.png", zoom: 80,
  })!;
  assert.equal(
    zoomed.doc.blocks[0]!.source,
    '<img src="old.png" alt="a" style="zoom:80%;" /> and ' +
    '<img src="old.png" alt="b" style="zoom:80%;" />',
  );
  const restored = setImageSyntaxOutcome(html.doc, selection, {
    oldSrc: "old.png", syntax: "markdown",
  })!;
  assert.equal(
    restored.doc.blocks[0]!.source,
    "![a](old.png) and ![b](old.png)",
  );
  const removed = removeImageSourceOutcome(doc, selection, {
    oldSrc: "old.png",
  })!;
  assert.equal(removed.doc.blocks[0]!.source, " and ");
});

test("smart render scanner respects styles and leaves source offsets", () => {
  const curly = scanSmartMatches(`"It's" -- ...`, { quotes: true, dashes: true });
  assert.deepEqual(curly.matches.map((item) => item.text), [
    "\u201c", "\u2019", "\u201d", "\u2013", "\u2026",
  ]);
  const straight = transformSmartText(`"It's" --`, {
    quotes: true, dashes: true, doubleQuoteStyle: "straight",
    singleQuoteStyle: "straight",
  });
  assert.equal(straight.text, `"It's" \u2013`);
  const em = transformSmartText("a-- b--- c----", {
    dashes: true, dashStyle: "em",
  });
  assert.equal(em.text, `a\u2014 b\u2014 c----`);
  assert.equal(
    transformSmartText("\"x\"", {
      quotes: true, doubleQuoteStyle: "curly",
    }, "w").text,
    "\u201dx\u201d",
  );
});

test("Pandoc preprocessing converts alerts, toc, math fences and inline markup", () => {
  const markdown = [
    "{% rowheaders %}",
    "",
    "| a | b |",
    "| --- | --- |",
    "| 1 | 2 |",
    "",
    "{% endrowheaders %}",
    "",
    "[toc]",
    "",
    "> [!WARNING] Watch -- out",
    "> body text",
    "",
    "Press <kbd>Ctrl</kbd>, see :smile: and <img src=\"x.png\" alt=\"pic\" />.",
    "",
    "```math",
    "x^2",
    "```",
    "",
    "```mermaid",
    "graph TD; A-->B",
    "```",
  ].join("\n");
  const prepared = preparePandocMarkdown(markdown, {
    diagrams: "text",
  });
  assert.equal(prepared.tocRequested, true);
  assert.equal(prepared.markdown.includes("[toc]"), false);
  assert.equal(prepared.markdown.includes("{% rowheaders %}"), false);
  assert.equal(prepared.markdown.includes("> [!WARNING] Watch -- out"), false);
  assert.equal(prepared.markdown.includes("> **Watch -- out**"), true);
  assert.equal(prepared.markdown.includes("> body text"), true);
  assert.equal(prepared.markdown.includes("Press `Ctrl`"), true);
  assert.equal(prepared.markdown.includes("!\x5bpic\x5d(x.png)"), true);
  assert.equal(prepared.markdown.includes("\u{1F604}"), true);
  assert.equal(prepared.markdown.includes("$$\nx^2\n$$"), true);
  assert.equal(prepared.markdown.includes("```text"), true);
  const resolved = preparePandocMarkdown(
    "```sequence\nA->>B: Hi\n```",
    { diagramResolver: (kind) => kind === "sequence" ? "diagram.svg" : null },
  );
  assert.equal(resolved.markdown, "![sequence diagram](diagram.svg)");

  const plan = buildPandocPlan(markdown, "latex", { diagrams: "omit" });
  assert.ok(plan.args.includes("--toc"));
  assert.equal(plan.stdin?.includes("[toc]"), false);
  const plain = buildPandocPlan("# Hi", "latex");
  assert.equal(plain.stdin, "# Hi");
  assert.equal(plain.args.includes("--toc"), false);
});

test("Kulangsu profile passes Pandoc options into the toolchain", async () => {
  const markdown = [
    "---",
    "kulangsu:",
    "  export:",
    "    include-outline: true",
    "    pandoc:",
    "      template: custom.tex",
    "      pdf-engine: lualatex",
    "      extra-args: --columns=80 --wrap=none",
    "      resource-path: |",
    "        images",
    "        fonts",
    "      number-sections: true",
    "---",
    "",
    "# Doc",
  ].join("\n");
  const profile = documentProfileFromMarkdown(markdown);
  assert.equal(profile.exportSettings.pandoc?.template, "custom.tex");
  assert.equal(profile.exportSettings.pandoc?.pdfEngine, "lualatex");
  assert.deepEqual(profile.exportSettings.pandoc?.extraArgs, [
    "--columns=80", "--wrap=none",
  ]);
  assert.deepEqual(profile.exportSettings.pandoc?.resourcePath, ["images", "fonts"]);
  const plans: import("../src/export/pandoc.ts").PandocPlan[] = [];
  await exportMarkdownDocument(markdown, "pdf-latex", {
    pandocRunner: {
      run: async (plan) => {
        plans.push(plan);
        return { code: 0, stdout: "OK" };
      },
    },
  });
  assert.equal(plans[0]?.pdfEngine, "lualatex");
  assert.ok(plans[0]?.args.includes("--template=custom.tex"));
  assert.ok(plans[0]?.args.includes("--resource-path=images:fonts"));
  assert.ok(plans[0]?.args.includes("--toc"));
  assert.ok(plans[0]?.args.includes("--columns=80"));
});

test("auto-correct fixes common words on space and preserves case", () => {
  assert.equal(replaceAutoCorrectWord("teh"), "the");
  assert.equal(replaceAutoCorrectWord("Teh"), "The");
  assert.equal(replaceAutoCorrectWord("TEH"), "THE");
  assert.equal(replaceAutoCorrectWord("Dont"), "Don't");
  const doc = parseDocument("teh");
  const id = doc.blocks[0]!.id;
  const outcome = autoCorrectOutcome(doc, id, 3, " ")!;
  assert.equal(outcome.doc.blocks[0]!.source, "the ");
  assert.equal(outcome.selection.anchor, 4);
  assert.equal(autoCorrectOutcome(doc, id, 3, "x"), null);
  const code = parseDocument("```\nteh\n```");
  assert.equal(autoCorrectOutcome(code, code.blocks[0]!.id, 7, " "), null);
});

test("markdown feature toggles control lexer, alerts and diagrams", () => {
  const doc = parseDocument(
    "> [!NOTE]\n> body\n\n```mermaid\ngraph TD; A-->B\n```",
  );
  const alertBlock = doc.blocks[0]!;
  const diagramBlock = doc.blocks.find((block) => block.type === "code")!;
  assert.equal(alertKind(alertBlock.source), "note");
  assert.equal(diagramKind(diagramBlock), "mermaid");
  setMarkdownFeatures({
    highlight: false, subscript: false, superscript: false,
    inlineMath: false, autolink: false, githubAlerts: false,
    diagrams: false, latexDelimiters: false,
  });
  try {
    const tokens = lexInline("==h== ~s~ ^p^ $x$ \\(y\\) https://e.test");
    assert.equal(tokens.some((token) => token.type === "highlight"), false);
    assert.equal(tokens.some((token) => token.type === "subscript"), false);
    assert.equal(tokens.some((token) => token.type === "superscript"), false);
    assert.equal(tokens.some((token) => token.type === "inlineMath"), false);
    assert.equal(tokens.some((token) => token.type === "autolink"), false);
    assert.equal(alertKind(alertBlock.source), null);
    assert.equal(diagramKind(diagramBlock), null);
  } finally {
    resetMarkdownFeatures();
  }
  assert.equal(alertKind(alertBlock.source), "note");
  assert.equal(diagramKind(diagramBlock), "mermaid");
  const latex = lexInline("a \\(x+1\\) b");
  assert.equal(latex.some((token) => token.type === "inlineMath"), true);
});

test("document audit reports structural accessibility and link issues", () => {
  const markdown = [
    "# Title",
    "### Skipped",
    "# Title",
    "",
    "![](img.png) [](https://e.test) [bad](javascript:alert(1)) ref[^missing]",
    "",
    "[^unused]: note",
    "",
    "{% rowheaders %}",
    "",
    "| a | b |",
    "| --- | --- |",
    "| 1 | 2 |",
  ].join("\n");
  const issues = auditMarkdown(markdown);
  const codes = issues.map((issue) => issue.code);
  assert.ok(codes.includes("heading-level-skip"));
  assert.ok(codes.includes("heading-duplicate"));
  assert.ok(codes.includes("image-alt-missing"));
  assert.ok(codes.includes("link-label-empty"));
  assert.ok(codes.includes("dangerous-link"));
  assert.ok(codes.includes("footnote-missing-definition"));
  assert.ok(codes.includes("footnote-missing-reference"));
  assert.ok(codes.includes("rowheaders-unbalanced"));
  assert.deepEqual(auditMarkdown("# Fine\n\nText."), []);
});

test("table row and column placement commands respect above and left", () => {
  const markdown = "| a | b |\n| --- | --- |\n| 1 | 2 |";
  const doc = parseDocument(markdown);
  const id = doc.blocks[0]!.id;
  const above = insertTableRow(doc, id, markdown.indexOf("1"), "above")!;
  assert.equal(
    above.doc.blocks[0]!.source,
    "| a | b |\n| --- | --- |\n|  |  |\n| 1 | 2 |",
  );
  const left = addTableColumn(doc, id, markdown.indexOf("b"), "left")!;
  assert.equal(left.doc.blocks[0]!.source.split("\n")[0], "| a |  | b |");
});

test("MathML output mode renders native math elements", () => {
  setMathOutput("mathml");
  try {
    const result = renderMath("x^2+1", true);
    assert.equal(result.error, false);
    assert.ok(result.html.startsWith("<math"));
    assert.ok(result.html.includes("<msup"));
    assert.ok(result.html.includes('display="block"'));
  } finally {
    setMathOutput("svg");
  }
  assert.ok(renderMath("x^2", false).html.includes("<svg"));
});

test("native LaTeX and Typst exports unwrap nested headings and code", () => {
  const markdown = [
    "- item",
    "",
    "  ```js",
    "  run();",
    "  ```",
    "",
    "> # Quoted heading",
  ].join("\n");
  const tex = exportLatex(markdown);
  assert.ok(tex.includes("run();"));
  assert.ok(tex.includes("\\section{Quoted heading}"));
  assert.equal(tex.includes("  ```js"), false);
  const typ = exportTypst(markdown);
  assert.ok(typ.includes("run();"));
  assert.ok(typ.includes("= Quoted heading"));
});

test("Pandoc export covers Typora formats and custom targets", async () => {
  const docx = buildPandocPlan("# Hi", "docx");
  assert.ok(docx.args.includes("--to=docx"));
  assert.equal(docx.outputExtension, "docx");
  const rst = buildPandocPlan("# Hi", "rst");
  assert.ok(rst.args.includes("--to=rst"));
  assert.equal(rst.outputExtension, "rst");
  const reveal = buildPandocPlan("# Hi", "revealjs");
  assert.ok(reveal.args.includes("--to=revealjs"));
  assert.equal(reveal.outputExtension, "html");
  const custom = buildPandocPlan("# Hi", "markdown+smart", {
    toFormat: "markdown+smart",
    outputExtension: ".md",
  });
  assert.ok(custom.args.includes("--to=markdown+smart"));
  assert.equal(custom.outputExtension, "md");
  const plans: string[] = [];
  const runner = createPandocExecutor(async (_command, args) => {
    plans.push(args.join(" "));
    return { code: 0, stdout: "OUT" };
  });
  const out = await exportMarkdownDocument("# Hi", "epub", { pandocRunner: runner });
  assert.equal(out, "OUT");
  assert.ok(plans[0]!.includes("--to=epub"));
  await assert.rejects(
    () => exportMarkdownDocument("# Hi", "docx"),
    /requires a Pandoc runner/,
  );
  const profile = documentProfileFromMarkdown([
    "---",
    "kulangsu:",
    "  editor:",
    "    auto-pair: false",
    "  export:",
    "    profile: docx",
    "---",
    "",
    "# Doc",
  ].join("\n"));
  assert.equal(profile.editor.autoPair, false);
  assert.equal(profile.exportSettings.profile, "docx");
});
