export { createEditor } from "./editor/editor.ts";
export type { EditorHandle, EditorOptions } from "./editor/editor.ts";
export type { ReviewMode } from "./editor/review.ts";
export { parseDocument, parseBlockSource } from "./parse/block-parser.ts";
export { lexInline } from "./parse/inline-lexer.ts";
export {
  activeThemeCss,
  applyThemeCss,
  applyThemeUrl,
  applyUserCss,
  clearTheme,
  clearUserCss,
} from "./theme/theme.ts";
export {
  cloneDocument,
  ensureDocument,
  serializeDocument,
} from "./model/document.ts";
export type {
  BlockAttrs,
  BlockNode,
  BlockType,
  DocumentModel,
  EditorHost,
  SourceSelection,
} from "./model/types.ts";
export {
  EXPORT_PRESETS, exportDocument, exportHtml, type ExportPresetName,
  type HtmlExportOptions,
} from "./export/html-export.ts";
export {
  findDocumentMatches, findNextMatch, replaceAllOutcome, replaceNextOutcome,
  type DocumentMatch,
} from "./editor/find-commands.ts";
export { documentOutline, type OutlineEntry } from "./text/outline.ts";
export { countMarkdown, type WordCountStats } from "./text/word-count.ts";
export {
  findMatches, replaceAllMatches, type SearchMatch, type SearchOptions,
} from "./text/search.ts";
export { setStrictMode } from "./parse/strict.ts";
export { refreshMath, setMathLineBreaks, setMathNumbering } from "./render/math-render.ts";
export type { MathNumbering } from "./render/math-render.ts";
export type { EditorSettingsOptions } from "./editor/editor-settings.ts";
export {
  documentProfileFromBlocks, documentProfileFromMarkdown,
  type KulangsuDocumentProfile, type KulangsuEditorProfile, type KulangsuExportProfile,
  type KulangsuMathNumbering,
} from "./model/document-profile.ts";
export { resolveEditorSettings } from "./editor/editor-settings.ts";
export { resolveImageSrc, type ImageRoot } from "./render/root-url.ts";
export {
  resolveImagePathForInsert,
  type ImageResolveContext,
  type ResolvedImage,
} from "./render/image-resolve.ts";
export type { FrontMatterMap } from "./parse/front-matter.ts";
export {
  applySmartRender, transformSmartText, type SmartRenderOptions,
} from "./text/smart-render.ts";
export {
  exportLatex, latexPdfCommand, type LatexExportOptions,
} from "./export/latex-export.ts";
export {
  exportTypst, typstPdfCommand, type TypstExportOptions,
} from "./export/typst-export.ts";
export { latexMathToTypst } from "./export/latex-math-typst.ts";
export {
  exportByDocumentProfile, exportLatexPdf, exportMarkdownDocument,
  exportTypstPdf, type DocumentExportFormat, type DocumentExportOptions,
  type ExportCompiler,
} from "./export/toolchain.ts";
export {
  buildPandocPlan, createPandocExecutor, exportWithPandoc, pandocCommandLine,
  type PandocOptions, type PandocPlan, type PandocRunResult,
  type PandocRunner, type PandocTarget,
} from "./export/pandoc.ts";

export { clipboardHtmlFromElement } from "./render/semantic-html.ts";
export { preparePandocMarkdown, type PandocPreprocessOptions, type PreparedPandocMarkdown } from "./export/pandoc-markdown.ts";
export {
  auditDocument, auditMarkdown, type DocumentAuditCode, type DocumentAuditIssue,
} from "./text/document-audit.ts";
