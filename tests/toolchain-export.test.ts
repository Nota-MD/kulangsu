import assert from "node:assert/strict";
import test from "node:test";
import {
  exportLatex, latexPdfCommand,
} from "../src/export/latex-export.ts";
import { exportTypst, typstPdfCommand } from "../src/export/typst-export.ts";
import {
  buildPandocPlan, createPandocExecutor, exportWithPandoc, pandocCommandLine,
} from "../src/export/pandoc.ts";
import { latexMathToTypst } from "../src/export/latex-math-typst.ts";
import {
  exportByDocumentProfile, exportLatexPdf, exportMarkdownDocument,
  exportTypstPdf,
} from "../src/export/toolchain.ts";

const sample = [
  "---",
  "title: Export Sample",
  "author: Tester",
  "typora-root-url: https://cdn.example.test",
  "---",
  "",
  "# Title & One",
  "",
  "Text with **bold**, *em*, `code`, $x^2$, [link](https://example.test/a_b), and ![pic](img.png).",
  "",
  "- item one",
  "- [x] done item",
  "- nested",
  "  - child",
  "",
  "1. first",
  "2. second",
  "",
  "| Name | Value |",
  "| :--- | ---: |",
  "| a | 1 |",
  "",
  "> [!NOTE]",
  "> quoted text",
  "",
  "```ts",
  "const x = 1 < 2;",
  "```",
  "",
  "$$",
  "x+1 \\label{eq1} \\tag{1}",
  "$$",
  "",
  "Footnote ref[^n1].",
  "",
  "[^n1]: footnote text",
  "",
  "[toc]",
  "",
  "---",
].join("\n");

test("LaTeX export maps blocks, inline formatting and metadata", () => {
  const tex = exportLatex(sample);
  assert.ok(tex.startsWith("\\documentclass{article}"));
  assert.ok(tex.includes("\\title{Export Sample}"));
  assert.ok(tex.includes("\\author{Tester}"));
  assert.ok(tex.includes("\\maketitle"));
  assert.ok(tex.includes("\\tableofcontents"));
  assert.ok(tex.includes("\\section{Title \\& One}\\label{sec-1}"));
  assert.ok(tex.includes("\\textbf{bold}"));
  assert.ok(tex.includes("\\emph{em}"));
  assert.ok(tex.includes("\\texttt{code}"));
  assert.ok(tex.includes("$x^2$"));
  assert.ok(tex.includes("\\href{\\detokenize{https://example.test/a_b}}{link}"));
  assert.ok(tex.includes("\\includegraphics"));
  assert.ok(tex.includes("\\begin{itemize}"));
  assert.ok(tex.includes("\\begin{enumerate}"));
  assert.ok(tex.includes("$\\boxtimes$ done item"));
  assert.ok(tex.includes("\\begin{tabular}{lr}"));
  assert.ok(tex.includes("\\textbf{Name} & \\textbf{Value}"));
  assert.ok(tex.includes("\\textbf{NOTE:}"));
  assert.ok(tex.includes("\\begin{Verbatim}"));
  assert.ok(tex.includes("const x = 1 < 2;"));
  assert.ok(tex.includes("\\begin{equation}"));
  assert.ok(tex.includes("\\label{eq1}"));
  assert.ok(tex.includes("\\footnote{footnote text}"));
  assert.ok(tex.includes("\\noindent\\rule"));
  assert.equal(tex.includes("\\usepackage{ctex}"), false);
  const cjk = String.fromCharCode(0x4e2d, 0x6587);
  assert.ok(exportLatex(`# ${cjk}`).includes("\\usepackage{ctex}"));
  assert.deepEqual(latexPdfCommand("doc.tex"), [
    "xelatex", "-interaction=nonstopmode", "-halt-on-error", "doc.tex",
  ]);
});

test("Typst export maps blocks and converts LaTeX math", () => {
  const typ = exportTypst(sample);
  assert.ok(typ.includes('#set document(title: "Export Sample", author: ("Tester",))'));
  assert.ok(typ.includes("#set page(paper: \"a4\""));
  assert.ok(typ.includes("#outline()"));
  assert.ok(typ.includes("= Title & One"));
  assert.ok(typ.includes("*bold*"));
  assert.ok(typ.includes("_em_"));
  assert.ok(typ.includes('#raw("code")'));
  assert.ok(typ.includes("$x^2$"));
  assert.ok(typ.includes('#link("https://example.test/a_b")[link]'));
  assert.ok(typ.includes('#image("img.png", alt: "pic")'));
  assert.ok(typ.includes("- item one"));
  assert.ok(typ.includes("- \\[x\\] done item"));
  assert.ok(typ.includes("  - child"));
  assert.ok(typ.includes("+ first"));
  assert.ok(typ.includes("#table("));
  assert.ok(typ.includes("table.header([*Name*], [*Value*])"));
  assert.ok(typ.includes("#block(fill: luma(240)"));
  assert.ok(typ.includes("```ts"));
  assert.ok(typ.includes("$ x+1 $ <eq1> #align(right)[(1)]"));
  assert.ok(typ.includes("#footnote[footnote text]"));
  assert.ok(typ.includes("#line(length: 100%)"));
  assert.ok(exportTypst("# Hi", { numberSections: true }).includes("#set heading(numbering:"));
  assert.deepEqual(typstPdfCommand("doc.typ"), ["typst", "compile", "doc.typ"]);
  assert.deepEqual(typstPdfCommand("doc.typ", "out.pdf"), [
    "typst", "compile", "doc.typ", "out.pdf",
  ]);
});

test("LaTeX math converter handles common expressions", () => {
  const cases: Array<[string, string]> = [
    ["E = mc^2", "E = mc^2"],
    ["\\frac{a+b}{c}", "(a+b)/(c)"],
    ["\\sqrt{x}", "sqrt(x)"],
    ["\\sqrt[3]{x}", "root(3, x)"],
    ["\\alpha + \\beta \\leq \\infty", "\u03b1 + \u03b2 \u2264 \u221e"],
    ["\\sum_{i=1}^n i", "\u2211_(i=1)^n i"],
    ["\\text{if } x \\neq 0", "\"if \" x \u2260 0"],
    ["\\left(\\frac{1}{2}\\right)", "((1)/(2))"],
    ["\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}", "mat(a, b; c, d)"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(latexMathToTypst(input), expected, input);
  }
});

test("PDF toolchain adapters receive source and return compiler output", async () => {
  const calls: Array<{ tool: string; source: string; filename: string }> = [];
  const compiler = {
    compileLatex: async (input: { source: string; filename: string }) => {
      calls.push({ tool: "latex", source: input.source, filename: input.filename });
      return new Uint8Array([1, 2, 3]);
    },
    compileTypst: async (input: { source: string; filename: string }) => {
      calls.push({ tool: "typst", source: input.source, filename: input.filename });
      return "pdf-bytes";
    },
  };
  const pdf = await exportLatexPdf("# Hi", { compiler, filename: "a.tex" });
  assert.deepEqual(Array.from(pdf as Uint8Array), [1, 2, 3]);
  const typPdf = await exportTypstPdf("# Hi", { compiler, filename: "a.typ" });
  assert.equal(typPdf, "pdf-bytes");
  assert.equal(calls[0]!.tool, "latex");
  assert.ok(calls[0]!.source.includes("\\section{Hi}"));
  assert.equal(calls[0]!.filename, "a.tex");
  assert.equal(calls[1]!.tool, "typst");
  assert.ok(calls[1]!.source.includes("= Hi"));
  await assert.rejects(() => exportLatexPdf("# Hi", {}), /compileLatex/);
  await assert.rejects(() => exportTypstPdf("# Hi", {}), /compileTypst/);
});

test("unified export dispatcher selects formats and profile", async () => {
  const latex = await exportMarkdownDocument("# Hi", "latex");
  assert.equal(typeof latex, "string");
  assert.ok((latex as string).includes("\\documentclass"));
  const typst = await exportMarkdownDocument("# Hi", "typst");
  assert.equal(typeof typst, "string");
  assert.ok((typst as string).includes("= Hi"));
  const compiler = {
    compileTypst: async (input: { source: string }) => input.source,
  };
  const profile = [
    "---",
    "kulangsu:",
    "  export:",
    "    profile: typst",
    "---",
    "",
    "# Auto",
  ].join("\n");
  const result = await exportByDocumentProfile(profile, { compiler });
  assert.equal(result.format, "typst");
  assert.ok((result.output as string).includes("= Auto"));
  const pdf = await exportMarkdownDocument("# Hi", "pdf-typst", { compiler });
  assert.ok((pdf as string).includes("= Hi"));
});

test("Pandoc plan maps targets, options and runner execution", async () => {
  const latexPlan = buildPandocPlan("# Hi", "latex", {
    template: "t.tex",
    resourcePath: [".", "assets"],
    variables: { lang: "zh" },
    metadata: { title: "Hi" },
    toc: true,
    numberSections: true,
    extraArgs: ["--columns=80"],
  });
  assert.equal(latexPlan.command, "pandoc");
  assert.equal(latexPlan.target, "latex");
  assert.equal(latexPlan.outputExtension, "tex");
  assert.equal(latexPlan.usesStdin, true);
  assert.equal(latexPlan.stdin, "# Hi");
  assert.ok(latexPlan.args.includes("--from=markdown"));
  assert.ok(latexPlan.args.includes("--to=latex"));
  assert.ok(latexPlan.args.includes("--standalone"));
  assert.ok(latexPlan.args.includes("--template=t.tex"));
  assert.ok(latexPlan.args.includes("--resource-path=.:assets"));
  assert.ok(latexPlan.args.includes("--variable=lang:zh"));
  assert.ok(latexPlan.args.includes("--metadata=title:Hi"));
  assert.ok(latexPlan.args.includes("--toc"));
  assert.ok(latexPlan.args.includes("--number-sections"));
  assert.ok(latexPlan.args.includes("--columns=80"));
  assert.ok(latexPlan.args.includes("--output=-"));

  const typstPlan = buildPandocPlan("# Hi", "typst");
  assert.ok(typstPlan.args.includes("--to=typst"));
  assert.equal(typstPlan.outputExtension, "typ");

  const pdfLatex = buildPandocPlan("# Hi", "pdf-latex", { output: "a.pdf" });
  assert.ok(pdfLatex.args.includes("--to=pdf"));
  assert.ok(pdfLatex.args.includes("--pdf-engine=xelatex"));
  assert.ok(pdfLatex.args.includes("--output=a.pdf"));
  assert.equal(pdfLatex.stdin, "# Hi");

  const pdfTypst = buildPandocPlan("", "pdf-typst", {
    inputPath: "doc.md",
    output: "b.pdf",
    pdfEngine: "typst",
  });
  assert.equal(pdfTypst.usesStdin, false);
  assert.equal(pdfTypst.stdin, undefined);
  assert.ok(pdfTypst.args.includes("doc.md"));
  assert.ok(pdfTypst.args.includes("--pdf-engine=typst"));
  assert.ok(pandocCommandLine(typstPlan).includes("pandoc - --from=markdown --to=typst"));

  const seen: string[] = [];
  const runner = createPandocExecutor(async (command, args, stdin) => {
    seen.push(`${command}|${args.join(" ")}|${stdin ?? ""}`);
    return { code: 0, stdout: "PANDOC-OUT" };
  });
  const output = await exportWithPandoc("# Hi", "typst", { runner });
  assert.equal(output, "PANDOC-OUT");
  assert.ok(seen[0]!.startsWith("pandoc|- --from=markdown --to=typst"));
  await assert.rejects(
    () => exportWithPandoc("# Hi", "latex", {
      runner: { run: async () => ({ code: 3, stderr: "boom" }) },
    }),
    /Pandoc failed \(3\): boom/,
  );
  const unified = await exportMarkdownDocument("# Hi", "pdf-typst", {
    pandocRunner: { run: async (plan) => ({ code: 0, stdout: `PLAN:${plan.pdfEngine}` }) },
  });
  assert.equal(unified, "PLAN:typst");
});
