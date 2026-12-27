import {
  exportHtml, type ExportPresetName, type HtmlExportOptions,
} from "./html-export.ts";
import {
  exportLatex, latexPdfCommand, type LatexExportOptions,
} from "./latex-export.ts";
import {
  exportTypst, typstPdfCommand, type TypstExportOptions,
} from "./typst-export.ts";
import { documentProfileFromMarkdown } from "../model/document-profile.ts";
import {
  exportWithPandoc, type PandocOptions, type PandocRunner, type PandocTarget,
} from "./pandoc.ts";

function profilePandocOptions(
  markdown: string,
  options: DocumentExportOptions,
): PandocOptions {
  const profile = documentProfileFromMarkdown(markdown);
  const fromProfile = profile.exportSettings.pandoc ?? {};
  const profileOptions: PandocOptions = {};
  if (fromProfile.template) profileOptions.template = fromProfile.template;
  if (fromProfile.csl) profileOptions.csl = fromProfile.csl;
  if (fromProfile.bibliography) profileOptions.bibliography = fromProfile.bibliography;
  if (fromProfile.pdfEngine) profileOptions.pdfEngine = fromProfile.pdfEngine;
  if (fromProfile.resourcePath) profileOptions.resourcePath = fromProfile.resourcePath;
  if (fromProfile.filters) profileOptions.filters = fromProfile.filters;
  if (fromProfile.toc !== undefined) profileOptions.toc = fromProfile.toc;
  if (fromProfile.numberSections !== undefined) {
    profileOptions.numberSections = fromProfile.numberSections;
  }
  if (fromProfile.highlightStyle) {
    profileOptions.highlightStyle = fromProfile.highlightStyle;
  }
  if (fromProfile.wrap) profileOptions.wrap = fromProfile.wrap;
  if (fromProfile.extraArgs) profileOptions.extraArgs = fromProfile.extraArgs;
  if (fromProfile.diagrams) profileOptions.diagrams = fromProfile.diagrams;
  if (fromProfile.emoji !== undefined) profileOptions.emoji = fromProfile.emoji;
  if (fromProfile.htmlImages !== undefined) {
    profileOptions.htmlImages = fromProfile.htmlImages;
  }
  if (fromProfile.kbd !== undefined) profileOptions.kbd = fromProfile.kbd;
  if (fromProfile.codeBlockMath !== undefined) {
    profileOptions.codeBlockMath = fromProfile.codeBlockMath;
  }
  if (fromProfile.alerts !== undefined) profileOptions.alerts = fromProfile.alerts;
  if (fromProfile.rowHeaders !== undefined) {
    profileOptions.rowHeaders = fromProfile.rowHeaders;
  }
  if (profile.exportSettings.includeOutline && profileOptions.toc === undefined) {
    profileOptions.toc = true;
  }
  return { ...profileOptions, ...(options.pandoc ?? {}) };
}

export type PandocExportFormat =
  | "latex" | "typst" | "pdf-latex" | "pdf-typst" | "pdf"
  | "docx" | "rtf" | "epub" | "odt" | "opml" | "mediawiki" | "rst"
  | "textile" | "revealjs" | "markdown" | "gfm" | "commonmark" | "org"
  | "plain" | "man";

export type DocumentExportFormat =
  | ExportPresetName
  | PandocExportFormat
  | (string & {});

const HTML_FORMATS = new Set<string>(["html", "html-no-styles", "print", "pdf"]);

export interface ExportCompiler {
  compileLatex?: (input: {
    source: string;
    filename: string;
    engine: "xelatex" | "lualatex" | "pdflatex";
  }) => Promise<Uint8Array | string>;
  compileTypst?: (input: {
    source: string;
    filename: string;
  }) => Promise<Uint8Array | string>;
}

export interface ToolchainPdfOptions {
  compiler?: ExportCompiler;
  filename?: string;
  pandoc?: PandocOptions;
  pandocRunner?: PandocRunner;
}

export type DocumentExportOptions =
  & Omit<HtmlExportOptions, "exportProfile">
  & LatexExportOptions
  & TypstExportOptions
  & ToolchainPdfOptions;

export async function exportLatexPdf(
  markdown: string,
  options: DocumentExportOptions,
): Promise<Uint8Array | string> {
  const source = exportLatex(markdown, options);
  if (!options.compiler?.compileLatex) {
    throw new Error(
      "LaTeX PDF export requires a compiler adapter providing compileLatex()",
    );
  }
  const output = await options.compiler.compileLatex({
    source,
    filename: options.filename ?? "document.tex",
    engine: options.engine ?? "xelatex",
  });
  if (!output) throw new Error("LaTeX compiler returned no output");
  return output;
}

export async function exportTypstPdf(
  markdown: string,
  options: DocumentExportOptions,
): Promise<Uint8Array | string> {
  const source = exportTypst(markdown, options);
  if (!options.compiler?.compileTypst) {
    throw new Error(
      "Typst PDF export requires a compiler adapter providing compileTypst()",
    );
  }
  const output = await options.compiler.compileTypst({
    source,
    filename: options.filename ?? "document.typ",
  });
  if (!output) throw new Error("Typst compiler returned no output");
  return output;
}

export async function exportMarkdownDocument(
  markdown: string,
  format: DocumentExportFormat = "html",
  options: DocumentExportOptions = {},
): Promise<string | Uint8Array> {
  if (HTML_FORMATS.has(format)) {
    return exportHtml({
      ...options,
      markdown,
      exportProfile: format as ExportPresetName,
    });
  }
  if (options.pandocRunner) {
    return exportWithPandoc(markdown, format as PandocTarget, {
      ...profilePandocOptions(markdown, options),
      runner: options.pandocRunner,
    });
  }
  if (format === "latex") return exportLatex(markdown, options);
  if (format === "typst") return exportTypst(markdown, options);
  if (format === "pdf-latex") return exportLatexPdf(markdown, options);
  if (format === "pdf-typst") return exportTypstPdf(markdown, options);
  if (format === "markdown") return markdown;
  throw new Error(
    `Export format "${format}" requires a Pandoc runner`,
  );
}

export async function exportByDocumentProfile(
  markdown: string,
  options: DocumentExportOptions = {},
): Promise<{ format: DocumentExportFormat; output: string | Uint8Array }> {
  const profile = documentProfileFromMarkdown(markdown);
  const format = (options as DocumentExportOptions & {
    format?: DocumentExportFormat;
  }).format ?? profile.exportSettings.profile ?? "html";
  const output = await exportMarkdownDocument(markdown, format, options);
  return { format, output };
}

export { latexPdfCommand, typstPdfCommand };
